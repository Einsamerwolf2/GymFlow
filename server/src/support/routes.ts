import { createHash } from 'node:crypto';
import { Prisma, Role, SupportRequestStatus } from '@prisma/client';
import { Router } from 'express';
import type { Response } from 'express';
import rateLimit from 'express-rate-limit';
import { prisma } from '../db.js';
import { authenticate, optionalAuthenticate } from '../auth/middleware.js';
import { isPlatformRole } from '../auth/permissions.js';
import type { AuthContext } from '../auth/types.js';
import { isRecord, parseId } from '../reception/common.js';
import { hubRouter } from './hub.js';
import { logError } from '../logger.js';
import { isMailerConfigured, sendSupportEmail } from './mailer.js';
import {
  computeSupportMetrics,
  createTicketNumber,
  parseSupportListQuery,
  summarizeRequesterHistory,
  parseSupportMessage,
  parseSupportRequest,
  parseSupportTemplate,
  renderSupportTemplate,
} from './domain.js';

const publicRequestLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please try again later.' },
});

const idempotencyKeyPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function requestHash(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function sendTicket(
  response: Response,
  ticket: {
    ticketNumber: string;
    status: SupportRequestStatus;
    createdAt: Date;
  },
  statusCode: number,
): void {
  response.status(statusCode).json({
    ticket: {
      ticketNumber: ticket.ticketNumber,
      status: ticket.status,
      createdAt: ticket.createdAt.toISOString(),
      minimumResponseHours: 36,
    },
  });
}

async function findIdempotentTicket(
  submissionKey: string,
  hash: string,
  response: Response,
): Promise<boolean> {
  const existing = await prisma.supportRequest.findUnique({
    where: { submissionKey },
    select: {
      ticketNumber: true,
      requestHash: true,
      status: true,
      createdAt: true,
    },
  });
  if (!existing) {
    return false;
  }
  if (existing.requestHash !== hash) {
    response.status(409).json({
      error: 'This request key was already used for different form data.',
    });
    return true;
  }
  sendTicket(response, existing, 200);
  return true;
}

const messageSelect = {
  id: true,
  direction: true,
  channel: true,
  body: true,
  createdAt: true,
  deliveryStatus: true,
  deliveryError: true,
} satisfies Prisma.SupportMessageSelect;

const requestForEmail = {
  id: true,
  ticketNumber: true,
  requesterEmail: true,
} satisfies Prisma.SupportRequestSelect;

// A reply counts as the first response only once it was actually delivered.
async function markReplied(
  requestId: number,
  accountId: number,
  at: Date,
): Promise<void> {
  await prisma.$transaction(async (transaction) => {
    const current = await transaction.supportRequest.findUnique({
      where: { id: requestId },
      select: { firstResponseAt: true, status: true },
    });
    if (!current) {
      return;
    }
    await transaction.supportRequest.update({
      where: { id: requestId },
      data: {
        handledByAccountId: accountId,
        ...(current.firstResponseAt ? {} : { firstResponseAt: at }),
        ...(current.status === SupportRequestStatus.OPEN
          ? { status: SupportRequestStatus.IN_PROGRESS }
          : {}),
      },
    });
  });
}

async function deliverEmail(
  messageId: number,
  request: { ticketNumber: string; requesterEmail: string },
  accountId: number,
) {
  const stored = await prisma.supportMessage.findUniqueOrThrow({
    where: { id: messageId },
    select: { body: true },
  });
  try {
    await sendSupportEmail({
      to: request.requesterEmail,
      ticketNumber: request.ticketNumber,
      body: stored.body,
    });
  } catch (error) {
    logError('support.email_failed', error, { messageId });
    return prisma.supportMessage.update({
      where: { id: messageId },
      data: {
        deliveryStatus: 'FAILED',
        deliveryError:
          (error instanceof Error ? error.message : 'Unknown error').slice(
            0,
            300,
          ),
      },
      select: messageSelect,
    });
  }
  const sentAt = new Date();
  const message = await prisma.supportMessage.update({
    where: { id: messageId },
    data: { deliveryStatus: 'SENT', deliveryError: null, sentAt },
    select: messageSelect,
  });
  await markReplied(
    (
      await prisma.supportMessage.findUniqueOrThrow({
        where: { id: messageId },
        select: { requestId: true },
      })
    ).requestId,
    accountId,
    sentAt,
  );
  return message;
}

export const supportRouter = Router();
supportRouter.use(hubRouter);

supportRouter.post(
  '/requests',
  publicRequestLimiter,
  optionalAuthenticate,
  async (req, res) => {
    const submissionKey = req.get('Idempotency-Key') ?? '';
    const input = parseSupportRequest(req.body);
    if (!idempotencyKeyPattern.test(submissionKey)) {
      res.status(400).json({ error: 'A valid Idempotency-Key is required.' });
      return;
    }
    if (!input) {
      res.status(400).json({ error: 'The support request is invalid.' });
      return;
    }
    if (!isRecord(req.body) || req.body.privacyConsent !== true) {
      res.status(400).json({
        error: 'The privacy notice must be accepted to submit a request.',
      });
      return;
    }

    const hash = requestHash(input);
    if (await findIdempotentTicket(submissionKey, hash, res)) {
      return;
    }

    const actor = res.locals.auth as AuthContext | undefined;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const ticket = await prisma.supportRequest.create({
          data: {
            ticketNumber: createTicketNumber(input.type),
            submissionKey,
            requestHash: hash,
            type: input.type,
            contactMethod: input.contactMethod,
            requesterName: input.requesterName,
            requesterEmail: input.requesterEmail,
            requesterPhone: input.requesterPhone,
            category: input.category,
            impact: input.impact,
            page: input.page,
            title: input.title,
            description: input.description,
            referenceUrl: input.referenceUrl,
            attachmentNames: input.attachmentNames,
            privacyConsentAt: new Date(),
            ...(actor
              ? {
                  gymId: actor.gymId,
                  submittedByAccountId: actor.accountId,
                }
              : {}),
          },
          select: {
            ticketNumber: true,
            status: true,
            createdAt: true,
          },
        });
        sendTicket(res, ticket, 201);
        return;
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        ) {
          if (await findIdempotentTicket(submissionKey, hash, res)) {
            return;
          }
          continue;
        }
        throw error;
      }
    }
    res.status(503).json({
      error: 'Could not create a unique ticket. Please try again.',
    });
  },
);

