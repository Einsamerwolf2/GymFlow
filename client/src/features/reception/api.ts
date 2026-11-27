declare global {
  interface Window {
    gymflowDesktop?: {
      mode: string;
      apiPort: number;
      getInstallationCredentials: () => Promise<{
        installationId: string;
        token: string;
      }>;
    };
  }
}

export type PaymentMethod =
  | 'CASH'
  | 'POS'
  | 'MPESA'
  | 'EMOLA'
  | 'BANK_TRANSFER';

export type MemberStatus =
  | 'ACTIVE'
  | 'EXPIRING'
  | 'GRACE'
  | 'CANCELLED'
  | 'SUSPENDED'
  | 'EXPIRED'
  | 'UNPAID'
  | 'UPCOMING';

export type MemberFilter =
  | 'ALL'
  | 'PAID'
  | 'UNPAID'
  | 'ACTIVE'
  | 'EXPIRING'
  | 'GRACE'
  | 'CANCELLED'
  | 'SUSPENDED'
  | 'EXPIRED'
  | 'UPCOMING'
  | 'NO_MEMBERSHIP'
  | 'PROMOTIONAL';

export interface MembershipSummary {
  id: number;
  planName: string | null;
  months: number;
  price: string;
  paidAmount: string;
  startDate: string;
  endDate: string;
  status: MemberStatus;
  accessAllowed: boolean;
  isPromotional: boolean;
}

export interface Member {
  id: number;
  memberCode: string;
  name: string;
  email: string | null;
  phone: string | null;
  gender: 'MALE' | 'FEMALE';
  birthDate: string | null;
  address?: string | null;
  emergencyContact?: string | null;
  emergencyPhone?: string | null;
  profileImage?: string | null;
  membership: MembershipSummary | null;
}

export interface ReceptionAlert {
  member: Pick<Member, 'id' | 'memberCode' | 'name' | 'phone'>;
  membership: MembershipSummary;
  daysUntilEnd: number;
}

export interface ReceptionDashboard {
  date: string;
  members: number;
  present: number;
  expiring: number;
  inGrace: number;
  alerts: ReceptionAlert[];
  revenueToday?: string;
}

export interface OpenAttendance {
  id: number;
  checkIn: string;
  member: {
    id: number;
    name: string;
    phone: string | null;
    member: { id: number; memberCode: string } | null;
  };
}

export interface Payment {
  id: number;
  amount: string;
  method: PaymentMethod;
  status: string;
  isHistoricalImport: boolean;
  paidAt: string;
  receiptNumber: string | null;
  reference: string | null;
  member: { id: number; memberCode: string; name: string };
  receipt: PaymentReceipt | null;
}

export interface PaymentReceipt {
  gymName: string;
  receiptCode: string;
  customerName: string;
  customerCode: string | null;
  service: string;
  amount: string;
  paymentMethod: PaymentMethod;
  paidAt: string;
  externalReference: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  items: { name: string; quantity: number; amount: string }[];
}

export interface MembershipPlan {
  id: number;
  name: string;
  months: number;
  price: string;
  isActive: boolean;
  isPromotional: boolean;
}

export interface Product {
  id: number;
  sku: string | null;
  name: string;
  description: string | null;
  price: string;
  stockQuantity: number;
  isActive: boolean;
  updatedAt: string;
}

export interface ProductSale {
  id: number;
  total: string;
  status: 'PAID' | 'ON_ACCOUNT' | 'CANCELLED';
  paymentMethod: PaymentMethod | null;
  paidAt: string | null;
  dueAt: string | null;
  receiptNumber: string | null;
  createdAt: string;
  customerName: string | null;
  receipt: PaymentReceipt | null;
  member: { id: number; memberCode: string; name: string } | null;
  items: {
    id: number;
    productName: string;
    sku: string | null;
    unitPrice: string;
    quantity: number;
    lineTotal: string;
  }[];
}

export interface Gym {
  id: number;
  name: string;
  slug: string;
  createdAt: string;
}

export interface InstallationActivationCode {
  code: string;
  expiresAt: string;
}

export interface StaffAccount {
  id: number;
  gymId: number;
  username: string;
  email: string;
  role: 'SUPER_ADMIN' | 'SUPPORT_AGENT' | 'ADMIN' | 'RECEPTIONIST' | 'TRAINER' | 'MANAGER';
  isActive: boolean;
  mustChangeCredential: boolean;
  createdAt: string;
  gym?: { name: string; slug: string };
}

