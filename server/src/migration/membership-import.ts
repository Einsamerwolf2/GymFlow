import { MembershipStatus, PaymentMethod, Prisma } from '@prisma/client';
import { ApiError } from '../reception/idempotency.js';

export type MembershipImportRow = {
  legacyMemberCode: string;
  legacyMembershipCode: string;
  planName: string | null;
  months: number;
  price: string;
  startDate: string;
  endDate: string;
  status: MembershipStatus;
  paymentAmount: string | null;
  paymentDate: string | null;
  paymentMethod: PaymentMethod | null;
  receiptNumber: string | null;
  reference: string | null;
  notes: string | null;
};

function optionalText(value: unknown, maxLength: number): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || value.trim().length > maxLength) {
    throw new ApiError(400, 'A text field is invalid.');
  }
  return value.trim() || null;
}

function dateOnly(value: unknown, field: string): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new ApiError(400, `${field} must use YYYY-MM-DD.`);
  }
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new ApiError(400, `${field} is not a valid calendar date.`);
  }
  return value;
}

function positiveMoney(value: unknown, field: string): string {
  const amount = String(value ?? '').trim();
  if (!/^(?:0|[1-9]\d{0,7})(?:\.\d{1,2})?$/.test(amount)) {
    throw new ApiError(400, `${field} must be a positive amount with at most two decimals.`);
  }
  const decimal = new Prisma.Decimal(amount);
  if (!decimal.greaterThan(0)) {
    throw new ApiError(400, `${field} must be greater than zero.`);
  }
  return decimal.toFixed(2);
}

export function normalizeMembershipImportRow(
  raw: unknown,
): MembershipImportRow {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new ApiError(400, 'The row is not an object.');
  }
  const record = raw as Record<string, unknown>;
  const legacyMemberCode = optionalText(
    record.legacyMemberCode ?? record.memberCode,
    32,
  );
  const legacyMembershipCode = optionalText(record.legacyMembershipCode, 64);
  if (!legacyMemberCode || !legacyMembershipCode) {
    throw new ApiError(400, 'Member and legacy membership codes are required.');
  }
  const planName = optionalText(record.planName, 120);
  const monthsValue = Number(record.months);
  if (!Number.isSafeInteger(monthsValue) || monthsValue < 1 || monthsValue > 1200) {
    throw new ApiError(400, 'Months must be an integer from 1 to 1200.');
  }
  const price = positiveMoney(record.price, 'Membership price');
  const startDate = dateOnly(record.startDate, 'Start date');
  const endDate = dateOnly(record.endDate, 'End date');
  if (endDate <= startDate) {
    throw new ApiError(400, 'Membership end date must be after its start date.');
  }

  const statusValue = record.status || 'ACTIVE';
  const status = Object.values(MembershipStatus).find(
    (candidate) => candidate === statusValue,
  );
  if (!status) {
    throw new ApiError(400, 'Membership status must be ACTIVE, EXPIRED, CANCELLED, or SUSPENDED.');
  }

  const rawAmount = optionalText(record.paymentAmount, 16);
  const rawDate = optionalText(record.paymentDate, 10);
  const rawMethod = optionalText(record.paymentMethod, 32);
  const hasPaymentField = Boolean(rawAmount || rawDate || rawMethod);
  if (hasPaymentField && (!rawAmount || !rawDate || !rawMethod)) {
    throw new ApiError(400, 'A payment requires amount, date, and method together.');
  }

  let paymentAmount: string | null = null;
  let paymentDate: string | null = null;
  let paymentMethod: PaymentMethod | null = null;
  if (hasPaymentField) {
    paymentAmount = positiveMoney(rawAmount, 'Payment amount');
    paymentDate = dateOnly(rawDate, 'Payment date');
    paymentMethod = Object.values(PaymentMethod).find(
      (candidate) => candidate === rawMethod,
    ) ?? null;
    if (!paymentMethod) {
      throw new ApiError(400, 'Payment method is not supported.');
    }
  }

  return {
    legacyMemberCode: legacyMemberCode.toUpperCase(),
    legacyMembershipCode: legacyMembershipCode.toUpperCase(),
    planName,
    months: monthsValue,
    price,
    startDate,
    endDate,
    status,
    paymentAmount,
    paymentDate,
    paymentMethod,
    receiptNumber: optionalText(record.receiptNumber, 100),
    reference: optionalText(record.reference, 120),
    notes: optionalText(record.notes, 1000),
  };
}

export function membershipImportIdentity(row: MembershipImportRow): string {
  return JSON.stringify({
    legacyMemberCode: row.legacyMemberCode,
    legacyMembershipCode: row.legacyMembershipCode,
    planName: row.planName,
    months: row.months,
    price: row.price,
    startDate: row.startDate,
    endDate: row.endDate,
    status: row.status,
  });
}

export function validateMembershipImportGroup(
  rows: MembershipImportRow[],
): { totalPaid: Prisma.Decimal; membership: MembershipImportRow } {
  const [membership] = rows;
  if (!membership || rows.some((row) => membershipImportIdentity(row) !== membershipImportIdentity(membership))) {
    throw new ApiError(400, 'Rows sharing a legacy membership code must have identical membership details.');
  }
  const paymentSignatures = new Set<string>();
  const totalPaid = rows.reduce((total, row) => {
    if (!row.paymentAmount || !row.paymentDate || !row.paymentMethod) return total;
    const signature = JSON.stringify([
      row.paymentAmount,
      row.paymentDate,
      row.paymentMethod,
      row.receiptNumber,
      row.reference,
    ]);
    if (paymentSignatures.has(signature)) {
      throw new ApiError(400, 'Duplicate historical payment rows were found.');
    }
    paymentSignatures.add(signature);
    return total.add(row.paymentAmount);
  }, new Prisma.Decimal(0));
  if (totalPaid.greaterThan(membership.price)) {
    throw new ApiError(400, 'Historical payments exceed the membership price.');
  }
  return { totalPaid, membership };
}