function requireSuperAdmin(res: Response, action: string): AuthContext | null {
  const actor = res.locals.auth as AuthContext | undefined;
  if (!actor || !isPlatformRole(actor.role)) {
    res
      .status(403)
      .json({ error: `Only the support team can ${action}.` });
    return null;
  }
  return actor;
}

supportRouter.get('/agents', authenticate, async (_req, res) => {
  if (!requireSuperAdmin(res, 'list support agents')) {
    return;
  }
  const agents = await prisma.account.findMany({
    where: {
      isActive: true,
      role: { in: [Role.SUPER_ADMIN, Role.SUPPORT_AGENT] },
    },
    select: { id: true, username: true, role: true },
    orderBy: { username: 'asc' },
  });
  res.json({ agents });
});

supportRouter.patch('/requests/:id/assignee', authenticate, async (req, res) => {
  const actor = requireSuperAdmin(res, 'assign support requests');
  if (!actor) {
    return;
  }
  const requestId = parseId(req.params.id);
  const accountId = isRecord(req.body) ? req.body.accountId : undefined;
  if (
    !requestId ||
    !(accountId === null || (typeof accountId === 'number' && Number.isSafeInteger(accountId) && accountId > 0))
  ) {
    res.status(400).json({ error: 'A valid assignee is required.' });
    return;
  }
  const existing = await prisma.supportRequest.findUnique({
    where: { id: requestId },
    select: { assignedToAccountId: true },
  });
  if (!existing) {
    res.status(404).json({ error: 'Support request not found.' });
    return;
  }
  if (accountId !== null) {
    const assignee = await prisma.account.findFirst({
      where: {
        id: accountId,
        isActive: true,
        role: { in: [Role.SUPER_ADMIN, Role.SUPPORT_AGENT] },
      },
      select: { id: true },
    });
    if (!assignee) {
      res.status(400).json({ error: 'The assignee must be an active support account.' });
      return;
    }
  }
  if (existing.assignedToAccountId !== accountId) {
    await prisma.$transaction([
      prisma.supportRequest.update({
        where: { id: requestId },
        data: { assignedToAccountId: accountId },
      }),
      prisma.supportRequestEvent.create({
        data: {
          requestId,
          actorAccountId: actor.accountId,
          type: 'ASSIGNED',
          fromValue: existing.assignedToAccountId?.toString() ?? null,
          toValue: accountId?.toString() ?? null,
        },
      }),
    ]);
  }
  res.json({ assignedToAccountId: accountId });
});

