import {
  Gender,
  MembershipStatus,
  PaymentMethod,
  Prisma,
} from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { authenticate, requirePermission } from '../auth/middleware.js';
import { prisma } from '../db.js';
import {
  addCalendarMonths,
  dateAtMidnight,
  dateOnly,
  gymDate,
} from './domain.js';
import {
  accountFromResponse,
  createPaymentReceipt,
  isRecord,
  isUniqueViolation,
  membershipSummary,
  paidAmount,
  paidPaymentsInclude,
  parseId,
  reportApiError,
  validateDateInput,
  writeAudit,
} from './common.js';
import { ApiError, runIdempotent } from './idempotency.js';

const memberInclude = {
  goer: {
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      gender: true,
      birthDate: true,
      address: true,
      emergencyContact: true,
      emergencyPhone: true,
      profileImage: true,
    },
  },
  memberships: {
    orderBy: [{ startDate: 'desc' }, { id: 'desc' }],
    take: 25,
    include: paidPaymentsInclude,
  },
} satisfies Prisma.MemberInclude;

type NormalizedMemberFields = {
  name?: string;
  email?: string | null;
  phone?: string | null;
  gender?: Gender;
  birthDate?: Date | null;
  address?: string | null;
  emergencyContact?: string | null;
  emergencyPhone?: string | null;
  profileImage?: string | null;
};

function presentMember(
  member: Prisma.MemberGetPayload<{ include: typeof memberInclude }>,
  today = gymDate(),
) {
  const membership =
    member.memberships.find((item) => {
      const state = membershipSummary(item, today).status;
      return state === 'ACTIVE' || state === 'EXPIRING' || state === 'GRACE';
    }) ??
    member.memberships
      .filter((item) => membershipSummary(item, today).status === 'UPCOMING')
      .sort(
        (left, right) => left.startDate.getTime() - right.startDate.getTime(),
      )[0] ??
    member.memberships[0];
  return {
    ...member.goer,
    id: member.id,
    goerId: member.goer.id,
    memberCode: member.memberCode,
    createdAt: member.createdAt,
    membership: membership ? membershipSummary(membership, today) : null,
  };
}

function optionalText(
  value: unknown,
  field: string,
  maxLength: number,
): string | null {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  if (typeof value !== 'string' || value.trim().length > maxLength) {
    throw new ApiError(400, `${field} is invalid.`);
  }
  const text = value.trim();
  return text || null;
}

function normalizeMemberFields(
  body: Record<string, unknown>,
  partial: boolean,
): NormalizedMemberFields {
  const fields: NormalizedMemberFields = {};

  if (!partial || 'name' in body) {
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (name.length < 2 || name.length > 120) {
      throw new ApiError(400, 'Member name must contain 2 to 120 characters.');
    }
    fields.name = name;
  }

  if (!partial || 'gender' in body) {
    const gender = Object.values(Gender).find(
      (candidate) => candidate === body.gender,
    );
    if (!gender) {
      throw new ApiError(400, 'Choose a valid member gender.');
    }
    fields.gender = gender;
  }

  if (!partial || 'email' in body) {
    const email = optionalText(body.email, 'Email', 254);
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new ApiError(400, 'Enter a valid email address.');
    }
    fields.email = email?.toLowerCase() ?? null;
  }
  if (!partial || 'phone' in body) {
    fields.phone = optionalText(body.phone, 'Phone', 32);
  }
  if (!partial || 'address' in body) {
    fields.address = optionalText(body.address, 'Address', 500);
  }
  if (!partial || 'emergencyContact' in body) {
    fields.emergencyContact = optionalText(
      body.emergencyContact,
      'Emergency contact',
      120,
    );
  }
  if (!partial || 'emergencyPhone' in body) {
    fields.emergencyPhone = optionalText(
      body.emergencyPhone,
      'Emergency phone',
      32,
    );
  }
  if (!partial || 'profileImage' in body) {
    fields.profileImage = optionalText(
      body.profileImage,
      'Profile image',
      2048,
    );
  }
  if (!partial || 'birthDate' in body) {
    const birthDate = validateDateInput(body.birthDate);
    if (
      birthDate === undefined ||
      (birthDate && dateOnly(birthDate) > gymDate())
    ) {
      throw new ApiError(
        400,
        'Enter a valid birth date that is not in the future.',
      );
    }
    fields.birthDate = birthDate;
  }

  return fields;
}

