import assert from 'node:assert/strict';
import test from 'node:test';
import {
  activationCodeLifetimeMs,
  generateActivationCode,
  hashActivationCode,
  hashInstallationToken,
  isMatchingInstallationToken,
  isValidInstallationId,
  normalizeActivationCode,
} from './domain.js';

test('activation codes are generated in three alphanumeric groups', () => {
  const code = generateActivationCode();

  assert.match(code, /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
  assert.equal(normalizeActivationCode(code.toLowerCase()), code);
  assert.equal(activationCodeLifetimeMs, 15 * 60 * 1000);
});

test('activation code and installation identifiers reject malformed input', () => {
  assert.equal(normalizeActivationCode('ABCD-EFGH-IJKL'), null);
  assert.equal(normalizeActivationCode('ABCD-EFGH-123'), null);
  assert.equal(isValidInstallationId('7de492aa-1fa0-42ea-a43c-f4f67ea1c39f'), true);
  assert.equal(isValidInstallationId('not-an-installation'), false);
});

test('installation tokens are stored as hashes and compared safely', () => {
  const token = 'a'.repeat(64);
  const storedHash = hashInstallationToken(token);

  assert.equal(hashActivationCode('ABCD-EFGH-JKLM').length, 64);
  assert.equal(isMatchingInstallationToken(token, storedHash), true);
  assert.equal(isMatchingInstallationToken('b'.repeat(64), storedHash), false);
  assert.equal(isMatchingInstallationToken('bad-token', storedHash), false);
});
