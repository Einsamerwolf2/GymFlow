import assert from 'node:assert/strict';
import test from 'node:test';
import { MembershipStatus } from '@prisma/client';
import {
  addCalendarMonths,
  addCalendarDays,
  canCheckIn,
  gymDate,
  gymDayStart,
  membershipDisplayStatus,
} from './domain.js';

function membership(
  endDate: string,
  paidAmount = 100,
): Parameters<typeof membershipDisplayStatus>[0] {
  return {
    status: MembershipStatus.ACTIVE,
    startDate: new Date('2026-01-01T00:00:00.000Z'),
    endDate: new Date(`${endDate}T00:00:00.000Z`),
    price: 100,
    paidAmount,
  };
}

test('Maputo calendar dates and day boundaries remain local-time correct', () => {
  assert.equal(gymDate(new Date('2026-11-20T21:59:00.000Z')), '2026-11-20');
  assert.equal(gymDate(new Date('2026-11-20T22:00:00.000Z')), '2026-11-21');
  assert.equal(
    gymDayStart('2026-11-21').toISOString(),
    '2026-11-20T22:00:00.000Z',
  );
});

test('membership warning and five-day grace boundaries are consistent', () => {
  assert.equal(
    membershipDisplayStatus(membership('2026-11-27'), '2026-11-20'),
    'EXPIRING',
  );
  assert.equal(
    membershipDisplayStatus(membership('2026-11-28'), '2026-11-20'),
    'ACTIVE',
  );
  assert.equal(
    membershipDisplayStatus(membership('2026-11-20'), '2026-11-20'),
    'GRACE',
  );
  assert.equal(
    membershipDisplayStatus(membership('2026-11-20'), '2026-11-24'),
    'GRACE',
  );
  assert.equal(
    membershipDisplayStatus(membership('2026-11-20'), '2026-11-25'),
    'EXPIRED',
  );
  assert.equal(canCheckIn('GRACE'), true);
  assert.equal(canCheckIn('EXPIRED'), false);
});

test('calendar month additions clamp to month end without overflow', () => {
  assert.equal(addCalendarMonths('2026-01-31', 1), '2026-02-28');
  assert.equal(addCalendarMonths('2026-11-30', 3), '2027-02-28');
  assert.equal(addCalendarDays('2026-11-20', 7), '2026-11-27');
});

test('unpaid memberships cannot grant access', () => {
  assert.equal(
    membershipDisplayStatus(membership('2026-12-20', 99), '2026-11-20'),
    'UNPAID',
  );
});

test('a free membership allows access only while its status and dates permit it', () => {
  const free = { ...membership('2026-12-20', 0), price: 0 };
  assert.equal(canCheckIn(membershipDisplayStatus(free, '2026-11-20')), true);
  assert.equal(
    canCheckIn(
      membershipDisplayStatus(
        { ...free, status: MembershipStatus.CANCELLED },
        '2026-11-20',
      ),
    ),
    false,
  );
  assert.equal(canCheckIn(membershipDisplayStatus(free, '2026-12-25')), false);
});
