import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { Prisma, Role } from '@prisma/client';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { config } from '../config.js';
import { prisma, runWithRlsScope, updateRlsScope } from '../db.js';
import { authenticate } from '../auth/middleware.js';
import type { AuthContext } from '../auth/types.js';
import { logError, logInfo, logWarn } from '../logger.js';
import { parseHubTicket, parseInboundEmail, parseSupportSourceName } from './domain.js';

const sha256 = (value: string) =>
  createHash('sha256').update(value).digest('hex');
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const hubRouter = Router();

const ingestLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many sync requests.' },
});

const inboundLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many inbound requests.' },
});

// Brevo inbound-parsing webhook: customer replies to support emails.
hubRouter.post('/inbound/email', inboundLimiter, async (req, res) => {
  const secret = config.supportInboundSecret;
  const token = typeof req.query.token === 'string' ? req.query.token : '';
  const expected = Buffer.from(sha256(secret ?? ''));
  const received = Buffer.from(sha256(token));
  if (!secret || !timingSafeEqual(expected, received)) {
    res.status(401).json({ error: 'Invalid inbound token.' });
    return;
  }
  updateRlsScope({ role: Role.SUPPORT_AGENT });

  const items: unknown[] =
    isRecordLike(req.body) && Array.isArray(req.body.items)
      ? req.body.items.slice(0, 50)
      : [];
  let stored = 0;
  let ignored = 0;
  for (const item of items) {
    const email = parseInboundEmail(item);
    const request = email
      ? await prisma.supportRequest.findUnique({
          where: { ticketNumber: email.ticketNumber },
          select: { id: true, status: true },
        })
      : null;
    if (!email || !request) {
      ignored += 1;
      continue;
    }
    try {
      await prisma.$transaction(async (transaction) => {
        await transaction.supportMessage.create({
          data: {
            requestId: request.id,
            direction: 'INBOUND',
            channel: 'EMAIL',
            body: email.body,
            externalId: email.externalId,
          },
        });
        if (request.status === 'RESOLVED' || request.status === 'CLOSED') {
          await transaction.supportRequest.update({
            where: { id: request.id },
            data: { status: 'OPEN', archivedAt: null },
          });
          await transaction.supportRequestEvent.create({
            data: {
              requestId: request.id,
              type: 'STATUS_CHANGED',
              fromValue: request.status,
              toValue: 'OPEN',
            },
          });
        }
      });
      stored += 1;
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        continue;
      }
      throw error;
    }
  }
  if (ignored > 0) {
    logWarn('support.inbound_ignored', { ignored });
  }
  res.json({ stored, ignored });
});

function isRecordLike(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

hubRouter.post('/hub/tickets', ingestLimiter, async (req, res) => {
  const sourceId = req.get('X-GymFlow-Source-Id') ?? '';
  const key = req.get('X-GymFlow-Source-Key') ?? '';
  const source = uuidPattern.test(sourceId)
    ? await prisma.supportSource.findUnique({ where: { id: sourceId } })
    : null;
  const expected = Buffer.from(source?.keyHash ?? '0'.repeat(64));
  const received = Buffer.from(sha256(key));
  if (
    !source ||
    source.revokedAt ||
    expected.length !== received.length ||
    !timingSafeEqual(expected, received)
  ) {
    res.status(401).json({ error: 'Invalid support source credentials.' });
    return;
  }
  updateRlsScope({ role: Role.SUPPORT_AGENT });

  const input = parseHubTicket(req.body);
  if (!input) {
    res.status(400).json({ error: 'The synchronised ticket is invalid.' });
    return;
  }
  await prisma.supportSource.update({
    where: { id: source.id },
    data: { lastSeenAt: new Date() },
  });

  const existing = await prisma.supportRequest.findUnique({
    where: {
      sourceId_sourceTicketNumber: {
        sourceId: source.id,
        sourceTicketNumber: input.ticketNumber,
      },
    },
    select: { ticketNumber: true },
  });
  if (existing) {
    res.json({ status: 'duplicate', ticketNumber: existing.ticketNumber });
    return;
  }

  const { ticketNumber, createdAt, gymName, ...fields } = input;
  const hash = sha256(JSON.stringify(input));
  const candidates = [
    ticketNumber,
    `${ticketNumber}-${source.id.slice(0, 4).toUpperCase()}`,
  ];
  for (const candidate of candidates) {
    try {
      await prisma.supportRequest.create({
        data: {
          ...fields,
          ticketNumber: candidate,
          submissionKey: `hub:${source.id}:${ticketNumber}`,
          requestHash: hash,
          createdAt,
          sourceId: source.id,
          sourceTicketNumber: ticketNumber,
          sourceGymName: gymName,
          hubSyncedAt: new Date(),
        },
      });
      res.status(201).json({ status: 'created', ticketNumber: candidate });
      return;
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const target = String(error.meta?.target ?? '');
        if (target.includes('ticket_number') && !target.includes('source')) {
          continue;
        }
        res.json({ status: 'duplicate', ticketNumber: candidate });
        return;
      }
      throw error;
    }
  }
  res.status(409).json({ error: 'Ticket number conflict.' });
});

