import { Role, SupportRequestStatus } from '@prisma/client';
import { config } from '../config.js';
import { prisma, runWithRlsScope } from '../db.js';
import { logError, logInfo } from '../logger.js';

const dayMs = 24 * 60 * 60 * 1000;

export function retentionCutoff(months: number, now = new Date()): Date {
  const cutoff = new Date(now);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - months);
  return cutoff;
}

export async function purgeExpiredData(now = new Date()) {
  return runWithRlsScope({ role: Role.SUPER_ADMIN }, async () => {
    const { supportTicketMonths, auditLogMonths, importRowDays } =
      config.retention;

    // Tickets from an edge install that were never synced to the hub are kept
    // active, otherwise they would be archived before reaching the central.
    const tickets = await prisma.supportRequest.updateMany({
      where: {
        archivedAt: null,
        status: {
          in: [SupportRequestStatus.RESOLVED, SupportRequestStatus.CLOSED],
        },
        updatedAt: { lt: retentionCutoff(supportTicketMonths, now) },
        ...(config.supportHub ? { hubSyncedAt: { not: null } } : {}),
      },
      data: { archivedAt: now },
    });
    const audit = await prisma.auditLog.deleteMany({
      where: { createdAt: { lt: retentionCutoff(auditLogMonths, now) } },
    });
    // Raw import rows hold full personal data; rollback only needs the batch.
    const importRows = await prisma.migrationRow.deleteMany({
      where: {
        batch: {
          status: { in: ['EXECUTED', 'FAILED', 'ROLLED_BACK'] },
          updatedAt: {
            lt: new Date(now.getTime() - importRowDays * 24 * 60 * 60 * 1000),
          },
        },
      },
    });
    return {
      tickets: tickets.count,
      auditLogs: audit.count,
      importRows: importRows.count,
    };
  });
}

export function startRetentionJob(): void {
  const run = () =>
    purgeExpiredData()
      .then((result) => logInfo('retention.purge', result))
      .catch((error) => logError('retention.purge_failed', { error }));
  const timer = setInterval(run, dayMs);
  timer.unref();
  setTimeout(run, 60_000).unref();
}