export interface SupportRequestInput {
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
  privacyConsent: true;
}

export interface SupportTicket {
  ticketNumber: string;
  status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';
  createdAt: string;
  minimumResponseHours: number;
}

export interface SupportRequest {
  id: number;
  ticketNumber: string;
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
  status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';
  createdAt: string;
  updatedAt: string;
  gym: { id: number; name: string; slug: string } | null;
  submittedBy: { id: number; username: string } | null;
  handledBy: { id: number; username: string } | null;
  assignedTo: { id: number; username: string } | null;
  source: { id: string; name: string } | null;
  sourceGymName: string | null;
  firstResponseAt: string | null;
}

export interface SupportFilters {
  page: number;
  status: string;
  contactMethod: string;
  type: string;
  search: string;
  assigned: string;
  archived: string;
}

export interface SupportRequestPage {
  requests: SupportRequest[];
  total: number;
  page: number;
  pageSize: number;
}

export interface SupportMessage {
  id: number;
  direction: 'INBOUND' | 'OUTBOUND' | 'NOTE';
  channel: 'EMAIL' | 'WHATSAPP' | null;
  body: string;
  createdAt: string;
  deliveryStatus?: 'PENDING' | 'SENT' | 'FAILED' | null;
  deliveryError?: string | null;
  author: { id: number; username: string } | null;
}

export interface SupportEvent {
  id: number;
  type: 'STATUS_CHANGED' | 'ASSIGNED';
  fromValue: string | null;
  toValue: string | null;
  createdAt: string;
  actor: { id: number; username: string } | null;
}

export interface SupportAgent {
  id: number;
  username: string;
  role: 'SUPER_ADMIN' | 'SUPPORT_AGENT';
}

export interface SupportRequesterSummary {
  isFirstContact: boolean;
  previousCount: number;
  totalCount: number;
  firstContactAt: string;
  lastContactAt: string | null;
  openCount: number;
  recent: {
    id: number;
    ticketNumber: string;
    status: string;
    type: string;
    title: string | null;
    createdAt: string;
  }[];
}

export interface SupportConversation {
  messages: SupportMessage[];
  requester: SupportRequesterSummary;
  archivedAt: string | null;
  emailDelivery: boolean;
  events: SupportEvent[];
  templates: { id: number; title: string; body: string }[];
}

export interface SupportTemplate {
  id: number;
  title: string;
  category: string | null;
  channel: 'EMAIL' | 'WHATSAPP' | null;
  body: string;
  active: boolean;
}

export interface MigrationRow {
  id: number;
  rowNumber: number;
  sourceCode: string | null;
  rawData: Record<string, unknown>;
  normalized: Record<string, unknown>;
  status: 'PENDING' | 'VALID' | 'ERROR' | 'DUPLICATE' | 'EXECUTED';
  errors: { code: string; message: string }[];
  entityId: number | null;
}

