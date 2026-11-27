import assert from 'node:assert/strict';
import test from 'node:test';
import { Prisma } from '@prisma/client';
import {
  calculatePromotion,
  type PromotionRule,
  type PromotionSale,
} from './promotion-rules.js';

const promotion: PromotionRule = {
  gymId: 1,
  planIds: [4],
  active: true,
  startDate: '2026-11-01',
  endDate: '2026-11-30',
  audience: { kind: 'ALL' },
  code: null,
  discount: { type: 'PERCENT', value: new Prisma.Decimal(25) },
};

const sale: PromotionSale = {
  gymId: 1,
  planId: 4,
  price: new Prisma.Decimal('1200.00'),
  saleDate: '2026-11-15',
  memberRegisteredAt: new Date('2026-11-10T12:00:00Z'),
  imported: false,
  code: null,
};

test('percentage and fixed discounts preserve the original price and cap at zero', () => {
  const percentage = calculatePromotion(promotion, sale);
  assert.equal(percentage.eligible, true);
  if (!percentage.eligible) throw new Error('Expected eligible promotion.');
  assert.equal(percentage.originalPrice.toFixed(2), '1200.00');
  assert.equal(percentage.discount.toFixed(2), '300.00');
  assert.equal(percentage.price.toFixed(2), '900.00');

  const fixed = calculatePromotion(
    {
      ...promotion,
      discount: { type: 'FIXED', value: new Prisma.Decimal(1500) },
    },
    sale,
  );
  assert.equal(fixed.eligible, true);
  if (!fixed.eligible) throw new Error('Expected eligible promotion.');
  assert.equal(fixed.discount.toFixed(2), '1200.00');
  assert.equal(fixed.price.toFixed(2), '0.00');

  const full = calculatePromotion(
    {
      ...promotion,
      discount: { type: 'PERCENT', value: new Prisma.Decimal(100) },
    },
    sale,
  );
  assert.equal(full.eligible, true);
  if (!full.eligible) throw new Error('Expected eligible promotion.');
  assert.equal(full.price.toFixed(2), '0.00');

  const rounded = calculatePromotion(
    {
      ...promotion,
      discount: { type: 'PERCENT', value: new Prisma.Decimal('12.5') },
    },
    { ...sale, price: new Prisma.Decimal('1.00') },
  );
  assert.equal(rounded.eligible, true);
  if (!rounded.eligible) throw new Error('Expected eligible promotion.');
  assert.equal(rounded.discount.toFixed(2), '0.13');
  assert.equal(rounded.price.toFixed(2), '0.87');
});

test('promotion applies only within its gym, plans and inclusive dates', () => {
  assert.deepEqual(calculatePromotion(promotion, { ...sale, gymId: 2 }), {
    eligible: false,
    reason: 'GYM',
  });
  assert.deepEqual(calculatePromotion(promotion, { ...sale, planId: 5 }), {
    eligible: false,
    reason: 'PLAN',
  });
  assert.deepEqual(
    calculatePromotion(promotion, { ...sale, saleDate: '2026-12-01' }),
    { eligible: false, reason: 'DATE' },
  );
  assert.equal(
    calculatePromotion(promotion, { ...sale, saleDate: '2026-11-01' }).eligible,
    true,
  );
  assert.equal(
    calculatePromotion(promotion, { ...sale, saleDate: '2026-11-30' }).eligible,
    true,
  );
  assert.deepEqual(calculatePromotion({ ...promotion, active: false }, sale), {
    eligible: false,
    reason: 'INACTIVE',
  });
});

test('date-conditioned audiences use the Maputo registration day and exclude imports or unknown origin', () => {
  const newMembers: PromotionRule = {
    ...promotion,
    audience: { kind: 'NEW', cutoffDate: '2026-11-10' },
  };
  const atCutoff = {
    ...sale,
    memberRegisteredAt: new Date('2026-11-09T22:00:00Z'),
  };
  assert.equal(calculatePromotion(newMembers, atCutoff).eligible, true);
  assert.deepEqual(
    calculatePromotion(newMembers, {
      ...atCutoff,
      memberRegisteredAt: new Date('2026-11-09T21:59:59Z'),
    }),
    { eligible: false, reason: 'AUDIENCE' },
  );
  assert.deepEqual(
    calculatePromotion(newMembers, { ...atCutoff, imported: true }),
    { eligible: false, reason: 'AUDIENCE' },
  );
  assert.deepEqual(
    calculatePromotion(newMembers, { ...atCutoff, imported: null }),
    { eligible: false, reason: 'AUDIENCE' },
  );
  assert.equal(
    calculatePromotion(promotion, { ...sale, imported: true }).eligible,
    true,
  );

  const existing: PromotionRule = {
    ...promotion,
    audience: { kind: 'EXISTING', cutoffDate: '2026-11-10' },
  };
  assert.equal(
    calculatePromotion(existing, {
      ...sale,
      memberRegisteredAt: new Date('2026-11-09T21:59:59Z'),
    }).eligible,
    true,
  );
  assert.deepEqual(calculatePromotion(existing, atCutoff), {
    eligible: false,
    reason: 'AUDIENCE',
  });
});

test('a configured code is required, compared without case or surrounding spaces', () => {
  const coded = { ...promotion, code: 'GYM10' };
  assert.deepEqual(calculatePromotion(coded, sale), {
    eligible: false,
    reason: 'CODE',
  });
  assert.deepEqual(calculatePromotion(coded, { ...sale, code: 'WRONG' }), {
    eligible: false,
    reason: 'CODE',
  });
  assert.equal(
    calculatePromotion(coded, { ...sale, code: ' gym10 ' }).eligible,
    true,
  );
});

test('invalid dates, prices and discounts are rejected rather than silently used', () => {
  assert.throws(
    () => calculatePromotion({ ...promotion, startDate: '2026-02-30' }, sale),
    /calendar date/,
  );
  assert.throws(
    () => calculatePromotion({ ...promotion, endDate: '2026-10-31' }, sale),
    /start date/,
  );
  assert.throws(
    () =>
      calculatePromotion(promotion, { ...sale, price: new Prisma.Decimal(0) }),
    /plan price/,
  );
  assert.throws(
    () =>
      calculatePromotion(
        {
          ...promotion,
          discount: { type: 'PERCENT', value: new Prisma.Decimal(101) },
        },
        sale,
      ),
    /discount/,
  );
  assert.throws(
    () =>
      calculatePromotion(
        {
          ...promotion,
          discount: { type: 'FIXED', value: new Prisma.Decimal('1.001') },
        },
        sale,
      ),
    /discount/,
  );
});
