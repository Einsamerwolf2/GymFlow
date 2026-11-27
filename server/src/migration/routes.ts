import {
  Gender,
  Prisma,
} from '@prisma/client';
import { Router } from 'express';
import { authenticate, requirePermission } from '../auth/middleware.js';
import { prisma } from '../db.js';
import {
  accountFromResponse,
  isRecord,
  parseId,
  reportApiError,
  writeAudit,
} from '../reception/common.js';
import { ApiError } from '../reception/idempotency.js';
import {
  normalizeMembershipImportRow,
  validateMembershipImportGroup,
  type MembershipImportRow,
} from './membership-import.js';

export const migrationsRouter = Router();

function text(value: unknown, maxLength: number, required = false): string | null {
  if (value === undefined || value === null) {
    if (required) throw new ApiError(400, 'Required value is missing.');
    return null;
  }
  if (typeof value !== 'string') {
    throw new ApiError(400, 'A text value is invalid.');
  }
  const normalized = value.trim();
  if (required && normalized.length < 2) {
    throw new ApiError(400, 'A required text value is invalid.');
  }
  if (normalized.length > maxLength) {
    throw new ApiError(400, `Text exceeds ${maxLength} characters.`);
  }
  return normalized || null;
}

function parseGender(value: unknown): Gender {
  if (value !== 'MALE' && value !== 'FEMALE') {
    throw new ApiError(400, 'Gender must be MALE or FEMALE.');
  }
  return value;
}

function normalizeMember(raw: unknown) {
  if (!isRecord(raw)) throw new ApiError(400, 'The row is not an object.');
  const name = text(raw.name, 120, true);
  const gender = parseGender(raw.gender);
  const legacyCode = text(raw.legacyCode ?? raw.memberCode, 32, true);
  if (!legacyCode || !name) throw new ApiError(400, 'Invalid member row.');

  let email: string | null = null;
  if (raw.email !== undefined && raw.email !== null && String(raw.email).trim()) {
    email = String(raw.email).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
      throw new ApiError(400, 'Email is invalid.');
    }
  }
  const phone = text(raw.phone, 32);
  const address = text(raw.address, 500);
  const emergencyContact = text(raw.emergencyContact, 120);
  const emergencyPhone = text(raw.emergencyPhone, 32);

  let birthDate: string | null = null;
  if (raw.birthDate) {
    const parsed = new Date(String(raw.birthDate));
    if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== String(raw.birthDate).slice(0, 10)) {
      throw new ApiError(400, 'Birth date must use YYYY-MM-DD.');
    }
    birthDate = parsed.toISOString().slice(0, 10);
  }

  return {
    name,
    gender,
    legacyCode: legacyCode.toUpperCase(),
    email,
    phone,
    address,
    emergencyContact,
    emergencyPhone,
    birthDate,
  };
}

migrationsRouter.post(
  '/batches',
  authenticate,
  requirePermission('migration:manage'),
  async (req, res) => {
    const actor = accountFromResponse(res);
    if (!actor || !isRecord(req.body)) {
      res.status(actor ? 400 : 401).json({ error: actor ? 'A JSON batch body is required.' : 'Authentication required.' });
      return;
    }
    const sourceName = typeof req.body.sourceName === 'string' ? req.body.sourceName.trim() : '';
    const rows = req.body.rows;
    const entityType = req.body.entityType ?? 'MEMBERS';
    if (sourceName.length < 1 || sourceName.length > 255) {
      res.status(400).json({ error: 'Source name is invalid.' });
      return;
    }
    if (!Array.isArray(rows) || rows.length < 1 || rows.length > 5000) {
      res.status(400).json({ error: 'Rows must contain between 1 and 5000 records.' });
      return;
    }
    if (entityType !== 'MEMBERS' && entityType !== 'MEMBERSHIPS') {
      res.status(400).json({ error: 'Unsupported migration entity type.' });
      return;
    }
    try {
      const batch = await prisma.$transaction(async (transaction) => {
        const created = await transaction.migrationBatch.create({
          data: {
            gymId: actor.gymId,
            createdByAccountId: actor.accountId,
            entityType,
            sourceName,
            totalRows: rows.length,
          },
        });
        await transaction.migrationRow.createMany({
          data: rows.map((raw, index) => ({
            batchId: created.id,
            rowNumber: index + 1,
            sourceCode: isRecord(raw)
              ? text(raw.legacyCode ?? raw.memberCode, 32) ?? null
              : null,
            rawData: raw as Prisma.InputJsonValue,
          })),
        });
        await writeAudit(
          transaction,
          actor,
          'MIGRATION_BATCH_CREATED',
          'MigrationBatch',
          created.id,
          { entityType, sourceName, totalRows: rows.length },
        );
        return created;
      });
      res.status(201).json({ batch: { id: batch.id, status: batch.status, totalRows: batch.totalRows } });
    } catch (error) {
      if (reportApiError(error, res)) return;
      throw error;
    }
  },
);