supportRouter.patch('/requests/:id/archive', authenticate, async (req, res) => {
  if (!requireSuperAdmin(res, 'archive support requests')) {
    return;
  }
  const requestId = parseId(req.params.id);
  const archived = isRecord(req.body) ? req.body.archived : undefined;
  if (!requestId || typeof archived !== 'boolean') {
    res.status(400).json({ error: 'A valid archive flag is required.' });
    return;
  }
  const result = await prisma.supportRequest.updateMany({
    where: { id: requestId },
    data: { archivedAt: archived ? new Date() : null },
  });
  if (result.count === 0) {
    res.status(404).json({ error: 'Support request not found.' });
    return;
  }
  res.json({ archived });
});

supportRouter.get('/metrics', authenticate, async (req, res) => {
  if (!requireSuperAdmin(res, 'view support metrics')) {
    return;
  }
  const days = Number(req.query.days ?? 30);
  if (!Number.isInteger(days) || days < 1 || days > 365) {
    res.status(400).json({ error: 'days must be between 1 and 365.' });
    return;
  }
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const requests = await prisma.supportRequest.findMany({
    where: { createdAt: { gte: since } },
    take: 5000,
    select: {
      status: true,
      createdAt: true,
      firstResponseAt: true,
      assignedToAccountId: true,
      events: {
        where: {
          type: 'STATUS_CHANGED',
          toValue: { in: ['RESOLVED', 'CLOSED'] },
        },
        orderBy: { createdAt: 'asc' },
        take: 1,
        select: { createdAt: true },
      },
      _count: { select: { messages: { where: { direction: 'OUTBOUND' } } } },
    },
  });
  const metrics = computeSupportMetrics(
    requests.map((request) => ({
      status: request.status,
      createdAt: request.createdAt,
      firstResponseAt: request.firstResponseAt,
      resolvedAt: request.events[0]?.createdAt ?? null,
      outboundCount: request._count.messages,
      assigned: request.assignedToAccountId !== null,
    })),
  );
  res.json({ days, metrics });
});

