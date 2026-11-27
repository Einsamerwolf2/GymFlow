import { randomBytes } from 'node:crypto';

export type SupportRequestInput = {
  type: 'PROBLEM' | 'SUGGESTION';
  contactMethod: 'EMAIL' | 'WHATSAPP';
  requesterName: string;
  requesterEmail: string;
  requesterPhone: string | null;
  category: string;
  impact: string;
  page: string | null;
  title: string | null;
  description: string;
  referenceUrl: string | null;
  attachmentNames: string[];
};

const problemCategories = new Set([
  'Falha de acesso',
  'Erro técnico',
  'Erro de pagamento',
  'Outro',
]);
const problemImpacts = new Set(['Baixo', 'Médio', 'Alto']);
const suggestionCategories = new Set([
  'Melhoria de recurso existente',
  'Novo serviço',
  'Integração',
]);
const suggestionImpacts = new Set(['Seria bom ter', 'Importante', 'Essencial']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function trimmedString(
  value: unknown,
  minLength: number,
  maxLength: number,
): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const result = value.trim();
  return result.length >= minLength && result.length <= maxLength
    ? result
    : null;
}

function parseAttachmentNames(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length > 5) {
    return null;
  }
  const names: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') {
      return null;
    }
    const name = item.trim().replace(/\\/g, '/').split('/').pop() ?? '';
    if (!name || name.length > 180 || /[\u0000-\u001f]/.test(name)) {
      return null;
    }
    names.push(name);
  }
  return names;
}

function parsePhone(value: unknown): string | null | undefined {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  if (typeof value !== 'string' || !/^\+[\d\s()-]{8,24}$/.test(value.trim())) {
    return undefined;
  }
  const digits = value.replace(/\D/g, '');
  return digits.length >= 9 && digits.length <= 15 ? `+${digits}` : undefined;
}

export function parseSupportRequest(
  value: unknown,
): SupportRequestInput | null {
  if (!isRecord(value)) {
    return null;
  }

  const type = value.type;
  const contactMethod = value.contactMethod;
  const requesterName = trimmedString(value.requesterName, 2, 120);
  const requesterEmail = trimmedString(value.requesterEmail, 3, 254);
  const category = trimmedString(value.category, 1, 120);
  const impact = trimmedString(value.impact, 1, 80);
  const description = trimmedString(value.description, 10, 3000);
  const attachmentNames = parseAttachmentNames(value.attachmentNames);
  const requesterPhone = parsePhone(value.requesterPhone);

  if (
    requesterPhone === undefined ||
    (contactMethod === 'WHATSAPP' && !requesterPhone) ||
    (type !== 'PROBLEM' && type !== 'SUGGESTION') ||
    (contactMethod !== 'EMAIL' && contactMethod !== 'WHATSAPP') ||
    !requesterName ||
    !requesterEmail ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(requesterEmail) ||
    !category ||
    !impact ||
    !description ||
    !attachmentNames
  ) {
    return null;
  }

  if (type === 'PROBLEM') {
    const page = trimmedString(value.page, 1, 500);
    if (
      !problemCategories.has(category) ||
      !problemImpacts.has(impact) ||
      !page ||
      attachmentNames.length === 0
    ) {
      return null;
    }
    return {
      type,
      contactMethod,
      requesterName,
      requesterEmail: requesterEmail.toLowerCase(),
      requesterPhone,
      category,
      impact,
      page,
      title: null,
      description,
      referenceUrl: null,
      attachmentNames,
    };
  }

  const title = trimmedString(value.title, 4, 120);
  const referenceUrl = trimmedString(value.referenceUrl ?? '', 0, 1000);
  if (
    !suggestionCategories.has(category) ||
    !suggestionImpacts.has(impact) ||
    !title ||
    referenceUrl === null
  ) {
    return null;
  }
  let normalizedReferenceUrl: string | null = null;
  if (referenceUrl) {
    try {
      const parsed = new URL(referenceUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return null;
      }
      normalizedReferenceUrl = parsed.toString();
    } catch {
      return null;
    }
  }

  return {
    type,
    contactMethod,
    requesterName,
    requesterEmail: requesterEmail.toLowerCase(),
    requesterPhone,
    category,
    impact,
    page: null,
    title,
    description,
    referenceUrl: normalizedReferenceUrl,
    attachmentNames,
  };
}

