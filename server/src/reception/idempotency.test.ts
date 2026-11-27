import assert from 'node:assert/strict';
import test from 'node:test';
import { requestHash } from './idempotency.js';

test('idempotency request hashes ignore object key ordering but detect changed values', () => {
  assert.equal(
    requestHash('membership:sell', { memberId: 7, sale: { months: 3, price: '2500' } }),
    requestHash('membership:sell', { sale: { price: '2500', months: 3 }, memberId: 7 }),
  );
  assert.notEqual(
    requestHash('membership:sell', { memberId: 7, months: 3 }),
    requestHash('membership:sell', { memberId: 7, months: 6 }),
  );
});
