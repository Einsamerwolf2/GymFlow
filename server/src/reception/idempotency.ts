import { createHash } from 'node:crypto';
import { IdempotencyStatus, Prisma } from '@prisma/client';
import type { AuthContext } from '../auth/types.js';
import { prisma } from '../db.js';

const retentionMs = 30 * 24 * 60 * 60 * 1000;

export class ApiError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
    public readonly code?: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface MutationResponse {
  statusCode: number;
  body: Record<string, unknown>;
}

export interface IdempotentResponse extends MutationResponse {
  replayed: boolean;
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(',')}]`;
  }
  if (typeof value === 'object' && value !== null) {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

export function requestHash(operation: string, payload: unknown): string {
  return createHash('sha256')
    .update(`${operation}:${canonicalJson(payload)}`)
    .digest('hex');
}

function isIdempotencyConflict(error: unknown): boolean {
  if (
    !(error instanceof Prisma.PrismaClientKnownRequestError) ||
    error.code !== 'P2002'
  ) {
    return false;
  }
  const target = error.meta?.target;
  if (typeof target === 'string') {
    return target.includes('idempotency_records');
  }
  return (
    Array.isArray(target) &&
    target.includes('gym_id') &&
    target.includes('account_id') &&
    target.includes('key')
  );
}

function responseFromRecord(record: {
  status: IdempotencyStatus;
  statusCode: number | null;
  response: Prisma.JsonValue | null;
}): IdempotentResponse {
  if (
    record.status !== IdempotencyStatus.COMPLETED ||
    record.statusCode === null ||
    typeof record.response !== 'string'
  ) {
    throw new ApiError(409, 'This operation is still being processed.', 'IN_PROGRESS');
  }
  const body: unknown = JSON.parse(record.response);
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new Error('Stored idempotency response is invalid.');
  }
  return {
    statusCode: record.statusCode,
    body: body as Record<string, unknown>,
    replayed: true,
  };
}

export async function runIdempotent(
  actor: AuthContext,
  key: string,
  operation: string,
  payload: unknown,
  mutation: (
    transaction: Prisma.TransactionClient,
  ) => Promise<MutationResponse>,
): Promise<IdempotentResponse> {
  if (!/^[A-Za-z0-9._:-]{8,128}$/.test(key)) {
    throw new ApiError(
      400,
      'A valid Idempotency-Key header is required.',
      'INVALID_IDEMPOTENCY_KEY',
    );
  }

  const hash = requestHash(operation, payload);
  const uniqueKey = {
    gymId_accountId_key: {
      gymId: actor.gymId,
      accountId: actor.accountId,
      key,
    },
  };

  try {
    return await prisma.$transaction(async (transaction) => {
      await transaction.idempotencyRecord.deleteMany({
        where: {
          gymId: actor.gymId,
          accountId: actor.accountId,
          key,
          expiresAt: { lte: new Date() },
        },
      });

      const existing = await transaction.idempotencyRecord.findUnique({
        where: uniqueKey,
      });
      if (existing) {
        if (existing.requestHash !== hash || existing.operation !== operation) {
          throw new ApiError(
            409,
            'This Idempotency-Key was already used for a different request.',
            'IDEMPOTENCY_KEY_REUSED',
          );
        }
        return responseFromRecord(existing);
      }

      const record = await transaction.idempotencyRecord.create({
        data: {
          gymId: actor.gymId,
          accountId: actor.accountId,
          key,
          operation,
          requestHash: hash,
          expiresAt: new Date(Date.now() + retentionMs),
        },
      });
      const result = await mutation(transaction);
      await transaction.idempotencyRecord.update({
        where: { id: record.id },
        data: {
          status: IdempotencyStatus.COMPLETED,
          statusCode: result.statusCode,
          response: JSON.stringify(result.body),
        },
      });
      return { ...result, replayed: false };
    });
  } catch (error) {
    if (!isIdempotencyConflict(error)) {
      throw error;
    }

    const existing = await prisma.idempotencyRecord.findUnique({
      where: uniqueKey,
    });
    if (!existing) {
      throw error;
    }
    if (existing.requestHash !== hash || existing.operation !== operation) {
      throw new ApiError(
        409,
        'This Idempotency-Key was already used for a different request.',
        'IDEMPOTENCY_KEY_REUSED',
      );
    }
    return responseFromRecord(existing);
  }
}

export function sendApiError(error: unknown, res: {
  status: (code: number) => { json: (body: Record<string, unknown>) => unknown };
}): boolean {
  if (!(error instanceof ApiError)) {
    return false;
  }
  res.status(error.statusCode).json({
    error: error.message,
    ...(error.code ? { code: error.code } : {}),
    ...(error.details ?? {}),
  });
  return true;
}