supportRouter.get('/requests', authenticate, async (req, res) => {
  const actor = requireSuperAdmin(res, 'manage support requests');
  if (!actor) {
    return;
  }
  const query = parseSupportListQuery(req.query);
  if (!query) {
    res.status(400).json({ error: 'Invalid support request filters.' });
    return;
  }

  const where: Prisma.SupportRequestWhereInput = {
    archivedAt: query.archived ? { not: null } : null,
    ...(query.assigned === 'me'
      ? { assignedToAccountId: actor.accountId }
      : query.assigned === 'unassigned'
        ? { assignedToAccountId: null }
        : {}),
    ...(query.status ? { status: query.status } : {}),
    ...(query.contactMethod ? { contactMethod: query.contactMethod } : {}),
    ...(query.type ? { type: query.type } : {}),
    ...(query.search
      ? {
          OR: [
            { ticketNumber: { contains: query.search, mode: 'insensitive' } },
            { requesterName: { contains: query.search, mode: 'insensitive' } },
            { requesterEmail: { contains: query.search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };
  const [total, requests] = await Promise.all([
    prisma.supportRequest.count({ where }),
    prisma.supportRequest.findMany({
      where,
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
      orderBy: { createdAt: 'desc' },
      include: {
        gym: { select: { id: true, name: true, slug: true } },
        submittedBy: { select: { id: true, username: true } },
        handledBy: { select: { id: true, username: true } },
        assignedTo: { select: { id: true, username: true } },
        source: { select: { id: true, name: true } },
      },
    }),
  ]);
  res.json({ requests, total, page: query.page, pageSize: query.pageSize });
});

supportRouter.get('/requests/:id', authenticate, async (req, res) => {
  if (!requireSuperAdmin(res, 'manage support requests')) {
    return;
  }
  const requestId = parseId(req.params.id);
  if (!requestId) {
    res.status(400).json({ error: 'A valid request identifier is required.' });
    return;
  }
  const request = await prisma.supportRequest.findUnique({
    where: { id: requestId },
    select: {
      id: true,
      ticketNumber: true,
      requesterName: true,
      requesterEmail: true,
      requesterPhone: true,
      createdAt: true,
      archivedAt: true,
      contactMethod: true,
      category: true,
      events: {
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          type: true,
          fromValue: true,
          toValue: true,
          createdAt: true,
          actor: { select: { id: true, username: true } },
        },
      },
      messages: {
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          direction: true,
          channel: true,
          body: true,
          createdAt: true,
          deliveryStatus: true,
          deliveryError: true,
          author: { select: { id: true, username: true } },
        },
      },
    },
  });
  if (!request) {
    res.status(404).json({ error: 'Support request not found.' });
    return;
  }
  const templates = await prisma.supportReplyTemplate.findMany({
    where: {
      active: true,
      AND: [
        { OR: [{ channel: null }, { channel: request.contactMethod }] },
        { OR: [{ category: null }, { category: request.category }] },
      ],
    },
    orderBy: { title: 'asc' },
  });
  const identity: Prisma.SupportRequestWhereInput[] = [
    { requesterEmail: { equals: request.requesterEmail, mode: 'insensitive' } },
    ...(request.requesterPhone
      ? [{ requesterPhone: request.requesterPhone }]
      : []),
  ];
  const others = await prisma.supportRequest.findMany({
    where: { id: { not: request.id }, OR: identity },
    orderBy: { createdAt: 'asc' },
    take: 200,
    select: {
      id: true,
      ticketNumber: true,
      status: true,
      type: true,
      title: true,
      createdAt: true,
    },
  });
  res.json({
    messages: request.messages,
    requester: summarizeRequesterHistory(others, request),
    archivedAt: request.archivedAt,
    emailDelivery: isMailerConfigured(),
    events: request.events,
    templates: templates.map((template) => ({
      id: template.id,
      title: template.title,
      body: renderSupportTemplate(template.body, {
        nome: request.requesterName,
        ticket: request.ticketNumber,
      }),
    })),
  });
});

supportRouter.post('/requests/:id/messages', authenticate, async (req, res) => {
  const actor = requireSuperAdmin(res, 'reply to support requests');
  if (!actor) {
    return;
  }
  const requestId = parseId(req.params.id);
  const input = parseSupportMessage(req.body);
  if (!requestId || !input) {
    res.status(400).json({ error: 'The support message is invalid.' });
    return;
  }
  const existing = await prisma.supportRequest.findUnique({
    where: { id: requestId },
    select: {
      id: true,
      ticketNumber: true,
      requesterEmail: true,
    },
  });
  if (!existing) {
    res.status(404).json({ error: 'Support request not found.' });
    return;
  }

  const isReply = input.direction === 'OUTBOUND';
  const sendByServer =
    isReply && input.channel === 'EMAIL' && isMailerConfigured();
  const message = await prisma.supportMessage.create({
    data: {
      ...input,
      requestId,
      authorAccountId: actor.accountId,
      deliveryStatus: sendByServer ? 'PENDING' : null,
    },
    select: messageSelect,
  });
  if (!sendByServer) {
    if (isReply) {
      await markReplied(requestId, actor.accountId, message.createdAt);
    }
    res.status(201).json({ message });
    return;
  }
  res.status(201).json({
    message: await deliverEmail(message.id, existing, actor.accountId),
  });
});

supportRouter.post(
  '/requests/:id/messages/:messageId/retry',
  authenticate,
  async (req, res) => {
    const actor = requireSuperAdmin(res, 'resend support emails');
    if (!actor) {
      return;
    }
    const requestId = parseId(req.params.id);
    const messageId = parseId(req.params.messageId);
    if (!requestId || !messageId || !isMailerConfigured()) {
      res.status(400).json({ error: 'Email delivery is not available.' });
      return;
    }
    const failed = await prisma.supportMessage.findFirst({
      where: { id: messageId, requestId, deliveryStatus: 'FAILED' },
      select: { id: true, request: { select: requestForEmail } },
    });
    if (!failed) {
      res.status(404).json({ error: 'Failed message not found.' });
      return;
    }
    res.json({
      message: await deliverEmail(failed.id, failed.request, actor.accountId),
    });
  },
);

supportRouter.get('/templates', authenticate, async (_req, res) => {
  if (!requireSuperAdmin(res, 'manage reply templates')) {
    return;
  }
  const templates = await prisma.supportReplyTemplate.findMany({
    orderBy: [{ active: 'desc' }, { title: 'asc' }],
  });
  res.json({ templates });
});

supportRouter.post('/templates', authenticate, async (req, res) => {
  if (!requireSuperAdmin(res, 'manage reply templates')) {
    return;
  }
  const input = parseSupportTemplate(req.body);
  if (!input) {
    res.status(400).json({ error: 'The reply template is invalid.' });
    return;
  }
  const template = await prisma.supportReplyTemplate.create({ data: input });
  res.status(201).json({ template });
});

supportRouter.patch('/templates/:id', authenticate, async (req, res) => {
  if (!requireSuperAdmin(res, 'manage reply templates')) {
    return;
  }
  const templateId = parseId(req.params.id);
  const input = parseSupportTemplate(req.body);
  if (!templateId || !input) {
    res.status(400).json({ error: 'The reply template is invalid.' });
    return;
  }
  const existing = await prisma.supportReplyTemplate.findUnique({
    where: { id: templateId },
    select: { id: true },
  });
  if (!existing) {
    res.status(404).json({ error: 'Reply template not found.' });
    return;
  }
  const template = await prisma.supportReplyTemplate.update({
    where: { id: templateId },
    data: input,
  });
  res.json({ template });
});

supportRouter.patch('/requests/:id/status', authenticate, async (req, res) => {
  const actor = requireSuperAdmin(res, 'update support request status');
  if (!actor) {
    return;
  }

  const requestId = parseId(req.params.id);
  if (!requestId || !isRecord(req.body)) {
    res
      .status(400)
      .json({ error: 'A valid request identifier and status are required.' });
    return;
  }
  const status = Object.values(SupportRequestStatus).find(
    (candidate) => candidate === req.body.status,
  );
  if (!status) {
    res.status(400).json({ error: 'Invalid support request status.' });
    return;
  }

  const existing = await prisma.supportRequest.findUnique({
    where: { id: requestId },
    select: { id: true, status: true },
  });
  if (!existing) {
    res.status(404).json({ error: 'Support request not found.' });
    return;
  }
  const [request] = await prisma.$transaction([
    prisma.supportRequest.update({
      where: { id: requestId },
      data: {
        status,
        handledByAccountId:
          status === SupportRequestStatus.OPEN ? null : actor.accountId,
      },
      select: { id: true, ticketNumber: true, status: true, updatedAt: true },
    }),
    ...(existing.status === status
      ? []
      : [
          prisma.supportRequestEvent.create({
            data: {
              requestId,
              actorAccountId: actor.accountId,
              type: 'STATUS_CHANGED',
              fromValue: existing.status,
              toValue: status,
            },
          }),
        ]),
  ]);
  res.json({ request });
});
