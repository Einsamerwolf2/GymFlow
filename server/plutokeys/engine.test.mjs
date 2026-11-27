import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { approveRequest, pollRequest, requestActivation } from './engine.mjs';
import { Store } from './store.mjs';

const installation = '5083fd28-0e53-4bc7-9c82-5906218110e5';
const other = '6083fd28-0e53-4bc7-9c82-5906218110e5';
const signer = ({ installationId }) => `GF1.test.${installationId}`;

function setup(mode, max = 1) {
  const store = new Store(join(mkdtempSync(join(tmpdir(), 'pk-')), 'data.json'));
  const { key } = store.addLicense({ gymSlug: 'centro', mode, maxInstallations: max });
  return { store, key };
}

test('auto license issues a code and enforces the installation limit', () => {
  const { store, key } = setup('auto');
  const first = requestActivation({ store, signer, licenseKey: key, installationId: installation });
  assert.equal(first.status, 'issued');
  const second = requestActivation({ store, signer, licenseKey: key, installationId: other });
  assert.equal(second.status, 'denied');
});

test('unknown or revoked licenses are denied', () => {
  const { store, key } = setup('auto');
  assert.equal(
    requestActivation({ store, signer, licenseKey: 'AAAA', installationId: installation }).status,
    'denied',
  );
  store.data.licenses[0].revoked = true;
  assert.equal(
    requestActivation({ store, signer, licenseKey: key, installationId: installation }).status,
    'denied',
  );
});

test('a single installation cannot farm codes', () => {
  const { store, key } = setup('auto');
  const statuses = Array.from({ length: 4 }, () =>
    requestActivation({ store, signer, licenseKey: key, installationId: installation }).status,
  );
  assert.deepEqual(statuses, ['issued', 'issued', 'issued', 'denied']);
});

test('manual license waits for approval and delivers the code once', () => {
  const { store, key } = setup('manual');
  const pending = requestActivation({ store, signer, licenseKey: key, installationId: installation });
  assert.equal(pending.status, 'pending');
  assert.equal(pollRequest({ store, requestId: pending.requestId, licenseKey: key }).status, 'pending');
  assert.equal(approveRequest({ store, signer, requestId: pending.requestId }).status, 'issued');
  assert.equal(pollRequest({ store, requestId: pending.requestId, licenseKey: key }).status, 'issued');
  assert.equal(pollRequest({ store, requestId: pending.requestId, licenseKey: key }).status, 'denied');
});

test('repeated failures lock the license', () => {
  const { store, key } = setup('auto', 1);
  requestActivation({ store, signer, licenseKey: key, installationId: installation });
  for (let attempt = 0; attempt < 5; attempt += 1) {
    requestActivation({ store, signer, licenseKey: key, installationId: other });
  }
  assert.equal(
    requestActivation({ store, signer, licenseKey: key, installationId: installation }).status,
    'locked',
  );
});