migrationsRouter.get(
  '/batches',
  authenticate,
  requirePermission('migration:manage'),
  async (_req, res) => {
    const actor = accountFromResponse(res);
    if (!actor) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const batches = await prisma.migrationBatch.findMany({
      where: { gymId: actor.gymId },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: { rows: { orderBy: { rowNumber: 'asc' }, take: 5000 } },
    });
    res.json({ batches });
  },
);

migrationsRouter.post(
  '/batches/:id/validate',
  authenticate,
  requirePermission('migration:manage'),
  async (req, res) => {
    const actor = accountFromResponse(res);
    const id = parseId(req.params.id);
    if (!actor || !id) {
      res.status(actor ? 400 : 401).json({ error: actor ? 'Invalid batch.' : 'Authentication required.' });
      return;
    }
    try {
      const result = await prisma.$transaction(async (transaction) => {
        const batch = await transaction.migrationBatch.findFirst({
          where: { id, gymId: actor.gymId },
          include: { rows: { orderBy: { rowNumber: 'asc' } } },
        });
        if (!batch) throw new ApiError(404, 'Migration batch was not found.');
        if (batch.status === 'EXECUTED' || batch.status === 'ROLLED_BACK') {
          throw new ApiError(409, 'Executed or rolled-back batches cannot be revalidated.');
        }

        if (batch.entityType === 'MEMBERSHIPS') {
          const groups = new Map<string, typeof batch.rows>();
          for (const row of batch.rows) {
            const raw = isRecord(row.rawData) ? row.rawData : {};
            const reference =
              typeof raw.legacyMembershipCode === 'string'
                ? raw.legacyMembershipCode.trim().toUpperCase()
                : '';
            const key = reference || `INVALID-${row.id}`;
            const group = groups.get(key) ?? [];
            group.push(row);
            groups.set(key, group);
          }

          let validRows = 0;
          let errorRows = 0;
          let duplicateRows = 0;
          for (const rows of groups.values()) {
            try {
              const normalizedRows = rows.map((row) =>
                normalizeMembershipImportRow(row.rawData),
              );
              const { membership } =
                validateMembershipImportGroup(normalizedRows);
              const member = await transaction.member.findFirst({
                where: {
                  memberCode: {
                    equals: membership.legacyMemberCode,
                    mode: 'insensitive',
                  },
                  goer: { is: { gymId: actor.gymId } },
                },
                select: { id: true },
              });
              if (!member) {
                throw new ApiError(
                  400,
                  `Member ${membership.legacyMemberCode} was not found in this gym.`,
                );
              }
              const existing = await transaction.membership.findFirst({
                where: { memberId: member.id, legacyCode: membership.legacyMembershipCode },
                select: { id: true },
              });
              if (existing) {
                duplicateRows += rows.length;
                await transaction.migrationRow.updateMany({
                  where: { id: { in: rows.map((row) => row.id) } },
                  data: {
                    status: 'DUPLICATE',
                    errors: [{
                      code: 'DUPLICATE_MEMBERSHIP',
                      message: 'A membership with this legacy reference already exists.',
                    }],
                  },
                });
                continue;
              }
              validRows += rows.length;
              for (let index = 0; index < rows.length; index += 1) {
                const sourceRow = rows[index];
                const normalizedRow = normalizedRows[index];
                if (!sourceRow || !normalizedRow) {
                  throw new Error('Membership import group lost row alignment.');
                }
                await transaction.migrationRow.update({
                  where: { id: sourceRow.id },
                  data: {
                    sourceCode: normalizedRow.legacyMembershipCode,
                    normalized:
                      normalizedRow as unknown as Prisma.InputJsonObject,
                    status: 'VALID',
                    errors: [],
                  },
                });
              }
            } catch (error) {
              errorRows += rows.length;
              await transaction.migrationRow.updateMany({
                where: { id: { in: rows.map((row) => row.id) } },
                data: {
                  status: 'ERROR',
                  errors: [{
                    code: 'VALIDATION_ERROR',
                    message:
                      error instanceof ApiError
                        ? error.message
                        : 'Membership validation failed.',
                  }],
                },
              });
            }
          }
          const status =
            errorRows === 0 && duplicateRows === 0 ? 'READY' : 'VALIDATED';
          const updated = await transaction.migrationBatch.update({
            where: { id: batch.id },
            data: { status, validRows, errorRows, duplicateRows },
            include: { rows: { orderBy: { rowNumber: 'asc' } } },
          });
          await writeAudit(
            transaction,
            actor,
            'MIGRATION_BATCH_VALIDATED',
            'MigrationBatch',
            batch.id,
            { entityType: 'MEMBERSHIPS', validRows, errorRows, duplicateRows },
          );
          return updated;
        }

        let validRows = 0;
        let errorRows = 0;
        let duplicateRows = 0;
        for (const row of batch.rows) {
          try {
            const normalized = normalizeMember(row.rawData);
            const existingCode = await transaction.member.findFirst({
              where: { memberCode: normalized.legacyCode, goer: { gymId: actor.gymId } },
              select: { id: true },
            });
            const existingEmail = normalized.email
              ? await transaction.goer.findFirst({
                  where: { gymId: actor.gymId, email: normalized.email },
                  select: { id: true },
                })
              : null;
            if (existingCode || existingEmail) {
              duplicateRows += 1;
              await transaction.migrationRow.update({
                where: { id: row.id },
                data: {
                  sourceCode: normalized.legacyCode,
                  normalized: normalized as unknown as Prisma.InputJsonObject,
                  status: 'DUPLICATE',
                  errors: [{ code: 'DUPLICATE_MEMBER', message: 'Existing member code or email found.' }],
                },
              });
            } else {
              validRows += 1;
              await transaction.migrationRow.update({
                where: { id: row.id },
                data: {
                  sourceCode: normalized.legacyCode,
                  normalized: normalized as unknown as Prisma.InputJsonObject,
                  status: 'VALID',
                  errors: [],
                },
              });
            }
          } catch (error) {
            errorRows += 1;
            await transaction.migrationRow.update({
              where: { id: row.id },
              data: {
                normalized: {},
                status: 'ERROR',
                errors: [{ code: 'VALIDATION_ERROR', message: error instanceof ApiError ? error.message : 'Validation failed.' }],
              },
            });
          }
        }
        const status = errorRows === 0 && duplicateRows === 0 ? 'READY' : 'VALIDATED';
        const updated = await transaction.migrationBatch.update({
          where: { id: batch.id },
          data: { status, validRows, errorRows, duplicateRows },
          include: { rows: { orderBy: { rowNumber: 'asc' } } },
        });
        await writeAudit(
          transaction,
          actor,
          'MIGRATION_BATCH_VALIDATED',
          'MigrationBatch',
          batch.id,
          { validRows, errorRows, duplicateRows },
        );
        return updated;
      });
      res.json({ batch: result });
    } catch (error) {
      if (reportApiError(error, res)) return;
      throw error;
    }
  },
);

