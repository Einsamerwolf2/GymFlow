import { MembershipStatus, PaymentStatus, Prisma } from '@prisma/client';
import { Router } from 'express';
import { authenticate, requirePermission } from '../auth/middleware.js';
import { hasPermission } from '../auth/permissions.js';
import { prisma } from '../db.js';
import {
  addCalendarDays,
  dateAtMidnight,
  gymDate,
  gymDayStart,
} from './domain.js';
import {
  accountFromResponse,
  membershipSummary,
  paidAmount,
  paidPaymentsInclude,
} from './common.js';

export const dashboardRouter = Router();

dashboardRouter.get(
  '/reception',
  authenticate,
  requirePermission('members:read'),
  async (_req, res) => {
    const actor = accountFromResponse(res);
    if (!actor) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const today = gymDate();
    const todayDate = dateAtMidnight(today);
    const graceStart = dateAtMidnight(addCalendarDays(today, -4));
    const warningEnd = dateAtMidnight(addCalendarDays(today, 7));
    const currentMemberships = await prisma.membership.findMany({
      where: {
        status: MembershipStatus.ACTIVE,
        startDate: { lte: todayDate },
        endDate: { gt: todayDate },
        member: { is: { goer: { is: { gymId: actor.gymId } } } },
      },
      include: paidPaymentsInclude,
      orderBy: { startDate: 'desc' },
    });
    const paidCurrentMembershipByMember = new Map<number, number>();
    for (const membership of currentMemberships) {
      if (
        paidAmount(membership).greaterThanOrEqualTo(membership.price) &&
        !paidCurrentMembershipByMember.has(membership.memberId)
      ) {
        paidCurrentMembershipByMember.set(membership.memberId, membership.id);
      }
    }

    const candidates = await prisma.membership.findMany({
      where: {
        status: MembershipStatus.ACTIVE,
        startDate: { lte: todayDate },
        endDate: { gte: graceStart, lte: warningEnd },
        member: { is: { goer: { is: { gymId: actor.gymId } } } },
      },
      orderBy: [{ memberId: 'asc' }, { startDate: 'desc' }],
      include: {
        ...paidPaymentsInclude,
        member: {
          select: {
            id: true,
            memberCode: true,
            goer: { select: { name: true, phone: true } },
          },
        },
      },
    });

    const latestCandidateByMember = new Map<
      number,
      (typeof candidates)[number]
    >();
    for (const membership of candidates) {
      if (!latestCandidateByMember.has(membership.memberId)) {
        latestCandidateByMember.set(membership.memberId, membership);
      }
    }

    const alerts = [...latestCandidateByMember.values()]
      .filter((membership) => {
        const currentMembershipId = paidCurrentMembershipByMember.get(
          membership.memberId,
        );
        return (
          currentMembershipId === undefined ||
          currentMembershipId === membership.id
        );
      })
      .map((membership) => {
        const summary = membershipSummary(membership, today);
        const daysUntilEnd = Math.round(
          (dateAtMidnight(summary.endDate).getTime() - todayDate.getTime()) /
            (24 * 60 * 60 * 1000),
        );
        return {
          member: {
            id: membership.member.id,
            memberCode: membership.member.memberCode,
            name: membership.member.goer.name,
            phone: membership.member.goer.phone,
          },
          membership: summary,
          daysUntilEnd,
        };
      })
      .filter(
        (alert) =>
          alert.membership.status === 'EXPIRING' ||
          alert.membership.status === 'GRACE',
      )
      .sort((left, right) => left.daysUntilEnd - right.daysUntilEnd);

    const [memberCount, presentCount, revenue, productRevenue] =
      await Promise.all([
        prisma.member.count({
          where: { goer: { is: { gymId: actor.gymId } } },
        }),
        prisma.attendance.count({
          where: {
            checkOut: null,
            goer: { is: { gymId: actor.gymId } },
          },
        }),
        hasPermission(actor.role, 'payments:read')
          ? prisma.payment.aggregate({
              where: {
                status: PaymentStatus.PAID,
                paidAt: {
                  gte: gymDayStart(today),
                  lt: gymDayStart(addCalendarDays(today, 1)),
                },
                member: { is: { goer: { is: { gymId: actor.gymId } } } },
              },
              _sum: { amount: true },
            })
          : Promise.resolve({ _sum: { amount: null } }),
        hasPermission(actor.role, 'payments:read')
          ? prisma.productSale.aggregate({
              where: {
                gymId: actor.gymId,
                status: 'PAID',
                paidAt: {
                  gte: gymDayStart(today),
                  lt: gymDayStart(addCalendarDays(today, 1)),
                },
              },
              _sum: { total: true },
            })
          : Promise.resolve({ _sum: { total: null } }),
      ]);

    res.json({
      date: today,
      members: memberCount,
      present: presentCount,
      expiring: alerts.filter((alert) => alert.membership.status === 'EXPIRING')
        .length,
      inGrace: alerts.filter((alert) => alert.membership.status === 'GRACE')
        .length,
      alerts,
      ...(hasPermission(actor.role, 'payments:read')
        ? {
            revenueToday: new Prisma.Decimal(revenue._sum.amount ?? 0)
              .add(productRevenue._sum.total ?? 0)
              .toFixed(2),
          }
        : {}),
    });
  },
);
