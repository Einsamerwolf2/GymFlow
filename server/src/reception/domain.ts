import { MembershipStatus } from '@prisma/client';

export type MembershipDisplayStatus =
  | 'ACTIVE'
  | 'EXPIRING'
  | 'GRACE'
  | 'CANCELLED'
  | 'SUSPENDED'
  | 'EXPIRED'
  | 'UNPAID'
  | 'UPCOMING';

export interface MembershipDates {
  status: MembershipStatus;
  startDate: Date;
  endDate: Date;
  price: number;
  paidAmount: number;
}

function moneyCents(amount: number): number {
  return Math.round(amount * 100);
}

function partsForDate(date: Date, timeZone: string): Record<string, string> {
  return Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(date)
      .filter((part) => part.type !== 'literal')
      .map((part) => [part.type, part.value]),
  );
}

export function gymDate(date = new Date()): string {
  const parts = partsForDate(date, 'Africa/Maputo');
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function dateOnly(value: Date): string {
  return value.toISOString().slice(0, 10);
}

export function dateAtMidnight(value: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error('Expected an ISO calendar date.');
  }
  return new Date(`${value}T00:00:00.000Z`);
}

export function gymDayStart(value: string): Date {
  const approximateUtc = dateAtMidnight(value);
  const parts = partsForDate(approximateUtc, 'Africa/Maputo');
  const localClockAsUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour ?? '0'),
    Number(parts.minute ?? '0'),
    Number(parts.second ?? '0'),
  );
  const offsetMs = localClockAsUtc - approximateUtc.getTime();
  return new Date(approximateUtc.getTime() - offsetMs);
}

export function addCalendarDays(value: string, days: number): string {
  const date = dateAtMidnight(value);
  date.setUTCDate(date.getUTCDate() + days);
  return dateOnly(date);
}

export function addCalendarMonths(value: string, months: number): string {
  const date = dateAtMidnight(value);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + months;
  const day = date.getUTCDate();
  const targetYear = year + Math.floor(month / 12);
  const targetMonth = ((month % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  return dateOnly(new Date(Date.UTC(targetYear, targetMonth, Math.min(day, lastDay))));
}

export function calendarDaysBetween(from: string, to: string): number {
  return (
    (dateAtMidnight(to).getTime() - dateAtMidnight(from).getTime()) /
    (24 * 60 * 60 * 1000)
  );
}

export function membershipDisplayStatus(
  membership: MembershipDates,
  today: string,
): MembershipDisplayStatus {
  if (membership.status === MembershipStatus.CANCELLED) {
    return 'CANCELLED';
  }
  if (membership.status === MembershipStatus.SUSPENDED) {
    return 'SUSPENDED';
  }
  if (moneyCents(membership.paidAmount) < moneyCents(membership.price)) {
    return 'UNPAID';
  }

  const start = dateOnly(membership.startDate);
  const end = dateOnly(membership.endDate);
  if (today < start) {
    return 'UPCOMING';
  }
  if (today < end) {
    return calendarDaysBetween(today, end) <= 7 ? 'EXPIRING' : 'ACTIVE';
  }
  if (today < addCalendarDays(end, 5)) {
    return 'GRACE';
  }
  return 'EXPIRED';
}

export function canCheckIn(status: MembershipDisplayStatus): boolean {
  return status === 'ACTIVE' || status === 'EXPIRING' || status === 'GRACE';
}
