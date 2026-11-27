import {
  MembershipStatus,
  PaymentMethod,
  PaymentStatus,
  Prisma,
} from '@prisma/client';
import type { Response } from 'express';
import type { AuthContext } from '../auth/types.js';
import { canCheckIn, dateOnly, membershipDisplayStatus } from './domain.js';
import { ApiError, sendApiError } from './idempotency.js';

export const paidPaymentsInclude = {
  payments: {
    where: { status: PaymentStatus.PAID },
    select: { amount: true },
  },
  plan: {
    select: { isPromotional: true },
  },
} satisfies Prisma.MembershipInclude;

export type MembershipWithPaidPayments = Prisma.MembershipGetPayload<{
  include: typeof paidPaymentsInclude;
}>;

export type PaymentReceiptData = {
  gymName: string;
  receiptCode: string;
  customerName: string;
  customerCode: string | null;
  service: string;
  amount: string;
  paymentMethod: PaymentMethod;
  paidAt: string;
  externalReference: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  items: { name: string; quantity: number; amount: string }[];
};

export function createPaymentReceipt(input: {
  gymId: number;
  entityId: number;
  kind: 'M' | 'V';
  gymName: string;
  customerName: string;
  customerCode: string | null;
  service: string;
  amount: string;
  paymentMethod: PaymentMethod;
  paidAt: Date;
  externalReference: string | null;
  periodStart?: string | null;
  periodEnd?: string | null;
  items?: PaymentReceiptData['items'];
}): PaymentReceiptData {
  return {
    gymName: input.gymName,
    receiptCode: `GF-${input.gymId.toString().padStart(4, '0')}-${input.kind}-${input.entityId.toString().padStart(8, '0')}`,
    customerName: input.customerName,
    customerCode: input.customerCode,
    service: input.service,
    amount: input.amount,
    paymentMethod: input.paymentMethod,
    paidAt: input.paidAt.toISOString(),
    externalReference: input.externalReference,
    periodStart: input.periodStart ?? null,
    periodEnd: input.periodEnd ?? null,
    items: input.items ?? [],
  };
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function accountFromResponse(response: Response): AuthContext | null {
  return response.locals.auth ?? null;
}

export function parseId(value: string | undefined): number | null {
  if (!value) {
    return null;
  }
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

export function parseMoney(value: unknown): Prisma.Decimal | null {
  if (
    typeof value !== 'string' ||
    !/^(?:0|[1-9]\d{0,7})(?:\.\d{1,2})?$/.test(value)
  ) {
    return null;
  }
  const amount = new Prisma.Decimal(value);
  return amount.greaterThan(0) ? amount : null;
}

export function paidAmount(
  membership: MembershipWithPaidPayments,
): Prisma.Decimal {
  return membership.payments.reduce(
    (total, payment) => total.add(payment.amount),
    new Prisma.Decimal(0),
  );
}

export function membershipSummary(
  membership: MembershipWithPaidPayments,
  today: string,
) {
  const totalPaid = paidAmount(membership);
  const displayStatus = membershipDisplayStatus(
    {
      status: membership.status,
      startDate: membership.startDate,
      endDate: membership.endDate,
      price: membership.price.toNumber(),
      paidAmount: totalPaid.toNumber(),
    },
    today,
  );
  return {
    id: membership.id,
    planName: membership.planName,
    isPromotional: membership.plan?.isPromotional ?? false,
    months: membership.months,
    price: membership.price.toFixed(2),
    paidAmount: totalPaid.toFixed(2),
    startDate: dateOnly(membership.startDate),
    endDate: dateOnly(membership.endDate),
    status: displayStatus,
    accessAllowed: canCheckIn(displayStatus),
  };
}

export function reportApiError(error: unknown, response: Response): boolean {
  return sendApiError(error, response);
}

export async function writeAudit(
  transaction: Prisma.TransactionClient,
  actor: AuthContext,
  action: string,
  entityType: string,
  entityId: number | null,
  metadata?: Prisma.InputJsonObject,
): Promise<void> {
  await transaction.auditLog.create({
    data: {
      gymId: actor.gymId,
      actorAccountId: actor.accountId,
      action,
      entityType,
      entityId,
      ...(metadata ? { metadata } : {}),
    },
  });
}

export function validateDateInput(value: unknown): Date | null | undefined {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return undefined;
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || dateOnly(date) !== value) {
    return undefined;
  }
  return date;
}

export const listPageSize = 50;

export function parsePageParam(value: unknown): number | null {
  if (value === undefined) {
    return 1;
  }
  const page = typeof value === 'string' ? Number(value) : NaN;
  return Number.isSafeInteger(page) && page >= 1 && page <= 100000
    ? page
    : null;
}

export function isUniqueViolation(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  );
}

export function isActiveStoredMembership(
  membership: MembershipWithPaidPayments,
): boolean {
  return membership.status === MembershipStatus.ACTIVE;
}
