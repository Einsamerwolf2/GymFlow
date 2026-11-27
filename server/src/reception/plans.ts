import { Prisma } from '@prisma/client';
import { Router } from 'express';
import { authenticate, requirePermission } from '../auth/middleware.js';
import { hasPermission } from '../auth/permissions.js';
import { prisma } from '../db.js';
import { accountFromResponse, isRecord, parseMoney, reportApiError, writeAudit } from './common.js';
import { ApiError } from './idempotency.js';

function parsePlanFields(body: unknown, partial = false): {
  name?: string;
  months?: number;
  price?: Prisma.Decimal;
  isActive?: boolean;
  isPromotional?: boolean;
} {
  if (!isRecord(body)) {
    throw new ApiError(400, 'A JSON membership-plan body is required.');
  }
  const fields: {
    name?: string;
    months?: number;
    price?: Prisma.Decimal;
    isActive?: boolean;
    isPromotional?: boolean;
  } = {};
  if (!partial || 'name' in body) {
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (name.length < 2 || name.length > 100) {
      throw new ApiError(400, 'Plan name must contain 2 to 100 characters.');
    }
    fields.name = name;
  }
  if (!partial || 'months' in body) {
    if (
      typeof body.months !== 'number' ||
      !Number.isInteger(body.months) ||
      body.months < 1 ||
      body.months > 36
    ) {
      throw new ApiError(400, 'Plan duration must be from 1 to 36 months.');
    }
    fields.months = body.months;
  }
  if (!partial || 'price' in body) {
    const price = parseMoney(body.price);
    if (!price) {
      throw new ApiError(400, 'Enter a positive price with at most two decimal places.');
    }
    fields.price = price;
  }
  if ('isActive' in body) {
    if (typeof body.isActive !== 'boolean') {
      throw new ApiError(400, 'Plan active status must be true or false.');
    }
    fields.isActive = body.isActive;
  }
  if ('isPromotional' in body) {
    if (typeof body.isPromotional !== 'boolean') {
      throw new ApiError(400, 'Promotional plan status must be true or false.');
    }
    fields.isPromotional = body.isPromotional;
  }
  return fields;
}

export const membershipPlansRouter = Router();

membershipPlansRouter.get(
  '/',
  authenticate,
  async (_req, res) => {
    const actor = accountFromResponse(res);
    if (!actor) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (
      !hasPermission(actor.role, 'payments:write') &&
      !hasPermission(actor.role, 'membership-plans:manage')
    ) {
      res.status(403).json({ error: 'You do not have permission to view membership plans.' });
      return;
    }
    const plans = await prisma.membershipPlan.findMany({
      where: {
        gymId: actor.gymId,
        ...(hasPermission(actor.role, 'membership-plans:manage')
          ? {}
          : { isActive: true }),
      },
      orderBy: [{ isActive: 'desc' }, { months: 'asc' }, { name: 'asc' }],
    });
    res.json({
      plans: plans.map((plan) => ({
        id: plan.id,
        name: plan.name,
        months: plan.months,
        price: plan.price.toFixed(2),
        isActive: plan.isActive,
        isPromotional: plan.isPromotional,
      })),
    });
  },
);

membershipPlansRouter.post(
  '/',
  authenticate,
  requirePermission('membership-plans:manage'),
  async (req, res) => {
    const actor = accountFromResponse(res);
    if (!actor) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    try {
      const fields = parsePlanFields(req.body);
      const { name, months, price } = fields;
      if (name === undefined || months === undefined || price === undefined) {
        throw new Error('Validated membership plan is incomplete.');
      }
      const plan = await prisma.$transaction(async (transaction) => {
        const created = await transaction.membershipPlan.create({
          data: {
            gymId: actor.gymId,
            name,
            months,
            price,
            isActive: fields.isActive ?? true,
            isPromotional: fields.isPromotional ?? false,
          },
        });
        await writeAudit(
          transaction,
          actor,
          'MEMBERSHIP_PLAN_CREATED',
          'MembershipPlan',
          created.id,
          {
            name: created.name,
            months: created.months,
            price: created.price.toFixed(2),
          },
        );
        return created;
      });
      res.status(201).json({
        plan: {
          id: plan.id,
          name: plan.name,
          months: plan.months,
          price: plan.price.toFixed(2),
          isActive: plan.isActive,
          isPromotional: plan.isPromotional,
        },
      });
    } catch (error) {
      if (reportApiError(error, res)) {
        return;
      }
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        res.status(409).json({ error: 'A plan with this name already exists.' });
        return;
      }
      throw error;
    }
  },
);

membershipPlansRouter.patch(
  '/:id',
  authenticate,
  requirePermission('membership-plans:manage'),
  async (req, res) => {
    const actor = accountFromResponse(res);
    const id = Number(req.params.id);
    if (!actor || !Number.isSafeInteger(id) || id < 1) {
      res.status(400).json({ error: 'A valid plan identifier is required.' });
      return;
    }
    try {
      const fields = parsePlanFields(req.body, true);
      if (Object.keys(fields).length === 0) {
        res.status(400).json({ error: 'Provide at least one plan field to update.' });
        return;
      }
      const existing = await prisma.membershipPlan.findFirst({
        where: { id, gymId: actor.gymId },
        select: { id: true },
      });
      if (!existing) {
        res.status(404).json({ error: 'Membership plan not found.' });
        return;
      }
      const plan = await prisma.$transaction(async (transaction) => {
        const updated = await transaction.membershipPlan.update({
          where: { id },
          data: fields,
        });
        await writeAudit(
          transaction,
          actor,
          'MEMBERSHIP_PLAN_UPDATED',
          'MembershipPlan',
          id,
          { changedFields: Object.keys(fields) },
        );
        return updated;
      });
      res.json({
        plan: {
          id: plan.id,
          name: plan.name,
          months: plan.months,
          price: plan.price.toFixed(2),
          isActive: plan.isActive,
          isPromotional: plan.isPromotional,
        },
      });
    } catch (error) {
      if (reportApiError(error, res)) {
        return;
      }
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        res.status(409).json({ error: 'A plan with this name already exists.' });
        return;
      }
      throw error;
    }
  },
);