export interface MigrationBatch {
  id: number;
  entityType: 'MEMBERS' | 'MEMBERSHIPS';
  sourceName: string;
  status:
    | 'DRAFT'
    | 'VALIDATED'
    | 'READY'
    | 'EXECUTED'
    | 'FAILED'
    | 'ROLLED_BACK';
  totalRows: number;
  validRows: number;
  errorRows: number;
  duplicateRows: number;
  executedRows: number;
  executedAt: string | null;
  rolledBackAt: string | null;
  createdAt: string;
  rows?: MigrationRow[];
}

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code?: string;
  public readonly details?: Record<string, unknown>;

  constructor(
    message: string,
    status: number,
    code?: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function normalizeApiBaseUrl(value: string): string | null {
  try {
    const url = new URL(value.trim());
    if (
      (url.protocol !== 'http:' && url.protocol !== 'https:') ||
      !url.hostname ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    ) {
      return null;
    }
    const pathname = url.pathname.replace(/\/+$/, '');
    url.pathname = pathname.endsWith('/api')
      ? pathname
      : `${pathname}/api`.replace(/^\/api\/api$/, '/api');
    return url.toString().replace(/\/+$/, '');
  } catch {
    return null;
  }
}

export function apiBaseUrl(): string {
  const desktopMode = import.meta.env.VITE_GYMFLOW_CLIENT_MODE as
    | string
    | undefined;
  if (window.location.protocol === 'gymflow:' && desktopMode === 'management') {
    const savedAddress = localStorage.getItem('gymflow:api-url');
    const normalizedAddress = savedAddress
      ? normalizeApiBaseUrl(savedAddress)
      : null;
    if (normalizedAddress) {
      return normalizedAddress;
    }
    throw new Error(
      'Configure the GymFlow server address on this management computer.',
    );
  }

  if (window.location.protocol === 'gymflow:' && desktopMode === 'reception') {
    const port = window.gymflowDesktop?.apiPort;
    if (!port || !Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error('The local GymFlow API port configuration is invalid.');
    }
    return `http://127.0.0.1:${port}/api`;
  }

  const configured = import.meta.env.VITE_API_URL as string | undefined;
  if (configured) {
    const normalizedAddress = normalizeApiBaseUrl(configured);
    if (!normalizedAddress) {
      throw new Error('VITE_API_URL must be a valid HTTP(S) API address.');
    }
    return normalizedAddress;
  }
  if (window.location.protocol === 'gymflow:') {
    throw new Error('VITE_API_URL must be configured for the GymFlow app.');
  }
  return `${window.location.protocol}//${window.location.hostname}:3000/api`;
}

function accessToken(): string {
  const token = sessionStorage.getItem('accessToken');
  if (!token) {
    throw new Error('Your session has expired. Sign in again.');
  }
  return token;
}

async function responseJson<T>(response: Response): Promise<T> {
  let result: unknown;
  try {
    result = await response.json();
  } catch {
    throw new Error('GymFlow API returned an invalid response.');
  }
  if (!response.ok) {
    const record =
      typeof result === 'object' && result !== null
        ? (result as Record<string, unknown>)
        : {};
    throw new ApiClientError(
      typeof record.error === 'string' ? record.error : 'The request failed.',
      response.status,
      typeof record.code === 'string' ? record.code : undefined,
      record,
    );
  }
  return result as T;
}

async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers = new Headers(init.headers);
    if (window.gymflowDesktop) {
      const credentials =
        await window.gymflowDesktop.getInstallationCredentials();
      headers.set('X-GymFlow-Client', 'desktop');
      headers.set(
        'X-GymFlow-Installation-Id',
        credentials.installationId,
      );
      headers.set('X-GymFlow-Installation-Secret', credentials.token);
    }
    return await fetch(input, {
      ...init,
      headers,
      signal: controller.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new Error('GymFlow local server did not respond in time.');
    }
    throw error;
  } finally {
    window.clearTimeout(timeout);
  }
}

async function apiGet<T>(path: string): Promise<T> {
  const response = await fetchWithTimeout(
    `${apiBaseUrl()}${path}`,
    { headers: { Authorization: `Bearer ${accessToken()}` } },
    10_000,
  );
  return responseJson<T>(response);
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(stableJson).join(',')}]`;
  }
  if (typeof value === 'object' && value !== null) {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

async function requestSignature(value: unknown): Promise<string> {
  const payload = new TextEncoder().encode(stableJson(value));
  if (window.crypto.subtle) {
    const digest = await window.crypto.subtle.digest('SHA-256', payload);
    return Array.from(new Uint8Array(digest), (byte) =>
      byte.toString(16).padStart(2, '0'),
    ).join('');
  }

  let hash = 0xcbf29ce484222325n;
  for (const byte of payload) {
    hash ^= BigInt(byte);
    hash = BigInt.asUintN(64, hash * 0x100000001b3n);
  }
  return hash.toString(16);
}

function newIdempotencyKey(): string {
  const bytes = new Uint8Array(16);
  window.crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

async function idempotentPost<T>(
  path: string,
  operation: string,
  scope: string,
  body: unknown,
  allowAnonymous = false,
): Promise<T> {
  const storageKey = `gymflow:pending:${operation}:${scope}`;
  const signature = await requestSignature(body);
  const stored = sessionStorage.getItem(storageKey);
  let key = '';
  if (stored) {
    try {
      const pending: unknown = JSON.parse(stored);
      if (
        typeof pending === 'object' &&
        pending !== null &&
        'signature' in pending &&
        pending.signature === signature &&
        'key' in pending &&
        typeof pending.key === 'string' &&
        'expiresAt' in pending &&
        typeof pending.expiresAt === 'number' &&
        pending.expiresAt > Date.now()
      ) {
        key = pending.key;
      } else {
        sessionStorage.removeItem(storageKey);
      }
    } catch {
      sessionStorage.removeItem(storageKey);
    }
  }
  if (!key) {
    key = newIdempotencyKey();
    sessionStorage.setItem(
      storageKey,
      JSON.stringify({
        key,
        signature,
        expiresAt: Date.now() + 29 * 24 * 60 * 60 * 1000,
      }),
    );
  }

  const token = allowAnonymous
    ? sessionStorage.getItem('accessToken')
    : accessToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'Idempotency-Key': key,
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const response = await fetchWithTimeout(
    `${apiBaseUrl()}${path}`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    },
    20_000,
  );
  const result = await responseJson<T>(response);
  sessionStorage.removeItem(storageKey);
  return result;
}

async function apiMutation<T>(
  path: string,
  method: 'POST' | 'PATCH',
  body: unknown,
): Promise<T> {
  const response = await fetchWithTimeout(
    `${apiBaseUrl()}${path}`,
    {
      method,
      headers: {
        Authorization: `Bearer ${accessToken()}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    },
    20_000,
  );
  return responseJson<T>(response);
}

