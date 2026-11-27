import assert from 'node:assert/strict';
import test from 'node:test';
import { PaymentMethod, Prisma } from '@prisma/client';
import { ApiError } from './idempotency.js';
import {
  assertAccountChargeMembership,
  parseSaleInput,
} from './product-sales.js';

const counterSale = {
  mode: 'PAY_NOW',
  method: PaymentMethod.CASH,
  items: [{ productId: 1, quantity: 1 }],
};

test('counter sale requires and trims a customer name for its receipt', () => {
  assert.throws(
    () => parseSaleInput(counterSale),
    /Enter the customer name for a counter sale/,
  );
  assert.equal(
    parseSaleInput({ ...counterSale, customerName: '  Ana  ' }).customerName,
    'Ana',
  );
});

test('a member-linked sale uses the member record instead of a typed name', () => {
  assert.equal(
    parseSaleInput({
      ...counterSale,
      memberId: 12,
      customerName: 'Different name',
    }).customerName,
    null,
  );
});

test('product credit requires a positive, fully paid membership', () => {
  assert.throws(
    () =>
      assertAccountChargeMembership(
        new Prisma.Decimal(0),
        new Prisma.Decimal(0),
      ),
    (error: unknown) =>
      error instanceof ApiError &&
      error.code === 'FREE_MEMBERSHIP_CREDIT_NOT_ALLOWED',
  );
  assert.throws(
    () =>
      assertAccountChargeMembership(
        new Prisma.Decimal(100),
        new Prisma.Decimal(99),
      ),
    (error: unknown) =>
      error instanceof ApiError && error.code === 'CURRENT_MEMBERSHIP_UNPAID',
  );
  assert.doesNotThrow(() =>
    assertAccountChargeMembership(
      new Prisma.Decimal(100),
      new Prisma.Decimal(100),
    ),
  );
});
