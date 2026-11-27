import assert from 'node:assert/strict';
import test from 'node:test';
import {
  normalizeMembershipImportRow,
  validateMembershipImportGroup,
} from './membership-import.js';

function row(overrides: Record<string, unknown> = {}) {
  return normalizeMembershipImportRow({
    legacyMemberCode: 'old-001',
    legacyMembershipCode: 'membership-2024-01',
    planName: 'Anual',
    months: '12',
    price: '1200.00',
    startDate: '2024-01-01',
    endDate: '2025-01-01',
    status: 'EXPIRED',
    ...overrides,
  });
}

test('membership import accepts several payments for one historical membership', () => {
  const first = row({
    paymentAmount: '500',
    paymentDate: '2024-01-01',
    paymentMethod: 'CASH',
    receiptNumber: 'R-1',
  });
  const second = row({
    paymentAmount: '700',
    paymentDate: '2024-02-01',
    paymentMethod: 'MPESA',
    receiptNumber: 'R-2',
  });

  assert.equal(
    validateMembershipImportGroup([first, second]).totalPaid.toFixed(2),
    '1200.00',
  );
});

test('membership import rejects malformed dates and mismatched membership details', () => {
  assert.throws(() => row({ startDate: '2024-02-30' }), /valid calendar date/);
  assert.throws(
    () =>
      validateMembershipImportGroup([
        row(),
        row({ startDate: '2024-02-01' }),
      ]),
    /identical membership details/,
  );
});

test('membership import rejects duplicate payments and payments above price', () => {
  const payment = row({
    paymentAmount: '700',
    paymentDate: '2024-01-01',
    paymentMethod: 'CASH',
    receiptNumber: 'R-1',
  });
  assert.throws(
    () => validateMembershipImportGroup([payment, payment]),
    /Duplicate historical payment/,
  );

  assert.throws(
    () =>
      validateMembershipImportGroup([
        payment,
        row({
          paymentAmount: '700',
          paymentDate: '2024-02-01',
          paymentMethod: 'MPESA',
          receiptNumber: 'R-2',
        }),
      ]),
    /exceed the membership price/,
  );
});