export async function createSupportRequest(
  input: SupportRequestInput,
): Promise<{ ticket: SupportTicket }> {
  return idempotentPost(
    '/support/requests',
    'support:create',
    'support:create',
    input,
    true,
  );
}

export async function fetchGyms(): Promise<Gym[]> {
  const result = await apiGet<{ gyms: Gym[] }>('/gyms');
  return result.gyms;
}

export async function createGym(input: {
  name: string;
  slug: string;
}): Promise<Gym> {
  const result = await apiMutation<{ gym: Gym }>('/gyms', 'POST', input);
  return result.gym;
}

export async function createInstallationActivationCode(
  input: { gymId: number; installationId: string },
): Promise<InstallationActivationCode> {
  return apiMutation<InstallationActivationCode>(
    '/installations/activation-codes',
    'POST',
    input,
  );
}

export async function getInstallationActivationStatus(): Promise<boolean> {
  const response = await fetchWithTimeout(
    `${apiBaseUrl()}/installations/status`,
    {},
    10_000,
  );
  const result = await responseJson<{ active: boolean }>(response);
  if (typeof result.active !== 'boolean') {
    throw new Error('GymFlow API returned an invalid activation status.');
  }
  return result.active;
}

export async function activateInstallation(code: string): Promise<void> {
  const response = await fetchWithTimeout(
    `${apiBaseUrl()}/installations/activate`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    },
    20_000,
  );
  const result = await responseJson<{ active: boolean }>(response);
  if (result.active !== true) {
    throw new Error('The GymFlow installation was not activated.');
  }
}

export async function fetchAccounts(gymId?: number): Promise<StaffAccount[]> {
  const params = gymId ? `?gymId=${gymId}` : '';
  const result = await apiGet<{ accounts: StaffAccount[] }>(
    `/accounts${params}`,
  );
  return result.accounts;
}

export async function createAccount(input: {
  username: string;
  email: string;
  role: StaffAccount['role'];
  gymId?: number;
  pin?: string;
  password?: string;
}): Promise<StaffAccount> {
  const result = await apiMutation<{ account: StaffAccount }>(
    '/accounts',
    'POST',
    input,
  );
  return result.account;
}

export async function setAccountActive(
  id: number,
  isActive: boolean,
): Promise<StaffAccount> {
  const result = await apiMutation<{ account: StaffAccount }>(
    `/accounts/${id}/status`,
    'PATCH',
    { isActive },
  );
  return result.account;
}

