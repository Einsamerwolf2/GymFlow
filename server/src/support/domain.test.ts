import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createTicketNumber,
  computeSupportMetrics,
  parseHubTicket,
  parseInboundEmail,
  parseSupportListQuery,
  parseSupportMessage,
  parseSupportRequest,
  renderSupportTemplate,
  summarizeRequesterHistory,
} from './domain.js';

const suggestion = {
  type: 'SUGGESTION',
  contactMethod: 'EMAIL',
  requesterName: 'GymFlow User',
  requesterEmail: 'USER@example.com',
  category: 'Novo serviço',
  impact: 'Importante',
  title: 'Relatórios de assiduidade',
  description: 'Permitir exportar os relatórios mensais de assiduidade.',
  attachmentNames: [],
};

test('support request validation accepts suggestions without reference links', () => {
  const parsed = parseSupportRequest(suggestion);
  assert.ok(parsed);
  assert.equal(parsed.referenceUrl, null);
  assert.equal(parsed.requesterEmail, 'user@example.com');
});

test('support request validation requires evidence for problem reports', () => {
  const parsed = parseSupportRequest({
    ...suggestion,
    type: 'PROBLEM',
    category: 'Erro técnico',
    impact: 'Alto',
    page: '/payments',
  });
  assert.equal(parsed, null);

  const withEvidence = parseSupportRequest({
    ...suggestion,
    type: 'PROBLEM',
    category: 'Erro técnico',
    impact: 'Alto',
    page: '/payments',
    attachmentNames: ['C:\\reports\\payment-error.log'],
  });
  assert.equal(withEvidence?.attachmentNames[0], 'payment-error.log');
});

test('support request rejects non-web reference protocols and creates readable ticket IDs', () => {
  assert.equal(
    parseSupportRequest({ ...suggestion, referenceUrl: 'javascript:alert(1)' }),
    null,
  );
  assert.match(
    createTicketNumber('PROBLEM', new Date('2026-11-20T14:00:00.000Z')),
    /^GF-SUP-20261120-[A-F0-9]{10}$/,
  );
});

test('whatsapp requests need an international phone, normalised to digits', () => {
  assert.equal(parseSupportRequest({ ...suggestion, contactMethod: 'WHATSAPP' }), null);
  assert.equal(
    parseSupportRequest({
      ...suggestion,
      contactMethod: 'WHATSAPP',
      requesterPhone: '849694300',
    }),
    null,
  );
  assert.equal(
    parseSupportRequest({
      ...suggestion,
      contactMethod: 'WHATSAPP',
      requesterPhone: '+258 84 969 4300',
    })?.requesterPhone,
    '+258849694300',
  );
});

test('hub tickets need a valid ticket number and a non-future creation date', () => {
  const ticket = {
    ...suggestion,
    ticketNumber: 'GF-IDEA-20261126-ABCDE12345',
    createdAt: '2026-11-26T10:00:00.000Z',
    gymName: 'Ginásio Central',
  };
  assert.equal(parseHubTicket(ticket)?.gymName, 'Ginásio Central');
  assert.equal(parseHubTicket({ ...ticket, ticketNumber: 'x y' }), null);
  assert.equal(parseHubTicket({ ...ticket, createdAt: '2999-01-01' }), null);
  assert.equal(parseHubTicket({ ...ticket, gymName: '' }), null);
});

test('support metrics only count tickets past the 36 h window as SLA misses', () => {
  const now = new Date('2026-11-10T00:00:00Z');
  const at = (hoursAgo: number) => new Date(now.getTime() - hoursAgo * 3_600_000);
  const base = { outboundCount: 0, assigned: false, resolvedAt: null };
  const metrics = computeSupportMetrics(
    [
      { ...base, status: 'RESOLVED', createdAt: at(100), firstResponseAt: at(98), resolvedAt: at(98), outboundCount: 1 },
      { ...base, status: 'OPEN', createdAt: at(50), firstResponseAt: null },
      { ...base, status: 'OPEN', createdAt: at(2), firstResponseAt: null },
    ],
    now,
  );
  assert.equal(metrics.open, 2);
  assert.equal(metrics.unassigned, 2);
  assert.equal(metrics.overdue, 1);
  assert.equal(metrics.respondedWithinSla, 50);
  assert.equal(metrics.resolvedWithinSla, 50);
  assert.equal(metrics.firstContactResolved, 1);
  assert.equal(metrics.medianFirstResponseHours, 2);
});

test('support list filters are bounded and validated', () => {
  assert.equal(parseSupportListQuery({ pageSize: '500' }), null);
  assert.equal(parseSupportListQuery({ status: 'DONE' }), null);
  assert.deepEqual(parseSupportListQuery({ status: 'OPEN', search: ' GF-1 ' }), {
    page: 1,
    pageSize: 20,
    status: 'OPEN',
    contactMethod: null,
    type: null,
    search: 'GF-1',
    assigned: null,
    archived: false,
  });
  assert.equal(parseSupportListQuery({ archived: 'true' })?.archived, true);
  assert.equal(parseSupportListQuery({ assigned: 'me' })?.assigned, 'me');
  assert.equal(parseSupportListQuery({ assigned: 'x' }), null);
});

test('requester history tells first contact from returning customers', () => {
  const now = new Date('2026-05-01T10:00:00Z');
  const first = summarizeRequesterHistory([], { createdAt: now });
  assert.equal(first.isFirstContact, true);
  assert.equal(first.totalCount, 1);
  const returning = summarizeRequesterHistory(
    [
      {
        id: 1,
        ticketNumber: 'A',
        status: 'OPEN',
        type: 'PROBLEM',
        title: null,
        createdAt: new Date('2026-04-01T10:00:00Z'),
      },
    ],
    { createdAt: now },
  );
  assert.equal(returning.isFirstContact, false);
  assert.equal(returning.previousCount, 1);
  assert.equal(returning.openCount, 1);
});

test('support replies need a channel while notes never keep one', () => {
  assert.equal(parseSupportMessage({ direction: 'OUTBOUND', body: 'Olá' }), null);
  assert.deepEqual(
    parseSupportMessage({ direction: 'NOTE', channel: 'EMAIL', body: 'Interno' }),
    { direction: 'NOTE', channel: null, body: 'Interno' },
  );
});

test('inbound email is matched to a ticket by subject', () => {
  const parsed = parseInboundEmail({
    Subject: 'Re: [GymFlow GF-SUP-20261126-ABCDEF1234] Ajuda',
    MessageId: '<m1@x>',
    From: { Address: 'Ana@Mail.com' },
    RawTextBody: ' Obrigada ',
  });
  assert.deepEqual(parsed, {
    externalId: '<m1@x>',
    ticketNumber: 'GF-SUP-20261126-ABCDEF1234',
    from: 'ana@mail.com',
    body: 'Obrigada',
  });
  assert.equal(parseInboundEmail({ Subject: 'Sem ticket', MessageId: 'a', RawTextBody: 'x' }), null);
  assert.deepEqual(
    parseSupportMessage({ direction: 'INBOUND', channel: 'WHATSAPP', body: 'Ok' }),
    { direction: 'INBOUND', channel: 'WHATSAPP', body: 'Ok' },
  );
});

test('reply templates only replace known variables', () => {
  assert.equal(
    renderSupportTemplate('Olá {{ nome }}, {{ticket}} {{outro}}', {
      nome: 'Ana',
      ticket: 'GF-1',
    }),
    'Olá Ana, GF-1 {{outro}}',
  );
});
