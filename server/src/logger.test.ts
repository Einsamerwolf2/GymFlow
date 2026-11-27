import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { logError } from './logger.js';

test('writes structured diagnostics without credential values', () => {
  const directory = mkdtempSync(join(tmpdir(), 'gymflow-logs-'));
  const previousLogDirectory = process.env.GYMFLOW_LOG_DIR;
  process.env.GYMFLOW_LOG_DIR = directory;

  try {
    logError(
      'test.startup_failed',
      new Error('Authentication failed for password=secret-value'),
      { component: 'database' },
    );

    const log = readFileSync(join(directory, 'gymflow-api.log'), 'utf8');
    assert.match(log, /"level":"ERROR"/);
    assert.match(log, /"event":"test\.startup_failed"/);
    assert.match(log, /"component":"database"/);
    assert.match(
      log,
      /"errorMessage":"Authentication failed for password=\[REDACTED\]"/,
    );
    assert.doesNotMatch(log, /secret-value/);
  } finally {
    if (previousLogDirectory === undefined) {
      delete process.env.GYMFLOW_LOG_DIR;
    } else {
      process.env.GYMFLOW_LOG_DIR = previousLogDirectory;
    }
    rmSync(directory, { recursive: true, force: true });
  }
});