function parseMembershipSale(body: unknown): {
  planId: number;
  method: PaymentMethod;
  receiptNumber: string | null;
  reference: string | null;
  notes: string | null;
} {
  if (!isRecord(body)) {
    throw new ApiError(400, 'A JSON membership sale body is required.');
  }
  if (
    typeof body.planId !== 'number' ||
    !Number.isSafeInteger(body.planId) ||
    body.planId < 1
  ) {
    throw new ApiError(400, 'Choose an active membership plan.');
  }
  const method = Object.values(PaymentMethod).find(
    (candidate) => candidate === body.method,
  );
  if (!method) {
    throw new ApiError(400, 'Choose a supported payment method.');
  }
  return {
    planId: body.planId,
    method,
    receiptNumber: optionalText(body.receiptNumber, 'Receipt number', 100),
    reference: optionalText(body.reference, 'Payment reference', 120),
    notes: optionalText(body.notes, 'Payment notes', 1000),
  };
}

export const membersRouter = Router();

membersRouter.get(
  '/',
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
    const membershipFilter =
      typeof req.query.membershipStatus === 'string'
        ? req.query.membershipStatus
        : 'ALL';
    const validMembershipFilters = new Set([
      'ALL',
      'PAID',
      'UNPAID',
      'ACTIVE',
      'EXPIRING',
      'GRACE',
      'CANCELLED',
      'SUSPENDED',
      'EXPIRED',
      'UPCOMING',
      'NO_MEMBERSHIP',
      'PROMOTIONAL',
    ]);
    if (!validMembershipFilters.has(membershipFilter)) {
      res.status(400).json({ error: 'Membership status filter is invalid.' });
      return;
    }
    if (search.length > 120) {
      res
        .status(400)
        .json({ error: 'Search text must be 120 characters or fewer.' });
      return;
    }
    const page = req.query.page === undefined ? 1 : Number(req.query.page);
    if (!Number.isSafeInteger(page) || page < 1 || page > 10_000) {
      res
        .status(400)
        .json({ error: 'Page must be an integer from 1 to 10000.' });
      return;
    }
    const where: Prisma.MemberWhereInput = {
      goer: { is: { gymId: actor.gymId } },
    };
    if (membershipFilter === 'NO_MEMBERSHIP') {
      where.memberships = { none: {} };
    } else if (membershipFilter !== 'ALL') {
      const today = gymDate();
      const matchingMembers = await prisma.$queryRaw<
        { member_id: number }[]
      >`
        WITH paid_totals AS (
          SELECT membership_id, SUM(amount) AS paid_amount
          FROM public.payments
          WHERE status = 'PAID' AND membership_id IS NOT NULL
          GROUP BY membership_id
        ),
        memberships_with_status AS (
          SELECT
            membership.member_id,
            membership.id,
            membership.start_date,
            COALESCE(plan.is_promotional, FALSE) AS is_promotional,
            CASE
              WHEN membership.status = 'CANCELLED' THEN 'CANCELLED'
              WHEN membership.status = 'SUSPENDED' THEN 'SUSPENDED'
              WHEN COALESCE(paid_totals.paid_amount, 0) < membership.price
                THEN 'UNPAID'
              WHEN membership.start_date::date > ${today}::date
                THEN 'UPCOMING'
              WHEN membership.end_date::date > ${today}::date
                THEN CASE
                  WHEN membership.end_date::date - ${today}::date <= 7
                    THEN 'EXPIRING'
                  ELSE 'ACTIVE'
                END
              WHEN ${today}::date < membership.end_date::date + 5
                THEN 'GRACE'
              ELSE 'EXPIRED'
            END AS display_status,
            COALESCE(paid_totals.paid_amount, 0) >= membership.price
              AS is_paid
          FROM (
            SELECT
              memberships.*,
              ROW_NUMBER() OVER (
                PARTITION BY member_id
                ORDER BY start_date DESC, id DESC
              ) AS listed_rank
            FROM public.memberships AS memberships
          ) AS membership
          JOIN public.members AS member ON member.id = membership.member_id
          JOIN public.goers AS goer ON goer.id = member.goer_id
          LEFT JOIN public.membership_plans AS plan
            ON plan.id = membership.plan_id
          LEFT JOIN paid_totals
            ON paid_totals.membership_id = membership.id
          WHERE goer.gym_id = ${actor.gymId}
            AND membership.listed_rank <= 25
        ),
        ranked_memberships AS (
          SELECT
            member_id,
            id,
            display_status,
            is_paid,
            is_promotional,
            ROW_NUMBER() OVER (
              PARTITION BY member_id
              ORDER BY
                CASE
                  WHEN display_status IN ('ACTIVE', 'EXPIRING', 'GRACE')
                    THEN 0
                  WHEN display_status = 'UPCOMING' THEN 1
                  ELSE 2
                END,
                CASE WHEN display_status = 'UPCOMING' THEN start_date END ASC,
                start_date DESC,
                id DESC
            ) AS membership_rank
          FROM memberships_with_status
        )
        SELECT member_id
        FROM ranked_memberships
        WHERE membership_rank = 1
          AND (
            (${membershipFilter} = 'PAID' AND is_paid)
            OR (${membershipFilter} = 'UNPAID' AND NOT is_paid)
            OR (${membershipFilter} = 'PROMOTIONAL' AND is_promotional)
            OR display_status = ${membershipFilter}
          )
      `;
      where.id = { in: matchingMembers.map((member) => member.member_id) };
    }
    if (search) {
      where.OR = [
        { memberCode: { contains: search, mode: 'insensitive' } },
        { goer: { is: { name: { contains: search, mode: 'insensitive' } } } },
        { goer: { is: { email: { contains: search, mode: 'insensitive' } } } },
        { goer: { is: { phone: { contains: search, mode: 'insensitive' } } } },
      ];
    }
    const [members, total] = await Promise.all([
      prisma.member.findMany({
        where,
        include: memberInclude,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * 50,
        take: 50,
      }),
      prisma.member.count({ where }),
    ]);
    res.json({
      members: members.map((member) => presentMember(member)),
      page,
      pageSize: 50,
      total,
    });
  },
);

