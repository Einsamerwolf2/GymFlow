import assert from 'node:assert/strict';
import test from 'node:test';
import {
  hashCredential,
  isValidPassword,
  isValidPin,
  verifyCredential,
} from './credentials.js';

test('credential hashes verify the original value and reject other values', async () => {
  const hash = await hashCredential('0427', 'test-pepper-with-enough-entropy');

  assert.equal(await verifyCredential('0427', hash, 'test-pepper-with-enough-entropy'), true);
  assert.equal(await verifyCredential('0428', hash, 'test-pepper-with-enough-entropy'), false);
  assert.equal(await verifyCredential('0427', hash, 'a-different-pepper'), false);
  assert.equal(await verifyCredential('0427', 'invalid-hash', 'test-pepper'), false);
});

test('PIN and password policies validate their boundaries', () => {
  assert.equal(isValidPin('0000'), true);
  assert.equal(isValidPin('123'), false);
  assert.equal(isValidPin('12345'), false);
  assert.equal(isValidPin('12a4'), false);

  assert.equal(isValidPassword('twelvechars'), false);
  assert.equal(isValidPassword('twelvechars!'), true);
  assert.equal(isValidPassword('x'.repeat(257)), false);
});
