import { createHash, randomInt, timingSafeEqual } from 'node:crypto';

const activationAlphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const activationCodePattern =
  /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/;
const installationIdPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const activationCodeLifetimeMs = 15 * 60 * 1000;

export function generateActivationCode(): string {
  const characters = Array.from({ length: 12 }, () =>
    activationAlphabet[randomInt(activationAlphabet.length)],
  );
  return [characters.slice(0, 4), characters.slice(4, 8), characters.slice(8)]
    .map((group) => group.join(''))
    .join('-');
}

export function normalizeActivationCode(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const code = value.trim().toUpperCase();
  return activationCodePattern.test(code) ? code : null;
}

export function isValidInstallationId(value: unknown): value is string {
  return typeof value === 'string' && installationIdPattern.test(value);
}

export function hashActivationCode(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

export function hashInstallationToken(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

export function isMatchingInstallationToken(
  token: unknown,
  storedHash: string,
): token is string {
  if (
    typeof token !== 'string' ||
    !/^[0-9a-f]{64}$/i.test(token) ||
    !/^[0-9a-f]{64}$/i.test(storedHash)
  ) {
    return false;
  }
  return timingSafeEqual(
    Buffer.from(hashInstallationToken(token), 'hex'),
    Buffer.from(storedHash, 'hex'),
  );
}
