import {
  createHmac,
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
} from 'node:crypto';

const SCRYPT_COST = 16_384;
const SCRYPT_BLOCK_SIZE = 8;
const SCRYPT_PARALLELIZATION = 1;
const KEY_LENGTH = 64;

function deriveKey(value: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(
      value,
      salt,
      KEY_LENGTH,
      {
        N: SCRYPT_COST,
        r: SCRYPT_BLOCK_SIZE,
        p: SCRYPT_PARALLELIZATION,
        maxmem: 64 * 1024 * 1024,
      },
      (error, derivedKey) => {
        if (error) {
          reject(error);
          return;
        }
        resolve(derivedKey);
      },
    );
  });
}

export async function hashCredential(
  value: string,
  pepper: string,
): Promise<string> {
  const salt = randomBytes(16);
  const derivedKey = await deriveKey(`${value}${pepper}`, salt);
  return [
    'scrypt',
    SCRYPT_COST,
    SCRYPT_BLOCK_SIZE,
    SCRYPT_PARALLELIZATION,
    salt.toString('hex'),
    derivedKey.toString('hex'),
  ].join('$');
}

export async function verifyCredential(
  value: string,
  encodedHash: string,
  pepper: string,
): Promise<boolean> {
  const [algorithm, cost, blockSize, parallelization, saltHex, keyHex] =
    encodedHash.split('$');

  if (
    algorithm !== 'scrypt' ||
    Number(cost) !== SCRYPT_COST ||
    Number(blockSize) !== SCRYPT_BLOCK_SIZE ||
    Number(parallelization) !== SCRYPT_PARALLELIZATION ||
    !saltHex ||
    !keyHex ||
    !/^[0-9a-f]{32}$/i.test(saltHex) ||
    !/^[0-9a-f]{128}$/i.test(keyHex)
  ) {
    return false;
  }

  const expected = Buffer.from(keyHex, 'hex');
  const actual = await deriveKey(`${value}${pepper}`, Buffer.from(saltHex, 'hex'));
  return timingSafeEqual(actual, expected);
}

export function isValidPin(pin: string): boolean {
  return /^\d{4}$/.test(pin);
}

export function fingerprintPin(pin: string, pepper: string): string {
  return createHmac('sha256', pepper)
    .update(`gymflow:pin-lookup:v1:${pin}`)
    .digest('hex');
}

export function isValidPassword(password: string): boolean {
  return password.length >= 12 && password.length <= 256;
}

export const dummyCredentialHash = hashCredential(
  'invalid-credential',
  'dummy-pepper-for-timing-equalization',
);
