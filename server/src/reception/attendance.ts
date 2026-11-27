import { MembershipStatus, Prisma } from '@prisma/client';
import { Router } from 'express';
import { authenticate, requirePermission } from '../auth/middleware.js';
import { prisma } from '../db.js';
import {
  addCalendarDays,
  canCheckIn,
  dateAtMidnight,
  gymDate,
  membershipDisplayStatus,
} from './domain.js';
import {
  accountFromResponse,
  isRecord,
  isUniqueViolation,
  membershipSummary,
  paidAmount,
  paidPaymentsInclude,
  parseId,
  reportApiError,
  writeAudit,
} from './common.js';
import { ApiError, runIdempotent } from './idempotency.js';

export const attendanceRouter = Router();

attendanceRouter.get(
  '/open',
  authenticate,
  requirePermission('members:read'),
  async (req, res) => {
    const actor = accountFromResponse(res);
    if (!actor) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const search =
      typeof req.query.search === 'string' ? req.query.search.trim() : '';
    if (search.length > 120) {
      res.status(400).json({ error: 'Search text must be 120 characters or fewer.' });
      return;
    }
    const where: Prisma.AttendanceWhereInput = {
      checkOut: null,
      goer: { is: { gymId: actor.gymId } },
    };
    if (search) {
      where.goer = {
        is: {
          gymId: actor.gymId,
          OR: [
            { name: { contains: search, mode: 'insensitive' } },
            { phone: { contains: search, mode: 'insensitive' } },
            { member: { is: { memberCode: { contains: search, mode: 'insensitive' } } } },
          ],
        },
      };
    }
    const attendances = await prisma.attendance.findMany({
      where,
      orderBy: { checkIn: 'desc' },
      take: 100,
      include: {
        goer: {
          select: {
            id: true,
            name: true,
            phone: true,
            member: { select: { id: true, memberCode: true } },
          },
        },
      },
    });
    res.json({
      attendances: attendances.map((attendance) => ({
        id: attendance.id,
        checkIn: attendance.checkIn,
        member: attendance.goer,
      })),
    });
  },
);

attendanceRouter.post(
  '/check-in',
  authenticate,
  requirePermission('attendance:write'),
  async (req, res) => {
    const actor = accountFromResponse(res);
    if (
      !actor ||
      !isRecord(req.body) ||
      typeof req.body.memberCode !== 'string' ||
      req.body.memberCode.trim().length < 3 ||
      req.body.memberCode.trim().length > 32
    ) {
      res.status(400).json({ error: 'Enter a valid member code.' });
      return;
    }
    const memberCode = req.body.memberCode.trim().toUpperCase();
    try {
      const result = await runIdempotent(
        actor,
        req.get('Idempotency-Key') ?? '',
        'attendance:check-in',
        { memberCode },
        async (transaction) => {
          const member = await transaction.member.findFirst({
            where: {
              memberCode: { equals: memberCode, mode: 'insensitive' },
              goer: { is: { gymId: actor.gymId } },
            },
            select: {
              id: true,
              memberCode: true,
              goerId: true,
              goer: { select: { name: true } },
            },
          });
          if (!member) {
            throw new ApiError(404, 'Member code was not found.', 'MEMBER_NOT_FOUND');
          }
          await transaction.$queryRaw`
            SELECT pg_advisory_xact_lock(${actor.gymId}, ${member.id})
          `;

          const today = gymDate();
          const memberships = await transaction.membership.findMany({
            where: {
              memberId: member.id,
              status: MembershipStatus.ACTIVE,
              startDate: { lte: dateAtMidnight(today) },
              endDate: { gte: dateAtMidnight(addCalendarDays(today, -4)) },
            },
            orderBy: { startDate: 'desc' },
            include: paidPaymentsInclude,
          });
          const eligibleMembership = memberships.find((membership) => {
            const state = membershipDisplayStatus(
              {
                status: membership.status,
                startDate: membership.startDate,
                endDate: membership.endDate,
                price: membership.price.toNumber(),
                paidAmount: paidAmount(membership).toNumber(),
              },
              today,
            );
            return canCheckIn(state);
          });
          if (!eligibleMembership) {
            const latest = await transaction.membership.findFirst({
              where: { memberId: member.id },
              orderBy: { startDate: 'desc' },
              include: paidPaymentsInclude,
            });
            const state = latest
              ? membershipDisplayStatus(
                  {
                    status: latest.status,
                    startDate: latest.startDate,
                    endDate: latest.endDate,
                    price: latest.price.toNumber(),
                    paidAmount: paidAmount(latest).toNumber(),
                  },
                  today,
                )
              : 'NO_MEMBERSHIP';
            throw new ApiError(
              403,
              'A paid, active membership is required to check in.',
              'MEMBERSHIP_REQUIRED',
              { memberCode, membershipStatus: state },
            );
          }

          const attendance = await transaction.attendance.create({
            data: { goerId: member.goerId },
          });
          await writeAudit(
            transaction,
            actor,
            'MEMBER_CHECKED_IN',
            'Attendance',
            attendance.id,
            { memberId: member.id, memberCode: member.memberCode },
          );
          return {
            statusCode: 201,
            body: {
              attendance: {
                id: attendance.id,
                checkIn: attendance.checkIn,
                member: {
                  id: member.id,
                  memberCode: member.memberCode,
                  name: member.goer.name,
                },
                membership: membershipSummary(eligibleMembership, today),
              },
            },
          };
        },
      );
      res.status(result.statusCode).json(result.body);
    } catch (error) {
      if (reportApiError(error, res)) {
        return;
      }
      if (isUniqueViolation(error)) {
        res.status(409).json({
          error: 'This member already has an open check-in.',
          code: 'ALREADY_CHECKED_IN',
        });
        return;
      }
      throw error;
    }
  },
);