migrationsRouter.post(
  '/batches/:id/execute',
  authenticate,
  requirePermission('migration:manage'),
  async (req, res) => {
    const actor = accountFromResponse(res);
    const id = parseId(req.params.id);
    if (!actor || !id) {
      res.status(actor ? 400 : 401).json({ error: actor ? 'Invalid batch.' : 'Authentication required.' });
      return;
    }
    try {
      const result = await prisma.$transaction(async (transaction) => {
        const batch = await transaction.migrationBatch.findFirst({
          where: { id, gymId: actor.gymId },
          include: { rows: { where: { status: 'VALID' }, orderBy: { rowNumber: 'asc' } } },
        });
        if (!batch) throw new ApiError(404, 'Migration batch was not found.');
        if (batch.status !== 'READY') {
          throw new ApiError(409, 'Only fully validated batches with no errors or duplicates can be executed.');
        }
        if (batch.entityType === 'MEMBERSHIPS') {
          if (batch.rows.length !== batch.totalRows) {
            throw new ApiError(409, 'The validated membership rows no longer match the batch total.');
          }
          const groups = new Map<string, typeof batch.rows>();
          for (const row of batch.rows) {
            const normalized =
              row.normalized as unknown as MembershipImportRow;
            const group =
              groups.get(normalized.legacyMembershipCode) ?? [];
            group.push(row);
            groups.set(normalized.legacyMembershipCode, group);
          }
          const created: {
            membershipId: number;
            memberId: number;
            paymentIds: number[];
          }[] = [];
          for (const rows of groups.values()) {
            const normalizedRows = rows.map(
              (row) => row.normalized as unknown as MembershipImportRow,
            );
            const { membership: source } =
              validateMembershipImportGroup(normalizedRows);
            const member = await transaction.member.findFirst({
              where: {
                memberCode: {
                  equals: source.legacyMemberCode,
                  mode: 'insensitive',
                },
                goer: { is: { gymId: actor.gymId } },
              },
              select: { id: true },
            });
            if (!member) {
              throw new ApiError(409, 'A referenced member is no longer available.');
            }
            const membership = await transaction.membership.create({
              data: {
                memberId: member.id,
                legacyCode: source.legacyMembershipCode,
                planName: source.planName,
                months: source.months,
                price: new Prisma.Decimal(source.price),
                startDate: new Date(`${source.startDate}T00:00:00.000Z`),
                endDate: new Date(`${source.endDate}T00:00:00.000Z`),
                status: source.status,
              },
            });
            const paymentIds: number[] = [];
            for (const payment of normalizedRows) {
              if (
                !payment.paymentAmount ||
                !payment.paymentDate ||
                !payment.paymentMethod
              ) {
                continue;
              }
              const record = await transaction.payment.create({
                data: {
                  memberId: member.id,
                  membershipId: membership.id,
                  amount: new Prisma.Decimal(payment.paymentAmount),
                  method: payment.paymentMethod,
                  status: 'PAID',
                  paidAt: new Date(`${payment.paymentDate}T00:00:00.000Z`),
                  receiptNumber: payment.receiptNumber,
                  reference: payment.reference,
                  notes: payment.notes,
                  isHistoricalImport: true,
                },
                select: { id: true },
              });
              paymentIds.push(record.id);
            }
            await transaction.migrationRow.updateMany({
              where: { id: { in: rows.map((row) => row.id) } },
              data: { status: 'EXECUTED', entityId: membership.id },
            });
            created.push({
              membershipId: membership.id,
              memberId: member.id,
              paymentIds,
            });
            await writeAudit(
              transaction,
              actor,
              'HISTORICAL_MEMBERSHIP_IMPORTED',
              'Membership',
              membership.id,
              {
                memberId: member.id,
                legacyCode: source.legacyMembershipCode,
                paymentIds,
                totalPaid: validateMembershipImportGroup(normalizedRows)
                  .totalPaid.toFixed(2),
              },
            );
          }
          const updated = await transaction.migrationBatch.update({
            where: { id: batch.id },
            data: {
              status: 'EXECUTED',
              executedRows: batch.rows.length,
              executedAt: new Date(),
              createdEntityIds:
                created as unknown as Prisma.InputJsonValue,
            },
          });
          await writeAudit(
            transaction,
            actor,
            'MIGRATION_BATCH_EXECUTED',
            'MigrationBatch',
            batch.id,
            {
              entityType: 'MEMBERSHIPS',
              executedRows: batch.rows.length,
              memberships: created.length,
            },
          );
          return updated;
        }
        const created: { memberId: number; goerId: number; memberCode: string }[] = [];
        for (const row of batch.rows) {
          const normalized = row.normalized as unknown as ReturnType<typeof normalizeMember>;
          const goer = await transaction.goer.create({
            data: {
              gymId: actor.gymId,
              name: normalized.name,
              gender: normalized.gender,
              email: normalized.email,
              phone: normalized.phone,
              birthDate: normalized.birthDate
                ? new Date(normalized.birthDate)
                : null,
              address: normalized.address,
              emergencyContact: normalized.emergencyContact,
              emergencyPhone: normalized.emergencyPhone,
            },
          });
          const member = await transaction.member.create({
            data: {
              goerId: goer.id,
              createdByAccountId: actor.accountId,
              memberCode: normalized.legacyCode,
            },
          });
          await transaction.migrationRow.update({
            where: { id: row.id },
            data: { status: 'EXECUTED', entityId: member.id },
          });
          created.push({ memberId: member.id, goerId: goer.id, memberCode: member.memberCode });
        }
        const updated = await transaction.migrationBatch.update({
          where: { id: batch.id },
          data: {
            status: 'EXECUTED',
            executedRows: created.length,
            executedAt: new Date(),
            createdEntityIds: created as unknown as Prisma.InputJsonObject,
          },
        });
        await writeAudit(
          transaction,
          actor,
          'MIGRATION_BATCH_EXECUTED',
          'MigrationBatch',
          batch.id,
          { executedRows: created.length, entityIds: created.map((item) => item.memberId) },
        );
        return updated;
      });
      res.json({ batch: result });
    } catch (error) {
      if (reportApiError(error, res)) return;
      throw error;
    }
  },
);

