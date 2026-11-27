import { readFileSync } from 'node:fs';
import {
  createSignedActivationCode,
  loadPrivateKey,
} from '../dist/installation/signed-code.js';

export function loadSigner() {
  const keyPath = process.env.PLUTOKEYS_PRIVATE_KEY;
  if (!keyPath) {
    throw new Error('Set PLUTOKEYS_PRIVATE_KEY to the encrypted private key file.');
  }
  const privateKey = loadPrivateKey(
    readFileSync(keyPath, 'utf8'),
    process.env.PLUTOKEYS_KEY_PASSPHRASE,
  );
  return (input) => createSignedActivationCode(privateKey, input).code;
}