function requireSuperAdmin(res: import('express').Response): boolean {
  const actor = res.locals.auth as AuthContext | undefined;
  if (actor?.role !== Role.SUPER_ADMIN) {
    res.status(403).json({ error: 'Only the Super Admin can manage sources.' });
    return false;
  }
  return true;
}

hubRouter.get('/sources', authenticate, async (_req, res) => {
  if (!requireSuperAdmin(res)) {
    return;
  }
  const sources = await prisma.supportSource.findMany({
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      name: true,
      revokedAt: true,
      lastSeenAt: true,
      createdAt: true,
    },
  });
  res.json({ sources });
});

hubRouter.post('/sources', authenticate, async (req, res) => {
  if (!requireSuperAdmin(res)) {
    return;
  }
  const name = parseSupportSourceName(req.body);
  if (!name) {
    res.status(400).json({ error: 'A source name is required.' });
    return;
  }
  const key = randomBytes(32).toString('hex');
  const source = await prisma.supportSource.create({
    data: { id: randomUUID(), name, keyHash: sha256(key) },
    select: { id: true, name: true },
  });
  // The key is only shown now; only its hash is stored.
  res.status(201).json({ source: { ...source, key } });
});

hubRouter.post('/sources/:id/revoke', authenticate, async (req, res) => {
  if (!requireSuperAdmin(res)) {
    return;
  }
  const id = String(req.params.id);
  if (!uuidPattern.test(id)) {
    res.status(400).json({ error: 'A valid source identifier is required.' });
    return;
  }
  const result = await prisma.supportSource.updateMany({
    where: { id, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  if (result.count === 0) {
    res.status(404).json({ error: 'Active source not found.' });
    return;
  }
  res.json({ revoked: true });
});

let syncing = false;

export async function syncPendingTickets(): Promise<number> {
  const hub = config.supportHub;
  if (!hub || syncing) {
    return 0;
  }
  syncing = true;
  let sent = 0;
  try {
    await runWithRlsScope({ role: Role.SUPER_ADMIN }, async () => {
      const pending = await prisma.supportRequest.findMany({
        where: { hubSyncedAt: null, sourceId: null },
        orderBy: { createdAt: 'asc' },
        take: 20,
        include: { gym: { select: { name: true } } },
      });
      for (const ticket of pending) {
        const response = await fetch(`${hub.url}/api/support/hub/tickets`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-GymFlow-Source-Id': hub.sourceId,
            'X-GymFlow-Source-Key': hub.key,
          },
          body: JSON.stringify({
            ticketNumber: ticket.ticketNumber,
            type: ticket.type,
            contactMethod: ticket.contactMethod,
            requesterName: ticket.requesterName,
            requesterEmail: ticket.requesterEmail,
            requesterPhone: ticket.requesterPhone,
            category: ticket.category,
            impact: ticket.impact,
            page: ticket.page,
            title: ticket.title,
            description: ticket.description,
            referenceUrl: ticket.referenceUrl,
            attachmentNames: ticket.attachmentNames,
            createdAt: ticket.createdAt.toISOString(),
            gymName: ticket.gym?.name ?? null,
            privacyConsentAt: ticket.privacyConsentAt?.toISOString() ?? null,
          }),
          signal: AbortSignal.timeout(10_000),
        });
        if (!response.ok) {
          logWarn('support.hub_sync_rejected', {
            status: response.status,
            ticket: ticket.ticketNumber,
          });
          // 4xx other than a bad payload means credentials are wrong: stop the batch.
          if (response.status !== 400) {
            break;
          }
          continue;
        }
        await prisma.supportRequest.update({
          where: { id: ticket.id },
          data: { hubSyncedAt: new Date() },
        });
        sent += 1;
      }
    });
  } catch (error) {
    logError('support.hub_sync_failed', error);
  } finally {
    syncing = false;
  }
  if (sent > 0) {
    logInfo('support.hub_synced', { sent });
  }
  return sent;
}

export function startSupportHubSync(): void {
  const hub = config.supportHub;
  if (!hub) {
    return;
  }
  const timer = setInterval(() => void syncPendingTickets(), hub.intervalMs);
  timer.unref();
  void syncPendingTickets();
  logInfo('support.hub_sync_enabled', { url: hub.url });
}