export type SupportListQuery = {
  page: number;
  pageSize: number;
  status: SupportRequestStatusValue | null;
  contactMethod: SupportRequestInput['contactMethod'] | null;
  type: SupportRequestInput['type'] | null;
  search: string | null;
  assigned: 'me' | 'unassigned' | null;
  archived: boolean;
};

export type RequesterHistoryItem = {
  id: number;
  ticketNumber: string;
  status: SupportRequestStatusValue;
  type: string;
  title: string | null;
  createdAt: Date;
};

export function summarizeRequesterHistory(
  previous: RequesterHistoryItem[],
  current: { createdAt: Date },
) {
  const sorted = [...previous].sort(
    (a, b) => a.createdAt.getTime() - b.createdAt.getTime(),
  );
  const earlier = sorted.filter((item) => item.createdAt <= current.createdAt);
  return {
    isFirstContact: earlier.length === 0,
    previousCount: earlier.length,
    totalCount: sorted.length + 1,
    firstContactAt: (earlier[0] ?? current).createdAt,
    lastContactAt: earlier.at(-1)?.createdAt ?? null,
    openCount: sorted.filter(
      (item) => item.status === 'OPEN' || item.status === 'IN_PROGRESS',
    ).length,
    recent: earlier.slice(-5).reverse(),
  };
}

export type SupportRequestStatusValue =
  | 'OPEN'
  | 'IN_PROGRESS'
  | 'RESOLVED'
  | 'CLOSED';

const requestStatuses: SupportRequestStatusValue[] = [
  'OPEN',
  'IN_PROGRESS',
  'RESOLVED',
  'CLOSED',
];