membersRouter.post(
  '/',
  authenticate,
  requirePermission('members:write'),
  async (req, res) => {
    const actor = accountFromResponse(res);
    if (!actor || !isRecord(req.body)) {
      res.status(400).json({ error: 'A JSON member body is required.' });
      return;
    }
    try {
      if (req.body.privacyConsent !== true) {
        res.status(400).json({
          error: 'The member must accept the privacy notice before registration.',
        });
        return;
      }
      const fields = normalizeMemberFields(req.body, false);
      const name = fields.name;
      const gender = fields.gender;
      if (!name || !gender) {
        throw new Error('Validated member fields are incomplete.');
      }
      const result = await runIdempotent(
        actor,
        req.get('Idempotency-Key') ?? '',
        'member:create',
        req.body,
        async (transaction) => {
          const goer = await transaction.goer.create({
            data: {
              ...fields,
              name,
              gender,
              gymId: actor.gymId,
              privacyConsentAt: new Date(),
            },
          });
          const member = await transaction.member.create({
            data: {
              goerId: goer.id,
              createdByAccountId: actor.accountId,
              memberCode: `PENDING-${randomUUID()}`,
            },
          });
          const memberCode = `MEM-${gymDate().slice(0, 4)}-${String(member.id).padStart(6, '0')}`;
          const updatedMember = await transaction.member.update({
            where: { id: member.id },
            data: { memberCode },
          });
          await writeAudit(
            transaction,
            actor,
            'MEMBER_CREATED',
            'Member',
            updatedMember.id,
            { memberCode },
          );
          return {
            statusCode: 201,
            body: {
              member: {
                id: updatedMember.id,
                memberCode: updatedMember.memberCode,
                name: goer.name,
                email: goer.email,
                phone: goer.phone,
                gender: goer.gender,
                birthDate: goer.birthDate,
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
        res
          .status(409)
          .json({ error: 'A member with this email already exists.' });
        return;
      }
      throw error;
    }
  },
);

membersRouter.get(
  '/:id',
  authenticate,
  requirePermission('members:read'),
  async (req, res) => {
    const actor = accountFromResponse(res);
    const id = parseId(req.params.id);
    if (!actor || !id) {
      res.status(400).json({ error: 'A valid member identifier is required.' });
      return;
    }
    const member = await prisma.member.findFirst({
      where: { id, goer: { is: { gymId: actor.gymId } } },
      include: {
        ...memberInclude,
      },
    });
    if (!member) {
      res.status(404).json({ error: 'Member not found.' });
      return;
    }
    res.json({
      member: {
        ...presentMember(member),
        memberships: member.memberships.map((membership) =>
          membershipSummary(membership, gymDate()),
        ),
      },
    });
  },
);

membersRouter.patch(
  '/:id',
  authenticate,
  requirePermission('members:write'),
  async (req, res) => {
    const actor = accountFromResponse(res);
    const id = parseId(req.params.id);
    if (!actor || !id || !isRecord(req.body)) {
      res
        .status(400)
        .json({
          error: 'A valid member identifier and JSON body are required.',
        });
      return;
    }
    try {
      const fields = normalizeMemberFields(req.body, true);
      if (Object.keys(fields).length === 0) {
        res
          .status(400)
          .json({ error: 'Provide at least one member field to update.' });
        return;
      }
      const member = await prisma.member.findFirst({
        where: { id, goer: { is: { gymId: actor.gymId } } },
        select: { id: true, goerId: true },
      });
      if (!member) {
        res.status(404).json({ error: 'Member not found.' });
        return;
      }
      const goer = await prisma.$transaction(async (transaction) => {
        const updatedGoer = await transaction.goer.update({
          where: { id: member.goerId },
          data: fields,
        });
        await writeAudit(
          transaction,
          actor,
          'MEMBER_UPDATED',
          'Member',
          member.id,
          { changedFields: Object.keys(fields) },
        );
        return updatedGoer;
      });
      res.json({
        member: {
          id: member.id,
          name: goer.name,
          email: goer.email,
          phone: goer.phone,
          gender: goer.gender,
          birthDate: goer.birthDate ? dateOnly(goer.birthDate) : null,
        },
      });
    } catch (error) {
      if (reportApiError(error, res)) {
        return;
      }
      if (isUniqueViolation(error)) {
        res
          .status(409)
          .json({ error: 'A member with this email already exists.' });
        return;
      }
      throw error;
    }
  },
);

membersRouter.post(
  '/:id/memberships',
  authenticate,
  requirePermission('payments:write'),
  async (req, res) => {
    const actor = accountFromResponse(res);
    const memberId = parseId(req.params.id);
    if (!actor || !memberId) {
      res.status(400).json({ error: 'A valid member identifier is required.' });
      return;
    }
    try {
      const sale = parseMembershipSale(req.body);
      const result = await runIdempotent(
        actor,
        req.get('Idempotency-Key') ?? '',
        'membership:sell',
        { memberId, ...req.body },
        async (transaction) => {
          await transaction.$queryRaw`
            SELECT pg_advisory_xact_lock(${actor.gymId}, ${memberId})
          `;
          const member = await transaction.member.findFirst({
            where: { id: memberId, goer: { is: { gymId: actor.gymId } } },
            select: {
              id: true,
              memberCode: true,
              goer: { select: { name: true } },
            },
          });
          if (!member) {
            throw new ApiError(404, 'Member not found.');
          }
          const gym = await transaction.gym.findUnique({
            where: { id: actor.gymId },
            select: { name: true },
          });
          if (!gym) {
            throw new ApiError(404, 'Gym not found.');
          }
          const plan = await transaction.membershipPlan.findFirst({
            where: { id: sale.planId, gymId: actor.gymId, isActive: true },
          });
          if (!plan) {
            throw new ApiError(
              409,
              'This membership plan is no longer available.',
            );
          }

          const today = gymDate();
          const startLimit = dateAtMidnight(today);
          const currentMembership = await transaction.membership.findFirst({
            where: {
              memberId,
              status: MembershipStatus.ACTIVE,
              endDate: { gt: startLimit },
            },
            orderBy: { endDate: 'desc' },
            include: paidPaymentsInclude,
          });
          if (
            currentMembership &&
            paidAmount(currentMembership).lessThan(currentMembership.price)
          ) {
            throw new ApiError(
              409,
              'The current membership is not fully paid; ask a manager to review it.',
              'CURRENT_MEMBERSHIP_UNPAID',
            );
          }

          const startDateString = currentMembership
            ? dateOnly(currentMembership.endDate)
            : today;
          const endDateString = addCalendarMonths(startDateString, plan.months);
          const membership = await transaction.membership.create({
            data: {
              memberId,
              planId: plan.id,
              planName: plan.name,
              months: plan.months,
              price: plan.price,
              startDate: dateAtMidnight(startDateString),
              endDate: dateAtMidnight(endDateString),
              status: MembershipStatus.ACTIVE,
            },
          });
          const payment = await transaction.payment.create({
            data: {
              memberId,
              membershipId: membership.id,
              amount: plan.price,
              method: sale.method,
              status: 'PAID',
              receiptNumber: sale.receiptNumber,
              reference: sale.reference,
              notes: sale.notes,
            },
          });
          await writeAudit(
            transaction,
            actor,
            'MEMBERSHIP_SOLD',
            'Membership',
            membership.id,
            {
              memberId,
              paymentId: payment.id,
              planId: plan.id,
              planName: plan.name,
              months: plan.months,
              price: plan.price.toFixed(2),
              method: sale.method,
            },
          );
          const fullMembership = await transaction.membership.findUniqueOrThrow(
            {
              where: { id: membership.id },
              include: paidPaymentsInclude,
            },
          );
          const receipt = createPaymentReceipt({
            gymId: actor.gymId,
            entityId: payment.id,
            kind: 'M',
            gymName: gym.name,
            customerName: member.goer.name,
            customerCode: member.memberCode,
            service: `Mensalidade ${plan.name} · ${plan.months} ${plan.months === 1 ? 'mês' : 'meses'}`,
            amount: payment.amount.toFixed(2),
            paymentMethod: payment.method,
            paidAt: payment.paidAt,
            externalReference: payment.receiptNumber ?? payment.reference,
            periodStart: dateOnly(membership.startDate),
            periodEnd: dateOnly(membership.endDate),
          });
          return {
            statusCode: 201,
            body: {
              membership: membershipSummary(fullMembership, today),
              payment: {
                id: payment.id,
                amount: payment.amount.toFixed(2),
                method: payment.method,
                status: payment.status,
                paidAt: payment.paidAt,
                receiptNumber: payment.receiptNumber,
                reference: payment.reference,
              },
              receipt,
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

membersRouter.patch(
  '/memberships/:membershipId/cancel',
  authenticate,
  requirePermission('memberships:cancel'),
  async (req, res) => {
    const actor = accountFromResponse(res);
    const membershipId = parseId(req.params.membershipId);
    if (!actor || !membershipId) {
      res
        .status(400)
        .json({ error: 'A valid membership identifier is required.' });
      return;
    }
    const membership = await prisma.membership.findUnique({
      where: { id: membershipId },
      select: {
        id: true,
        status: true,
        memberId: true,
        member: { select: { goer: { select: { gymId: true } } } },
      },
    });
    if (!membership || membership.member.goer.gymId !== actor.gymId) {
      res.status(404).json({ error: 'Membership not found.' });
      return;
    }
    if (membership.status === MembershipStatus.CANCELLED) {
      res.json({ status: 'CANCELLED' });
      return;
    }
    const updated = await prisma.$transaction(async (transaction) => {
      await transaction.$queryRaw`
        SELECT pg_advisory_xact_lock(${actor.gymId}, ${membership.memberId})
      `;
      const current = await transaction.membership.findUnique({
        where: { id: membershipId },
        select: { status: true },
      });
      if (!current) {
        throw new ApiError(404, 'Membership not found.');
      }
      if (current.status === MembershipStatus.CANCELLED) {
        return { status: MembershipStatus.CANCELLED, changed: false };
      }
      const cancelled = await transaction.membership.update({
        where: { id: membershipId },
        data: { status: MembershipStatus.CANCELLED },
        select: { status: true },
      });
      await writeAudit(
        transaction,
        actor,
        'MEMBERSHIP_CANCELLED',
        'Membership',
        membershipId,
      );
      return { status: cancelled.status, changed: true };
    });
    res.json({ status: updated.status });
  },
);
