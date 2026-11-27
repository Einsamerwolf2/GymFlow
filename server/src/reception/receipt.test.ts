import assert from 'node:assert/strict';
import test from 'node:test';
import { PaymentMethod } from '@prisma/client';
import { createPaymentReceipt } from './common.js';

test('payment receipt identity and gym details are stable for reprints', () => {
  const receipt = createPaymentReceipt({
    gymId: 12,
    entityId: 345,
    kind: 'M',
    gymName: 'Ginásio Maputo',
    customerName: 'Ana Mucavele',
    customerCode: 'MEM-2026-0345',
    service: 'Mensalidade Trimestral · 3 meses',
    amount: '2500.00',
    paymentMethod: PaymentMethod.MPESA,
    paidAt: new Date('2026-11-20T14:30:00.000Z'),
    externalReference: 'MPESA-123',
    periodStart: '2026-11-20',
    periodEnd: '2027-02-20',
  });

  assert.equal(receipt.receiptCode, 'GF-0012-M-00000345');
  assert.equal(receipt.gymName, 'Ginásio Maputo');
  assert.equal(receipt.customerName, 'Ana Mucavele');
  assert.equal(receipt.amount, '2500.00');
  assert.equal(receipt.paidAt, '2026-11-20T14:30:00.000Z');
  assert.deepEqual(receipt.items, []);
});