export async function recoverAccount(id: number): Promise<{
  account: Pick<StaffAccount, 'id' | 'username' | 'role'>;
  temporaryCredential: string;
  expiresAt: string;
  mustChangeOnLogin: true;
}> {
  const response = await fetchWithTimeout(
    `${apiBaseUrl()}/accounts/${id}/recovery`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken()}` },
    },
    20_000,
  );
  return responseJson(response);
}

export interface LockedAccount {
  id: number;
  gymId: number;
  username: string;
  role: StaffAccount['role'];
  gym: { name: string };
}

export async function fetchLockedAccounts(): Promise<LockedAccount[]> {
  const result = await apiGet<{ accounts: LockedAccount[] }>('/accounts/locked');
  return result.accounts;
}

export async function unlockAccount(id: number): Promise<void> {
  await apiMutation<{ status: string }>(`/accounts/${id}/unlock`, 'POST', {});
}

export async function fetchSupportRequests(
  filters: SupportFilters,
): Promise<SupportRequestPage> {
  const params = new URLSearchParams({
    page: String(filters.page),
    pageSize: '20',
  });
  for (const key of [
    'status',
    'contactMethod',
    'type',
    'search',
    'assigned',
    'archived',
  ] as const) {
    const value = filters[key].trim();
    if (value) {
      params.set(key, value);
    }
  }
  return apiGet<SupportRequestPage>(`/support/requests?${params.toString()}`);
}

export async function archiveSupportRequest(
  id: number,
  archived: boolean,
): Promise<void> {
  await apiMutation(`/support/requests/${id}/archive`, 'PATCH', { archived });
}

export interface PlatformOverview {
  gyms: {
    id: number;
    name: string;
    slug: string;
    members: number;
    activeMemberships: number;
    revenueLast30Days: string;
    activeStaff: number;
    openTickets: number;
  }[];
  support: {
    open: number;
    unassigned: number;
    overdue: number;
    failedEmails: number;
    slaHours: number;
  };
  sources: {
    id: string;
    name: string;
    lastSeenAt: string | null;
    stale: boolean;
  }[];
}

export async function fetchPlatformOverview(): Promise<PlatformOverview> {
  return apiGet<PlatformOverview>('/gyms/overview');
}

export async function fetchSupportConversation(
  id: number,
): Promise<SupportConversation> {
  return apiGet<SupportConversation>(`/support/requests/${id}`);
}

export async function sendSupportMessage(
  id: number,
  input: {
    direction: 'OUTBOUND' | 'NOTE' | 'INBOUND';
    channel: SupportRequest['contactMethod'] | null;
    body: string;
  },
): Promise<SupportMessage> {
  const result = await apiMutation<{ message: SupportMessage }>(
    `/support/requests/${id}/messages`,
    'POST',
    input,
  );
  return result.message;
}

export async function retrySupportEmail(
  id: number,
  messageId: number,
): Promise<SupportMessage> {
  const result = await apiMutation<{ message: SupportMessage }>(
    `/support/requests/${id}/messages/${messageId}/retry`,
    'POST',
    {},
  );
  return result.message;
}

export interface SupportSource {
  id: string;
  name: string;
  revokedAt: string | null;
  lastSeenAt: string | null;
  createdAt: string;
}

export async function fetchSupportSources(): Promise<SupportSource[]> {
  const result = await apiGet<{ sources: SupportSource[] }>(
    '/support/sources',
  );
  return result.sources;
}

export async function createSupportSource(
  name: string,
): Promise<{ id: string; name: string; key: string }> {
  const result = await apiMutation<{
    source: { id: string; name: string; key: string };
  }>('/support/sources', 'POST', { name });
  return result.source;
}

export async function revokeSupportSource(id: string): Promise<void> {
  await apiMutation(`/support/sources/${id}/revoke`, 'POST', {});
}

export interface SupportMetrics {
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
}

export async function fetchSupportMetrics(
  days: number,
): Promise<SupportMetrics> {
  const result = await apiGet<{ metrics: SupportMetrics }>(
    `/support/metrics?days=${days}`,
  );
  return result.metrics;
}

export async function fetchSupportAgents(): Promise<SupportAgent[]> {
  const result = await apiGet<{ agents: SupportAgent[] }>('/support/agents');
  return result.agents;
}

export async function assignSupportRequest(
  id: number,
  accountId: number | null,
): Promise<void> {
  await apiMutation(`/support/requests/${id}/assignee`, 'PATCH', { accountId });
}

export async function fetchSupportTemplates(): Promise<SupportTemplate[]> {
  const result = await apiGet<{ templates: SupportTemplate[] }>(
    '/support/templates',
  );
  return result.templates;
}

export async function saveSupportTemplate(
  input: Omit<SupportTemplate, 'id'> & { id?: number },
): Promise<void> {
  const { id, ...body } = input;
  await apiMutation(
    id ? `/support/templates/${id}` : '/support/templates',
    id ? 'PATCH' : 'POST',
    body,
  );
}

export async function fetchMigrationBatches(): Promise<MigrationBatch[]> {
  const result = await apiGet<{ batches: MigrationBatch[] }>('/migrations/batches');
  return result.batches;
}

export async function createMigrationBatch(input: {
  sourceName: string;
  entityType: MigrationBatch['entityType'];
  rows: Record<string, unknown>[];
}): Promise<{ id: number; status: MigrationBatch['status']; totalRows: number }> {
  const result = await apiMutation<{ batch: { id: number; status: MigrationBatch['status']; totalRows: number } }>(
    '/migrations/batches',
    'POST',
    input,
  );
  return result.batch;
}

export async function validateMigrationBatch(id: number): Promise<MigrationBatch> {
  const result = await apiMutation<{ batch: MigrationBatch }>(
    `/migrations/batches/${id}/validate`,
    'POST',
    {},
  );
  return result.batch;
}

export async function executeMigrationBatch(id: number): Promise<MigrationBatch> {
  const result = await apiMutation<{ batch: MigrationBatch }>(
    `/migrations/batches/${id}/execute`,
    'POST',
    {},
  );
  return result.batch;
}

export async function rollbackMigrationBatch(id: number): Promise<MigrationBatch> {
  const result = await apiMutation<{ batch: MigrationBatch }>(
    `/migrations/batches/${id}/rollback`,
    'POST',
    {},
  );
  return result.batch;
}

export async function updateSupportRequestStatus(
  id: number,
  status: SupportRequest['status'],
): Promise<void> {
  await apiMutation(`/support/requests/${id}/status`, 'PATCH', { status });
}

export async function fetchMembers(
  search = '',
  page = 1,
  membershipStatus: MemberFilter = 'ALL',
): Promise<{
  members: Member[];
  page: number;
  pageSize: number;
  total: number;
}> {
  const params = new URLSearchParams({
    page: String(page),
    membershipStatus,
  });
  if (search) {
    params.set('search', search);
  }
  return apiGet(`/members?${params.toString()}`);
}

export async function createMember(input: {
  name: string;
  gender: 'MALE' | 'FEMALE';
  email?: string;
  phone?: string;
  birthDate?: string;
  address?: string;
  emergencyContact?: string;
  emergencyPhone?: string;
  privacyConsent: true;
}): Promise<{ member: Pick<Member, 'id' | 'memberCode' | 'name'> }> {
  return idempotentPost('/members', 'member:create', 'member:create', input);
}

export async function updateMember(
  id: number,
  input: Partial<Member>,
): Promise<{ member: Partial<Member> }> {
  const response = await fetchWithTimeout(
    `${apiBaseUrl()}/members/${id}`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${accessToken()}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(input),
    },
    20_000,
  );
  return responseJson(response);
}

export async function sellMembership(
  memberId: number,
  input: {
    planId: number;
    method: PaymentMethod;
    receiptNumber?: string;
    reference?: string;
    notes?: string;
  },
): Promise<{
  membership: MembershipSummary;
  payment: Pick<
    Payment,
    | 'id'
    | 'amount'
    | 'method'
    | 'status'
    | 'paidAt'
    | 'receiptNumber'
    | 'reference'
  >;
  receipt: PaymentReceipt;
}> {
  return idempotentPost(
    `/members/${memberId}/memberships`,
    'membership:sell',
    `membership:sell:${memberId}`,
    input,
  );
}

export async function fetchMembershipPlans(): Promise<MembershipPlan[]> {
  const result = await apiGet<{ plans: MembershipPlan[] }>('/membership-plans');
  return result.plans;
}

export async function fetchProducts(): Promise<Product[]> {
  const result = await apiGet<{ products: Product[] }>('/products');
  return result.products;
}

export async function createProduct(input: {
  sku?: string;
  name: string;
  description?: string;
  price: string;
  stockQuantity: number;
}): Promise<Product> {
  const result = await idempotentPost<{ product: Product }>(
    '/products',
    'product:create',
    'product:create',
    input,
  );
  return result.product;
}

export async function updateProduct(
  id: number,
  fields: Partial<
    Pick<
      Product,
      'sku' | 'name' | 'description' | 'price' | 'stockQuantity' | 'isActive'
    >
  >,
): Promise<Product> {
  const response = await fetchWithTimeout(
    `${apiBaseUrl()}/products/${id}`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${accessToken()}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(fields),
    },
    20_000,
  );
  const result = await responseJson<{ product: Product }>(response);
  return result.product;
}

export async function createProductSale(input: {
  mode: 'PAY_NOW' | 'ON_ACCOUNT';
  memberId?: number;
  customerName?: string;
  items: { productId: number; quantity: number }[];
  method?: PaymentMethod;
  receiptNumber?: string;
  notes?: string;
}): Promise<ProductSale> {
  const result = await idempotentPost<{ sale: ProductSale }>(
    '/product-sales',
    'product-sale:create',
    'product-sale:create',
    input,
  );
  return result.sale;
}

export async function fetchOpenProductCharges(
  memberId: number,
): Promise<ProductSale[]> {
  const result = await apiGet<{ charges: ProductSale[] }>(
    `/product-sales/accounts/${memberId}`,
  );
  return result.charges;
}

export async function settleProductCharge(
  saleId: number,
  input: { method: PaymentMethod; receiptNumber?: string },
): Promise<ProductSale> {
  const result = await idempotentPost<{ sale: ProductSale }>(
    `/product-sales/${saleId}/settle`,
    'product-sale:settle',
    `product-sale:settle:${saleId}`,
    input,
  );
  return result.sale;
}

export interface ListPage<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

export async function fetchProductSales(page = 1): Promise<ListPage<ProductSale>> {
  const result = await apiGet<{
    sales: ProductSale[];
    page: number;
    pageSize: number;
    total: number;
  }>(`/product-sales?page=${page}`);
  return { ...result, items: result.sales };
}

export async function createMembershipPlan(input: {
  name: string;
  months: number;
  price: string;
  isPromotional?: boolean;
}): Promise<MembershipPlan> {
  const result = await fetchWithTimeout(
    `${apiBaseUrl()}/membership-plans`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken()}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(input),
    },
    20_000,
  );
  const response = await responseJson<{ plan: MembershipPlan }>(result);
  return response.plan;
}

export async function updateMembershipPlan(
  id: number,
  fields: Partial<
    Pick<
      MembershipPlan,
      'name' | 'months' | 'price' | 'isActive' | 'isPromotional'
    >
  >,
): Promise<MembershipPlan> {
  const response = await fetchWithTimeout(
    `${apiBaseUrl()}/membership-plans/${id}`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${accessToken()}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(fields),
    },
    20_000,
  );
  const result = await responseJson<{ plan: MembershipPlan }>(response);
  return result.plan;
}

export async function cancelMembership(id: number): Promise<void> {
  const response = await fetchWithTimeout(
    `${apiBaseUrl()}/members/memberships/${id}/cancel`,
    {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${accessToken()}` },
    },
    20_000,
  );
  await responseJson(response);
}

