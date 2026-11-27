import { Prisma, Role } from '@prisma/client';
import { Router } from 'express';
import { authenticate, requirePermission } from './middleware.js';
import { prisma } from '../db.js';
import { SUPPORT_SLA_HOURS } from '../support/domain.js';
import {
  accountFromResponse,
  isRecord,
  reportApiError,
} from '../reception/common.js';

export const gymsRouter = Router();

gymsRouter.get(
  '/overview',
  authenticate,
  requirePermission('staff:manage'),
  async (_req, res) => {
    const actor = accountFromResponse(res);
    if (!actor || actor.role !== Role.SUPER_ADMIN) {
      res.status(403).json({ error: 'Only the Super Admin can see the overview.' });
      return;
    }
    const now = new Date();
    const since = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const slaCutoff = new Date(now.getTime() - SUPPORT_SLA_HOURS * 60 * 60 * 1000);
    const staleCutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const openStatuses = ['OPEN', 'IN_PROGRESS'] as const;
    const gyms = await prisma.gym.findMany({
      select: { id: true, name: true, slug: true },
      orderBy: { name: 'asc' },
    });
    const perGym = await Promise.all(
      gyms.map(async (gym) => {
        const inGym = { goer: { is: { gymId: gym.id } } };
        const [members, activeMemberships, revenue, staff, openTickets] =
          await Promise.all([
            prisma.member.count({ where: inGym }),
            prisma.membership.count({
              where: {
                status: 'ACTIVE',
                endDate: { gte: now },
                member: { is: inGym },
              },
            }),
            prisma.payment.aggregate({
              where: {
                status: 'PAID',
                isHistoricalImport: false,
                paidAt: { gte: since },
                member: { is: inGym },
              },
              _sum: { amount: true },
            }),
            prisma.account.count({ where: { gymId: gym.id, isActive: true } }),
            prisma.supportRequest.count({
              where: {
                gymId: gym.id,
                archivedAt: null,
                status: { in: [...openStatuses] },
              },
            }),
          ]);
        return {
          ...gym,
          members,
          activeMemberships,
          revenueLast30Days: (revenue._sum.amount ?? 0).toString(),
          activeStaff: staff,
          openTickets,
        };
      }),
    );
    const [open, unassigned, overdue, failedEmails, sources] =
      await Promise.all([
        prisma.supportRequest.count({
          where: { archivedAt: null, status: { in: [...openStatuses] } },
        }),
        prisma.supportRequest.count({
          where: {
            archivedAt: null,
            assignedToAccountId: null,
            status: { in: [...openStatuses] },
          },
        }),
        prisma.supportRequest.count({
          where: {
            archivedAt: null,
            status: { in: [...openStatuses] },
            firstResponseAt: null,
            createdAt: { lt: slaCutoff },
          },
        }),
        prisma.supportMessage.count({ where: { deliveryStatus: 'FAILED' } }),
        prisma.supportSource.findMany({
          where: { revokedAt: null },
          select: { id: true, name: true, lastSeenAt: true },
          orderBy: { name: 'asc' },
        }),
      ]);
    res.json({
      gyms: perGym,
      support: {
        open,
        unassigned,
        overdue,
        failedEmails,
        slaHours: SUPPORT_SLA_HOURS,
      },
      sources: sources.map((source) => ({
        ...source,
        stale: !source.lastSeenAt || source.lastSeenAt < staleCutoff,
      })),
    });
  },
);

gymsRouter.get(
  '/',
  authenticate,
  requirePermission('staff:manage'),
  async (_req, res) => {
    const actor = accountFromResponse(res);
    if (!actor || actor.role !== Role.SUPER_ADMIN) {
      res.status(403).json({ error: 'Only the Super Admin can list gyms.' });
      return;
    }

    const gyms = await prisma.gym.findMany({
      select: { id: true, name: true, slug: true, createdAt: true },
      orderBy: { name: 'asc' },
    });
    res.json({ gyms });
  },
);

gymsRouter.post(
  '/',
  authenticate,
  requirePermission('staff:manage'),
  async (req, res) => {
    const actor = accountFromResponse(res);
    if (!actor || actor.role !== Role.SUPER_ADMIN) {
      res.status(403).json({ error: 'Only the Super Admin can create gyms.' });
      return;
    }
    if (!isRecord(req.body)) {
      res.status(400).json({ error: 'A JSON gym body is required.' });
      return;
    }

    const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
    const slug =
      typeof req.body.slug === 'string'
        ? req.body.slug.trim().toLowerCase()
        : '';
    if (name.length < 2 || name.length > 120) {
      res
        .status(400)
        .json({ error: 'Gym name must contain 2 to 120 characters.' });
      return;
    }
    if (
      slug.length < 2 ||
      slug.length > 64 ||
      !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)
    ) {
      res.status(400).json({
        error:
          'Gym slug must be 2 to 64 lowercase letters, numbers, or hyphens.',
      });
      return;
    }

    try {
      const gym = await prisma.$transaction(async (transaction) => {
        const created = await transaction.gym.create({
          data: { name, slug },
          select: { id: true, name: true, slug: true, createdAt: true },
        });
        await transaction.auditLog.create({
          data: {
            gymId: created.id,
            actorAccountId: actor.accountId,
            action: 'GYM_CREATED',
            entityType: 'Gym',
            entityId: created.id,
            metadata: { name: created.name, slug: created.slug },
          },
        });
        return created;
      });
      res.status(201).json({ gym });
    } catch (error) {
      if (reportApiError(error, res)) {
        return;
      }
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        res.status(409).json({ error: 'A gym with this slug already exists.' });
        return;
      }
      throw error;
    }
  },
);
