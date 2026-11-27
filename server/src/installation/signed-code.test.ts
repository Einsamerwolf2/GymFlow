import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import test from 'node:test';
import {
  createSignedActivationCode,
  verifySignedActivationCode,
} from './signed-code.js';

const installationId = '5083fd28-0e53-4bc7-9c82-5906218110e5';

function keys() {
  return generateKeyPairSync('ed25519');
}

test('a signed code verifies and is bound to installation and gym', () => {
  const { privateKey, publicKey } = keys();
  const { code } = createSignedActivationCode(privateKey, {
    installationId,
    gymSlug: 'centro-fitness',
    lifetimeSeconds: 900,
  });
  const payload = verifySignedActivationCode(code, [publicKey]);
  assert.equal(payload?.iid, installationId);
  assert.equal(payload?.gym, 'centro-fitness');
});

test('codes signed by another key or tampered with are rejected', () => {
  const signer = keys();
  const other = keys();
  const { code } = createSignedActivationCode(signer.privateKey, {
    installationId,
    gymSlug: 'a',
    lifetimeSeconds: 900,
  });
  assert.equal(verifySignedActivationCode(code, [other.publicKey]), null);
  const [prefix, body = '', signature] = code.split('.');
  const forged = Buffer.from(
    JSON.stringify({ ...JSON.parse(Buffer.from(body, 'base64url').toString()), gym: 'b' }),
  ).toString('base64url');
  assert.equal(
    verifySignedActivationCode(`${prefix}.${forged}.${signature}`, [signer.publicKey]),
    null,
  );
});

test('expired codes and missing public keys are rejected', () => {
  const { privateKey, publicKey } = keys();
  const { code } = createSignedActivationCode(privateKey, {
    installationId,
    gymSlug: 'a',
    lifetimeSeconds: 60,
    now: new Date(Date.now() - 3600_000),
  });
  assert.equal(verifySignedActivationCode(code, [publicKey]), null);
  const fresh = createSignedActivationCode(privateKey, {
    installationId,
    gymSlug: 'a',
    lifetimeSeconds: 900,
  });
  assert.equal(verifySignedActivationCode(fresh.code, []), null);
});
