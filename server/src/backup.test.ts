import assert from 'node:assert/strict';
import test from 'node:test';
import { selectBackupsToKeep } from './backup.js';

const day = 24 * 60 * 60 * 1000;

test('backups keep the newest per day for 14 days and one per week for 8 weeks', () => {
  const start = Date.UTC(2026, 0, 1);
  // Two backups per day over 100 days.
  const files = Array.from({ length: 200 }, (_, index) => ({
    name: `b${index}`,
    time: start + Math.floor(index / 2) * day + (index % 2) * 3_600_000,
  }));
  const keep = selectBackupsToKeep(files, 14, 8);
  assert.ok(keep.has('b199'));
  assert.ok(!keep.has('b198'));
  // 14 days plus up to 8 weekly ones (some may coincide with the daily set).
  assert.ok(keep.size >= 14 && keep.size <= 22);
  assert.ok(!keep.has('b0'));
});
