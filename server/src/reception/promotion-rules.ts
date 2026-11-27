import { Prisma } from '@prisma/client';
import { gymDate } from './domain.js';

type Audience =
  | { kind: 'ALL' }
  | { kind: 'NEW' | 'EXISTING'; cutoffDate: string };

export type PromotionRule = {
  gymId: number;
  planIds: readonly number[];
  active: boolean;
  startDate: string;
  endDate: string;
  audience: Audience;
  code: string | null;
  discount: {
    type: 'PERCENT' | 'FIXED';
    value: Prisma.Decimal;
  };
};

export type PromotionSale = {
  gymId: number;
  planId: number;
  price: Prisma.Decimal;
  saleDate: string;
  memberRegisteredAt: Date;
  imported: boolean | null;
  code: string | null;
};

export type PromotionResult =
  | {
      eligible: false;
      reason: 'INACTIVE' | 'GYM' | 'PLAN' | 'DATE' | 'AUDIENCE' | 'CODE';
    }
  | {
      eligible: true;
      originalPrice: Prisma.Decimal;
      discount: Prisma.Decimal;
      price: Prisma.Decimal;
    };

function assertCalendarDate(value: string): void {
  const date = new Date(`${value}T00:00:00.000Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  ) {
    throw new Error('Invalid promotion calendar date.');
  }
}

function normalizedCode(value: string): string {
  return value.trim().toUpperCase();
}

export function calculatePromotion(
  promotion: PromotionRule,
  sale: PromotionSale,
): PromotionResult {
  assertCalendarDate(promotion.startDate);
  assertCalendarDate(promotion.endDate);
  assertCalendarDate(sale.saleDate);
  if (promotion.startDate > promotion.endDate) {
    throw new Error('Promotion start date must not be after its end date.');
  }
  if (promotion.audience.kind !== 'ALL') {
    assertCalendarDate(promotion.audience.cutoffDate);
  }
  if (!Number.isFinite(sale.memberRegisteredAt.getTime())) {
    throw new Error('Invalid member registration date.');
  }
  if (
    !sale.price.isFinite() ||
    sale.price.lte(0) ||
    sale.price.decimalPlaces() > 2
  ) {
    throw new Error('Invalid membership plan price.');
  }
  const value = promotion.discount.value;
  if (
    !value.isFinite() ||
    value.lte(0) ||
    value.decimalPlaces() > 2 ||
    (promotion.discount.type === 'PERCENT' && value.gt(100))
  ) {
    throw new Error('Invalid promotion discount.');
  }
  if (promotion.code !== null && !normalizedCode(promotion.code)) {
    throw new Error('Invalid promotion code.');
  }
  if (!promotion.active) return { eligible: false, reason: 'INACTIVE' };
  if (promotion.gymId !== sale.gymId) return { eligible: false, reason: 'GYM' };
  if (!promotion.planIds.includes(sale.planId))
    return { eligible: false, reason: 'PLAN' };
  if (
    sale.saleDate < promotion.startDate ||
    sale.saleDate > promotion.endDate
  ) {
    return { eligible: false, reason: 'DATE' };
  }
  if (promotion.audience.kind !== 'ALL') {
    if (sale.imported !== false) return { eligible: false, reason: 'AUDIENCE' };
    const registrationDate = gymDate(sale.memberRegisteredAt);
    const isNew = registrationDate >= promotion.audience.cutoffDate;
    if ((promotion.audience.kind === 'NEW') !== isNew) {
      return { eligible: false, reason: 'AUDIENCE' };
    }
  }
  if (
    promotion.code !== null &&
    (sale.code === null ||
      normalizedCode(sale.code) !== normalizedCode(promotion.code))
  ) {
    return { eligible: false, reason: 'CODE' };
  }
  const calculatedDiscount =
    promotion.discount.type === 'PERCENT'
      ? sale.price
          .mul(value)
          .div(100)
          .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)
      : value;
  const discount = Prisma.Decimal.min(calculatedDiscount, sale.price);
  return {
    eligible: true,
    originalPrice: sale.price,
    discount,
    price: sale.price.sub(discount),
  };
}