attendanceRouter.post(
  '/:id/check-out',
  authenticate,
  requirePermission('attendance:write'),
  async (req, res) => {
    const actor = accountFromResponse(res);
    const attendanceId = parseId(req.params.id);
    if (!actor || !attendanceId) {
      res.status(400).json({ error: 'A valid attendance identifier is required.' });
      return;
    }
    try {
      const result = await runIdempotent(
        actor,
        req.get('Idempotency-Key') ?? '',
        'attendance:check-out',
        { attendanceId },
        async (transaction) => {
          const attendance = await transaction.attendance.findFirst({
            where: {
              id: attendanceId,
              goer: { is: { gymId: actor.gymId } },
            },
            include: {
              goer: {
                select: {
                  name: true,
                  member: { select: { id: true, memberCode: true } },
                },
              },
            },
          });
          if (!attendance) {
            throw new ApiError(404, 'Open attendance was not found.');
          }
          if (attendance.checkOut) {
            throw new ApiError(409, 'This visit has already been checked out.');
          }
          const checkedOutAt = new Date();
          const durationMinutes = Math.max(
            0,
            Math.floor((checkedOutAt.getTime() - attendance.checkIn.getTime()) / 60_000),
          );
          const update = await transaction.attendance.updateMany({
            where: { id: attendanceId, checkOut: null },
            data: { checkOut: checkedOutAt, durationMinutes },
          });
          if (update.count !== 1) {
            throw new ApiError(409, 'This visit has already been checked out.');
          }
          await writeAudit(
            transaction,
            actor,
            'MEMBER_CHECKED_OUT',
            'Attendance',
            attendanceId,
            { durationMinutes },
          );
          return {
            statusCode: 200,
            body: {
              attendance: {
                id: attendanceId,
                checkOut: checkedOutAt,
                durationMinutes,
                member: attendance.goer.member
                  ? {
                      id: attendance.goer.member.id,
                      memberCode: attendance.goer.member.memberCode,
                      name: attendance.goer.name,
                    }
                  : null,
              },
            },
          };
        },
      );
      res.status(result.statusCode).json(result.body);
    } catch (error) {
      if (reportApiError(error, res)) {
        return;
      }
      throw error;
    }
  },
);
