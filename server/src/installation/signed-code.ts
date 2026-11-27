import {
  createPrivateKey,
  createPublicKey,
  randomBytes,
  sign,
  verify,
} from 'node:crypto';
import type { KeyObject } from 'node:crypto';
import { isValidInstallationId } from './domain.js';

export const signedCodePrefix = 'GF1.';
export const maxSignedCodeLifetimeSeconds = 24 * 60 * 60;
const maxSignedCodeLength = 600;
const gymSlugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export interface SignedActivationPayload {
  v: 1;
  iid: string;
  gym: string;
  exp: number;
  jti: string;
}

function encode(value: Buffer): string {
  return value.toString('base64url');
}

export function looksLikeSignedCode(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= maxSignedCodeLength &&
    value.trim().startsWith(signedCodePrefix)
  );
}

export function createSignedActivationCode(
  privateKey: KeyObject,
  input: {
    installationId: string;
    gymSlug: string;
    lifetimeSeconds: number;
    now?: Date;
  },
): { code: string; payload: SignedActivationPayload } {
  if (!isValidInstallationId(input.installationId)) {
    throw new Error('Invalid installation identifier.');
  }
  if (!gymSlugPattern.test(input.gymSlug)) {
    throw new Error('Invalid gym slug.');
  }
  if (
    !Number.isInteger(input.lifetimeSeconds) ||
    input.lifetimeSeconds < 60 ||
    input.lifetimeSeconds > maxSignedCodeLifetimeSeconds
  ) {
    throw new Error('Lifetime must be between 60 seconds and 24 hours.');
  }
  const issued = Math.floor((input.now ?? new Date()).getTime() / 1000);
  const payload: SignedActivationPayload = {
    v: 1,
    iid: input.installationId.toLowerCase(),
    gym: input.gymSlug,
    exp: issued + input.lifetimeSeconds,
    jti: randomBytes(12).toString('hex'),
  };
  const body = encode(Buffer.from(JSON.stringify(payload), 'utf8'));
  const signature = sign(null, Buffer.from(body, 'utf8'), privateKey);
  return { code: `${signedCodePrefix}${body}.${encode(signature)}`, payload };
}

export function loadPublicKeys(spkiBase64List: string | undefined): KeyObject[] {
  if (!spkiBase64List) {
    return [];
  }
  return spkiBase64List
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean)
    .map((value) =>
      createPublicKey({
        key: Buffer.from(value, 'base64'),
        format: 'der',
        type: 'spki',
      }),
    );
}

export function loadPrivateKey(pem: string, passphrase?: string): KeyObject {
  return createPrivateKey({ key: pem, format: 'pem', passphrase });
}

// Returns the verified payload, or null for any invalid, expired or foreign code.
export function verifySignedActivationCode(
  value: string,
  publicKeys: KeyObject[],
  now: Date = new Date(),
): SignedActivationPayload | null {
  const code = value.trim();
  if (!looksLikeSignedCode(code) || publicKeys.length === 0) {
    return null;
  }
  const [body, signature, extra] = code.slice(signedCodePrefix.length).split('.');
  if (!body || !signature || extra !== undefined) {
    return null;
  }
  const valid = publicKeys.some((key) => {
    try {
      return verify(
        null,
        Buffer.from(body, 'utf8'),
        key,
        Buffer.from(signature, 'base64url'),
      );
    } catch {
      return false;
    }
  });
  if (!valid) {
    return null;
  }
  let payload: unknown;
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (
    typeof payload !== 'object' ||
    payload === null ||
    (payload as SignedActivationPayload).v !== 1
  ) {
    return null;
  }
  const candidate = payload as SignedActivationPayload;
  const nowSeconds = Math.floor(now.getTime() / 1000);
  if (
    !isValidInstallationId(candidate.iid) ||
    typeof candidate.gym !== 'string' ||
    !gymSlugPattern.test(candidate.gym) ||
    !Number.isInteger(candidate.exp) ||
    candidate.exp <= nowSeconds ||
    candidate.exp > nowSeconds + maxSignedCodeLifetimeSeconds + 60 ||
    typeof candidate.jti !== 'string' ||
    !/^[0-9a-f]{24}$/.test(candidate.jti)
  ) {
    return null;
  }
  return candidate;
}