function queryValue(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

export function parseSupportListQuery(
  query: Record<string, unknown>,
): SupportListQuery | null {
  const page = Number(queryValue(query.page) ?? 1);
  const pageSize = Number(queryValue(query.pageSize) ?? 20);
  const status = queryValue(query.status);
  const contactMethod = queryValue(query.contactMethod);
  const type = queryValue(query.type);
  const search = queryValue(query.search);
  const assigned = queryValue(query.assigned);
  const archived = queryValue(query.archived);
  if (
    (archived !== null && archived !== 'true') ||
    (assigned !== null && assigned !== 'me' && assigned !== 'unassigned') ||
    !Number.isSafeInteger(page) ||
    page < 1 ||
    !Number.isSafeInteger(pageSize) ||
    pageSize < 1 ||
    pageSize > 50 ||
    (status !== null &&
      !requestStatuses.includes(status as SupportRequestStatusValue)) ||
    (contactMethod !== null &&
      contactMethod !== 'EMAIL' &&
      contactMethod !== 'WHATSAPP') ||
    (type !== null && type !== 'PROBLEM' && type !== 'SUGGESTION') ||
    (search !== null && search.length > 120)
  ) {
    return null;
  }
  return {
    page,
    pageSize,
    status: status as SupportRequestStatusValue | null,
    contactMethod: contactMethod as SupportListQuery['contactMethod'],
    type: type as SupportListQuery['type'],
    search,
    assigned: assigned as SupportListQuery['assigned'],
    archived: archived === 'true',
  };
}

export type HubTicketInput = SupportRequestInput & {
  ticketNumber: string;
  createdAt: Date;
  gymName: string | null;
  privacyConsentAt: Date | null;
};

export function parseHubTicket(value: unknown): HubTicketInput | null {
  const request = parseSupportRequest(value);
  if (!request || !isRecord(value)) {
    return null;
  }
  const ticketNumber = trimmedString(value.ticketNumber, 5, 60);
  const createdAt =
    typeof value.createdAt === 'string' ? new Date(value.createdAt) : null;
  const gymName =
    value.gymName === null || value.gymName === undefined
      ? null
      : trimmedString(value.gymName, 1, 120);
  const consent =
    typeof value.privacyConsentAt === 'string'
      ? new Date(value.privacyConsentAt)
      : null;
  if (
    !ticketNumber ||
    (consent && Number.isNaN(consent.getTime())) ||
    !/^[A-Z0-9-]+$/.test(ticketNumber) ||
    !createdAt ||
    Number.isNaN(createdAt.getTime()) ||
    createdAt.getTime() > Date.now() + 24 * 60 * 60 * 1000 ||
    (value.gymName !== null && value.gymName !== undefined && !gymName)
  ) {
    return null;
  }
  return { ...request, ticketNumber, createdAt, gymName, privacyConsentAt: consent };
}

export function parseSupportSourceName(value: unknown): string | null {
  return isRecord(value) ? trimmedString(value.name, 2, 80) : null;
}

export const SUPPORT_SLA_HOURS = 36;

export type SupportMetricsRow = {
  status: SupportRequestStatusValue;
  createdAt: Date;
  firstResponseAt: Date | null;
  resolvedAt: Date | null;
  outboundCount: number;
  assigned: boolean;
};

export type SupportMetrics = {
  slaHours: number;
  total: number;
  open: number;
  unassigned: number;
  awaitingFirstResponse: number;
  overdue: number;
  respondedWithinSla: number | null;
  resolvedWithinSla: number | null;
  firstContactResolved: number;
  medianFirstResponseHours: number | null;
  medianResolutionHours: number | null;
};

function median(values: number[]): number | null {
  if (!values.length) {
    return null;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const result =
    sorted.length % 2
      ? sorted[middle]!
      : (sorted[middle - 1]! + sorted[middle]!) / 2;
  return Math.round(result * 10) / 10;
}

function share(part: number, whole: number): number | null {
  return whole ? Math.round((part / whole) * 100) : null;
}

export function computeSupportMetrics(
  rows: SupportMetricsRow[],
  now = new Date(),
): SupportMetrics {
  const hours = (from: Date, to: Date) =>
    (to.getTime() - from.getTime()) / 3_600_000;
  const isOpen = (row: SupportMetricsRow) =>
    row.status === 'OPEN' || row.status === 'IN_PROGRESS';
  const responded = rows.filter((row) => row.firstResponseAt);
  const resolved = rows.filter((row) => row.resolvedAt);
  const responseTimes = responded.map((row) =>
    hours(row.createdAt, row.firstResponseAt as Date),
  );
  const resolutionTimes = resolved.map((row) =>
    hours(row.createdAt, row.resolvedAt as Date),
  );
  // Tickets still inside their 36 h window are not counted as misses yet.
  const dueFor = (answered: (row: SupportMetricsRow) => boolean) =>
    rows.filter(
      (row) => answered(row) || hours(row.createdAt, now) > SUPPORT_SLA_HOURS,
    ).length;
  return {
    slaHours: SUPPORT_SLA_HOURS,
    total: rows.length,
    open: rows.filter(isOpen).length,
    unassigned: rows.filter((row) => isOpen(row) && !row.assigned).length,
    awaitingFirstResponse: rows.filter(
      (row) => isOpen(row) && !row.firstResponseAt,
    ).length,
    overdue: rows.filter(
      (row) => isOpen(row) && hours(row.createdAt, now) > SUPPORT_SLA_HOURS,
    ).length,
    respondedWithinSla: share(
      responseTimes.filter((value) => value <= SUPPORT_SLA_HOURS).length,
      dueFor((row) => !!row.firstResponseAt),
    ),
    resolvedWithinSla: share(
      resolutionTimes.filter((value) => value <= SUPPORT_SLA_HOURS).length,
      dueFor((row) => !!row.resolvedAt),
    ),
    firstContactResolved: resolved.filter((row) => row.outboundCount === 1)
      .length,
    medianFirstResponseHours: median(responseTimes),
    medianResolutionHours: median(resolutionTimes),
  };
}

export type SupportMessageInput = {
  direction: 'OUTBOUND' | 'NOTE' | 'INBOUND';
  channel: SupportRequestInput['contactMethod'] | null;
  body: string;
};

export function parseSupportMessage(value: unknown): SupportMessageInput | null {
  if (!isRecord(value)) {
    return null;
  }
  const body = trimmedString(value.body, 1, 3000);
  const direction = value.direction;
  const channel = value.channel ?? null;
  if (
    !body ||
    (direction !== 'OUTBOUND' && direction !== 'NOTE' && direction !== 'INBOUND') ||
    (channel !== null && channel !== 'EMAIL' && channel !== 'WHATSAPP') ||
    (direction !== 'NOTE' && channel === null)
  ) {
    return null;
  }
  return { direction, channel: direction === 'NOTE' ? null : channel, body };
}

const ticketInSubject = /\[GymFlow ([A-Z0-9-]{5,60})\]/;

export function extractTicketNumber(subject: unknown): string | null {
  return typeof subject === 'string'
    ? (ticketInSubject.exec(subject)?.[1] ?? null)
    : null;
}

export type InboundEmail = {
  externalId: string;
  ticketNumber: string;
  from: string | null;
  body: string;
};

// Parses one item of a Brevo inbound-parsing webhook payload.
export function parseInboundEmail(item: unknown): InboundEmail | null {
  if (!isRecord(item)) {
    return null;
  }
  const ticketNumber = extractTicketNumber(item.Subject);
  const messageId = trimmedString(item.MessageId, 1, 300);
  const text =
    typeof item.ExtractedMarkdownMessage === 'string' &&
    item.ExtractedMarkdownMessage.trim()
      ? item.ExtractedMarkdownMessage
      : typeof item.RawTextBody === 'string'
        ? item.RawTextBody
        : '';
  const body = text.trim().slice(0, 3000);
  const fromRecord = isRecord(item.From) ? item.From : null;
  const from =
    typeof fromRecord?.Address === 'string'
      ? fromRecord.Address.trim().toLowerCase()
      : null;
  if (!ticketNumber || !messageId || !body) {
    return null;
  }
  return { externalId: messageId, ticketNumber, from, body };
}

export type SupportTemplateInput = {
  title: string;
  category: string | null;
  channel: SupportRequestInput['contactMethod'] | null;
  body: string;
  active: boolean;
};

export function parseSupportTemplate(
  value: unknown,
): SupportTemplateInput | null {
  if (!isRecord(value)) {
    return null;
  }
  const title = trimmedString(value.title, 1, 120);
  const body = trimmedString(value.body, 1, 3000);
  const category = trimmedString(value.category ?? '', 0, 120);
  const channel = value.channel ?? null;
  const active = value.active ?? true;
  if (
    !title ||
    !body ||
    category === null ||
    (channel !== null && channel !== 'EMAIL' && channel !== 'WHATSAPP') ||
    typeof active !== 'boolean'
  ) {
    return null;
  }
  return { title, category: category || null, channel, body, active };
}

export function renderSupportTemplate(
  body: string,
  values: { nome: string; ticket: string },
): string {
  return body.replace(/\{\{\s*(nome|ticket)\s*\}\}/g, (_match, key) =>
    values[key as 'nome' | 'ticket'],
  );
}

export function createTicketNumber(
  type: SupportRequestInput['type'],
  now = new Date(),
): string {
  const prefix = type === 'PROBLEM' ? 'SUP' : 'IDEA';
  const date = now.toISOString().slice(0, 10).replaceAll('-', '');
  const suffix = randomBytes(5).toString('hex').toUpperCase();
  return `GF-${prefix}-${date}-${suffix}`;
}