export async function fetchOpenAttendance(
  search = '',
): Promise<OpenAttendance[]> {
  const query = search ? `?search=${encodeURIComponent(search)}` : '';
  const result = await apiGet<{ attendances: OpenAttendance[] }>(
    `/attendance/open${query}`,
  );
  return result.attendances;
}

export async function checkIn(memberCode: string): Promise<{
  attendance: { id: number; member: { name: string; memberCode: string } };
}> {
  const body = { memberCode: memberCode.trim().toUpperCase() };
  return idempotentPost(
    '/attendance/check-in',
    'attendance:check-in',
    'attendance:check-in',
    body,
  );
}

export async function checkOut(attendanceId: number): Promise<{
  attendance: { id: number; durationMinutes: number };
}> {
  return idempotentPost(
    `/attendance/${attendanceId}/check-out`,
    'attendance:check-out',
    `attendance:check-out:${attendanceId}`,
    {},
  );
}

export async function fetchReceptionDashboard(): Promise<ReceptionDashboard> {
  return apiGet('/dashboard/reception');
}

export async function fetchPayments(
  search = '',
  page = 1,
): Promise<ListPage<Payment>> {
  const params = new URLSearchParams({ page: String(page) });
  if (search) {
    params.set('search', search);
  }
  const result = await apiGet<{
    payments: Payment[];
    page: number;
    pageSize: number;
    total: number;
  }>(`/payments?${params.toString()}`);
  return { ...result, items: result.payments };
}

export async function checkServerReady(): Promise<boolean> {
  const response = await fetchWithTimeout(
    `${apiBaseUrl().replace(/\/api$/, '')}/health/ready`,
    {},
    3_000,
  );
  if (!response.ok) {
    throw new Error('GymFlow local server is unavailable.');
  }
  return true;
}