migrationsRouter.post(
  '/batches/:id/rollback',
  authenticate,
  requirePermission('migration:manage'),
  async (req, res) => {
    const actor = accountFromResponse(res);
    const id = parseId(req.params.id);
    if (!actor || !id) {
      res.status(actor ? 400 : 401).json({ error: actor ? 'Invalid batch.' : 'Authentication required.' });
      return;
    }
    try {
      const result = await prisma.$transaction(async (transaction) => {
        const batch = await transaction.migrationBatch.findFirst({
          where: { id, gymId: actor.gymId },
        });
        if (!batch) throw new ApiError(404, 'Migration batch was not found.');
        if (batch.status !== 'EXECUTED') throw new ApiError(409, 'Only executed batches can be rolled back.');
        if (batch.entityType === 'MEMBERSHIPS') {
          if (!batch.executedAt) {
            throw new ApiError(409, 'The execution timestamp is missing.');
          }
          const entities = batch.createdEntityIds as unknown as {
            membershipId: number;
            memberId: number;
            paymentIds: number[];
          }[];
          const importedMembershipIds = new Set(
            entities.map((entity) => entity.membershipId),
          );
          const importedPaymentIds = new Set(
            entities.flatMap((entity) => entity.paymentIds),
          );
          for (const entity of entities) {
            const membership = await transaction.membership.findFirst({
              where: {
                id: entity.membershipId,
                memberId: entity.memberId,
                member: { goer: { gymId: actor.gymId } },
              },
              include: {
                payments: { select: { id: true, updatedAt: true } },
                member: {
                  select: {
                    memberCode: true,
                    memberships: { select: { id: true } },
                    payments: {
                      where: { createdAt: { gte: batch.executedAt } },
                      select: { id: true },
                    },
                    productSales: {
                      where: { createdAt: { gte: batch.executedAt } },
                      select: { id: true },
                    },
                    goer: {
                      select: {
                        attendances: {
                          where: { checkIn: { gte: batch.executedAt } },
                          select: { id: true },
                        },
                      },
                    },
                  },
                },
              },
            });
            if (!membership) {
              throw new ApiError(409, 'An imported membership is no longer available.');
            }
            const currentPaymentIds = membership.payments
              .map((payment) => payment.id)
              .sort((left, right) => left - right);
            const expectedPaymentIds = [...entity.paymentIds].sort(
              (left, right) => left - right,
            );
            if (
              JSON.stringify(currentPaymentIds) !==
                JSON.stringify(expectedPaymentIds) ||
              membership.updatedAt > batch.executedAt ||
              membership.payments.some(
                (payment) => payment.updatedAt > batch.executedAt!,
              )
            ) {
              throw new ApiError(
                409,
                `Membership ${membership.legacyCode ?? membership.id} has changed since import.`,
              );
            }
            if (
              membership.member.memberships.some(
                (item) => !importedMembershipIds.has(item.id),
              ) ||
              membership.member.payments.some(
                (payment) => !importedPaymentIds.has(payment.id),
              ) ||
              membership.member.productSales.length > 0 ||
              membership.member.goer.attendances.length > 0
            ) {
              throw new ApiError(
                409,
                `Member ${membership.member.memberCode} has new activity and this migration cannot be rolled back.`,
              );
            }
          }
          for (const entity of entities) {
            if (entity.paymentIds.length) {
              await transaction.payment.deleteMany({
                where: {
                  id: { in: entity.paymentIds },
                  membershipId: entity.membershipId,
                  memberId: entity.memberId,
                  isHistoricalImport: true,
                },
              });
            }
            await transaction.membership.delete({
              where: { id: entity.membershipId },
            });
          }
          await transaction.migrationRow.updateMany({
            where: { batchId: batch.id, status: 'EXECUTED' },
            data: { status: 'VALID', entityId: null },
          });
          const updated = await transaction.migrationBatch.update({
            where: { id: batch.id },
            data: {
              status: 'ROLLED_BACK',
              rolledBackAt: new Date(),
              executedRows: 0,
              createdEntityIds: [],
            },
          });
          await writeAudit(
            transaction,
            actor,
            'MIGRATION_BATCH_ROLLED_BACK',
            'MigrationBatch',
            batch.id,
            { entityType: 'MEMBERSHIPS', rolledBackMemberships: entities.length },
          );
          return updated;
        }
        const entities = batch.createdEntityIds as unknown as { memberId: number; goerId: number }[];
        for (const entity of entities) {
          const member = await transaction.member.findFirst({
            where: { id: entity.memberId, goer: { gymId: actor.gymId } },
            include: {
              memberships: true,
              payments: true,
              productSales: true,
            },
          });
          if (!member) continue;
          if (member.memberships.length || member.payments.length || member.productSales.length) {
            throw new ApiError(409, `Member ${member.memberCode} has new operational records and cannot be rolled back.`);
          }
          await transaction.member.delete({ where: { id: member.id } });
          await transaction.goer.delete({ where: { id: entity.goerId } });
        }
        await transaction.migrationRow.updateMany({
          where: { batchId: batch.id, status: 'EXECUTED' },
          data: { status: 'VALID', entityId: null },
        });
        const updated = await transaction.migrationBatch.update({
          where: { id: batch.id },
          data: { status: 'ROLLED_BACK', rolledBackAt: new Date(), executedRows: 0, createdEntityIds: [] },
        });
        await writeAudit(
          transaction,
          actor,
          'MIGRATION_BATCH_ROLLED_BACK',
          'MigrationBatch',
          batch.id,
          { rolledBackRows: entities.length },
        );
        return updated;
      });
      res.json({ batch: result });
    } catch (error) {
      if (reportApiError(error, res)) return;
      throw error;
    }
  },
);
