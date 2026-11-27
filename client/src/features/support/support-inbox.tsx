import { useState, type FormEvent } from 'react';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { LifeBuoy } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import useUser from '@/features/auth/useUser';
import {
  assignSupportRequest,
  createSupportSource,
  fetchSupportSources,
  revokeSupportSource,
  fetchSupportAgents,
  fetchSupportConversation,
  archiveSupportRequest,
  type SupportRequesterSummary,
  fetchSupportMetrics,
  fetchSupportRequests,
  fetchSupportTemplates,
  retrySupportEmail,
  saveSupportTemplate,
  sendSupportMessage,
  updateSupportRequestStatus,
  type SupportAgent,
  type SupportEvent,
  type SupportFilters,
  type SupportRequest,
  type SupportTemplate,
} from '@/features/reception/api';

const statuses: SupportRequest['status'][] = [
  'OPEN',
  'IN_PROGRESS',
  'RESOLVED',
  'CLOSED',
];
const selectClass =
  'border-input bg-background h-9 rounded-md border px-2 text-sm';
const textAreaClass =
  'border-input bg-background min-h-24 w-full rounded-md border px-3 py-2 text-sm';

function statusLabel(status: SupportRequest['status']): string {
  return {
    OPEN: 'Novo',
    IN_PROGRESS: 'Em análise',
    RESOLVED: 'Resolvido',
    CLOSED: 'Fechado',
  }[status];
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('pt-MZ', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

function eventText(
  event: SupportEvent,
  agents: SupportAgent[] | undefined,
): string {
  const agentName = (value: string | null) =>
    value === null
      ? 'ninguém'
      : (agents?.find((agent) => agent.id === Number(value))?.username ??
        `#${value}`);
  const actor = event.actor?.username ?? 'Sistema';
  return event.type === 'ASSIGNED'
    ? `${actor} atribuiu a ${agentName(event.toValue)} (antes: ${agentName(event.fromValue)})`
    : `${actor} alterou o estado para ${statusLabel(event.toValue as SupportRequest['status'])}`;
}

function RequesterPanel({ summary }: { summary: SupportRequesterSummary }) {
  return (
    <div className="bg-muted/40 grid gap-1 rounded-md border p-3 text-sm">
      <p className="font-medium">
        {summary.isFirstContact
          ? 'Primeiro contacto deste cliente'
          : `Cliente recorrente · ${summary.previousCount} contacto(s) anterior(es)`}
      </p>
      <p className="text-muted-foreground text-xs">
        Total de pedidos: {summary.totalCount} · Em aberto (outros):{' '}
        {summary.openCount} · Primeiro contacto:{' '}
        {formatDate(summary.firstContactAt)}
        {summary.lastContactAt
          ? ` · Último anterior: ${formatDate(summary.lastContactAt)}`
          : ''}
      </p>
      {summary.recent.length > 0 && (
        <ul className="text-xs">
          {summary.recent.map((item) => (
            <li key={item.id}>
              <span className="font-mono">{item.ticketNumber}</span> ·{' '}
              {statusLabel(item.status as SupportRequest['status'])} ·{' '}
              {formatDate(item.createdAt)}
              {item.title ? ` · ${item.title}` : ''}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Conversation({
  request,
  agents,
}: {
  request: SupportRequest;
  agents: SupportAgent[] | undefined;
}) {
  const queryClient = useQueryClient();
  const [body, setBody] = useState('');
  const queryKey = ['management', 'support-conversation', request.id];
  const conversation = useQuery({
    queryKey,
    queryFn: () => fetchSupportConversation(request.id),
  });
  const sendMutation = useMutation({
    mutationFn: (direction: 'OUTBOUND' | 'NOTE' | 'INBOUND') =>
      sendSupportMessage(request.id, {
        direction,
        channel: direction === 'NOTE' ? null : request.contactMethod,
        body,
      }),
    onSuccess: async (message, direction) => {
      if (direction === 'OUTBOUND') {
        if (request.contactMethod === 'EMAIL' && conversation.data?.emailDelivery) {
          if (message.deliveryStatus === 'SENT') {
            toast.success('Email enviado.');
          } else {
            toast.error(
              'O email não foi enviado. Use "Reenviar" na conversa.',
            );
          }
        } else if (request.contactMethod === 'EMAIL') {
          window.open(
            `mailto:${request.requesterEmail}?subject=${encodeURIComponent(`[GymFlow ${request.ticketNumber}]`)}&body=${encodeURIComponent(body)}`,
          );
        } else if (request.requesterPhone) {
          window.open(
            `https://wa.me/${request.requesterPhone.replace(/\D/g, '')}?text=${encodeURIComponent(body)}`,
            '_blank',
            'noopener',
          );
        } else {
          await navigator.clipboard
            ?.writeText(body)
            .catch(() => undefined);
          toast.info(
            'Resposta registada e copiada. Envie-a manualmente pelo WhatsApp.',
          );
        }
      }
      setBody('');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey }),
        queryClient.invalidateQueries({
          queryKey: ['management', 'support-requests'],
        }),
      ]);
    },
    onError: (error) =>
      toast.error(errorMessage(error, 'Não foi possível guardar a mensagem.')),
  });

  const retryMutation = useMutation({
    mutationFn: (messageId: number) => retrySupportEmail(request.id, messageId),
    onSuccess: async (message) => {
      if (message.deliveryStatus === 'SENT') toast.success('Email enviado.');
      else toast.error('O email continua a falhar.');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey }),
        queryClient.invalidateQueries({
          queryKey: ['management', 'support-requests'],
        }),
      ]);
    },
    onError: (error) =>
      toast.error(errorMessage(error, 'Não foi possível reenviar.')),
  });

  return (
    <div className="grid gap-3 border-t pt-3">
      {conversation.data && (
        <RequesterPanel summary={conversation.data.requester} />
      )}
      {conversation.isPending && <p className="text-sm">A carregar...</p>}
      {conversation.isError && (
        <p className="text-destructive text-sm">
          {errorMessage(conversation.error, 'Não foi possível carregar.')}
        </p>
      )}
      {conversation.data?.messages.map((message) => (
        <div
          className={`rounded-md p-3 text-sm ${message.direction === 'NOTE' ? 'bg-amber-500/10' : 'bg-muted'}`}
          key={message.id}
        >
          <p className="text-muted-foreground mb-1 text-xs">
            {message.direction === 'NOTE'
              ? 'Nota interna'
              : message.direction === 'OUTBOUND'
                ? 'Resposta registada'
                : message.channel === 'WHATSAPP'
                  ? 'Cliente (WhatsApp)'
                  : 'Cliente'}
            {message.deliveryStatus === 'SENT' && ' · enviada por email'}
            {message.deliveryStatus === 'PENDING' && ' · a enviar'}
            {message.deliveryStatus === 'FAILED' && ' · falhou o envio'}
            {message.author ? ` · ${message.author.username}` : ''} ·{' '}
            {formatDate(message.createdAt)}
          </p>
          <p className="whitespace-pre-wrap">{message.body}</p>
          {message.deliveryStatus === 'FAILED' && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Button
                disabled={retryMutation.isPending}
                onClick={() => retryMutation.mutate(message.id)}
                size="sm"
                type="button"
                variant="outline"
              >
                Reenviar
              </Button>
              {message.deliveryError && (
                <span className="text-destructive text-xs">
                  {message.deliveryError}
                </span>
              )}
            </div>
          )}
        </div>
      ))}
      {!!conversation.data?.events.length && (
        <ul className="text-muted-foreground grid gap-1 border-l pl-3 text-xs">
          {conversation.data.events.map((event) => (
            <li key={event.id}>
              {formatDate(event.createdAt)} · {eventText(event, agents)}
            </li>
          ))}
        </ul>
      )}
      <div className="grid gap-2">
        <select
          aria-label="Resposta padrão"
          className={selectClass}
          disabled={!conversation.data?.templates.length}
          onChange={(event) => {
            const template = conversation.data?.templates.find(
              (item) => item.id === Number(event.target.value),
            );
            if (template) setBody(template.body);
            event.target.value = '';
          }}
          value=""
        >
          <option value="">Inserir resposta padrão...</option>
          {conversation.data?.templates.map((template) => (
            <option key={template.id} value={template.id}>
              {template.title}
            </option>
          ))}
        </select>
        <textarea
          aria-label="Mensagem"
          className={textAreaClass}
          maxLength={3000}
          onChange={(event) => setBody(event.target.value)}
          value={body}
        />
        <div className="flex flex-wrap gap-2">
          <Button
            disabled={!body.trim() || sendMutation.isPending}
            onClick={() => sendMutation.mutate('OUTBOUND')}
            size="sm"
            type="button"
          >
            {request.contactMethod === 'EMAIL'
              ? conversation.data?.emailDelivery
                ? 'Enviar email'
                : 'Registar e abrir email'
              : request.requesterPhone
                ? 'Registar e abrir WhatsApp'
                : 'Registar e copiar para WhatsApp'}
          </Button>
          <Button
            disabled={!body.trim() || sendMutation.isPending}
            onClick={() => sendMutation.mutate('NOTE')}
            size="sm"
            type="button"
            variant="outline"
          >
            Guardar nota interna
          </Button>
          <Button
            disabled={!body.trim() || sendMutation.isPending}
            onClick={() => sendMutation.mutate('INBOUND')}
            size="sm"
            type="button"
            variant="outline"
          >
            Registar resposta do cliente
          </Button>
        </div>
      </div>
    </div>
  );
}

function MetricsPanel() {
  const [days, setDays] = useState(30);
  const metrics = useQuery({
    queryKey: ['management', 'support-metrics', days],
    queryFn: () => fetchSupportMetrics(days),
    refetchInterval: 60_000,
  });
  const data = metrics.data;
  const percent = (value: number | null) => (value === null ? '—' : `${value}%`);
  const hoursText = (value: number | null) =>
    value === null ? '—' : `${value} h`;
  const cards: { label: string; value: string; alert?: boolean }[] = data
    ? [
        { label: 'Em aberto', value: String(data.open) },
        { label: 'Sem responsável', value: String(data.unassigned), alert: data.unassigned > 0 },
        { label: `Fora do prazo (${data.slaHours} h)`, value: String(data.overdue), alert: data.overdue > 0 },
        { label: 'Sem 1.ª resposta', value: String(data.awaitingFirstResponse) },
        { label: 'Respondidos no prazo', value: percent(data.respondedWithinSla) },
        { label: 'Resolvidos no prazo', value: percent(data.resolvedWithinSla) },
        { label: 'Resolvidos no 1.º contacto', value: String(data.firstContactResolved) },
        { label: 'Mediana 1.ª resposta', value: hoursText(data.medianFirstResponseHours) },
        { label: 'Mediana resolução', value: hoursText(data.medianResolutionHours) },
      ]
    : [];

  return (
    <div className="grid gap-2 rounded-lg border p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium">
          Métricas e SLA (meta: {data?.slaHours ?? 36} h)
        </p>
        <select
          aria-label="Período"
          className={selectClass}
          onChange={(event) => setDays(Number(event.target.value))}
          value={days}
        >
          <option value={7}>7 dias</option>
          <option value={30}>30 dias</option>
          <option value={90}>90 dias</option>
        </select>
      </div>
      {metrics.isError && (
        <p className="text-destructive text-sm">
          {errorMessage(metrics.error, 'Não foi possível carregar as métricas.')}
        </p>
      )}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {cards.map((card) => (
          <div
            className={`rounded-md p-3 ${card.alert ? 'bg-destructive/10' : 'bg-muted'}`}
            key={card.label}
          >
            <p className="text-muted-foreground text-xs">{card.label}</p>
            <p className="text-lg font-semibold">{card.value}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

function SourceManager() {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [created, setCreated] = useState<{
    id: string;
    name: string;
    key: string;
  } | null>(null);
  const sources = useQuery({
    queryKey: ['management', 'support-sources'],
    queryFn: fetchSupportSources,
  });
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: ['management', 'support-sources'] });
  const createMutation = useMutation({
    mutationFn: createSupportSource,
    onSuccess: async (source) => {
      setCreated(source);
      setName('');
      await refresh();
    },
    onError: (error) =>
      toast.error(errorMessage(error, 'Não foi possível criar a origem.')),
  });
  const revokeMutation = useMutation({
    mutationFn: revokeSupportSource,
    onSuccess: refresh,
    onError: (error) =>
      toast.error(errorMessage(error, 'Não foi possível revogar a origem.')),
  });

  return (
    <details className="rounded-lg border p-4">
      <summary className="cursor-pointer text-sm font-medium">
        Instalações ligadas a este servidor central
      </summary>
      <div className="mt-3 grid gap-3 text-sm">
        <p className="text-muted-foreground text-xs">
          Crie uma origem por instalação e copie os dados para o ficheiro .env
          dessa instalação (SUPPORT_HUB_URL, SUPPORT_HUB_SOURCE_ID,
          SUPPORT_HUB_KEY).
        </p>
        {created && (
          <pre className="bg-muted overflow-x-auto rounded-md p-3 text-xs">
            {`SUPPORT_HUB_SOURCE_ID=${created.id}\nSUPPORT_HUB_KEY=${created.key}\n# A chave só é mostrada agora.`}
          </pre>
        )}
        {sources.data?.map((source) => (
          <div
            className={`flex items-center justify-between gap-3 ${source.revokedAt ? 'opacity-50' : ''}`}
            key={source.id}
          >
            <div>
              <p className="font-medium">{source.name}</p>
              <p className="text-muted-foreground text-xs">
                {source.revokedAt
                  ? 'Revogada'
                  : source.lastSeenAt
                    ? `Último contacto ${formatDate(source.lastSeenAt)}`
                    : 'Ainda sem contacto'}
              </p>
            </div>
            {!source.revokedAt && (
              <Button
                disabled={revokeMutation.isPending}
                onClick={() => revokeMutation.mutate(source.id)}
                size="sm"
                type="button"
                variant="outline"
              >
                Revogar
              </Button>
            )}
          </div>
        ))}
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            createMutation.mutate(name);
          }}
        >
          <Input
            maxLength={80}
            onChange={(event) => setName(event.target.value)}
            placeholder="Nome da instalação (ex.: Ginásio Matola)"
            required
            value={name}
          />
          <Button disabled={createMutation.isPending} size="sm" type="submit">
            Criar origem
          </Button>
        </form>
      </div>
    </details>
  );
}

function TemplateManager() {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const templates = useQuery({
    queryKey: ['management', 'support-templates'],
    queryFn: fetchSupportTemplates,
  });
  const saveMutation = useMutation({
    mutationFn: saveSupportTemplate,
    onSuccess: async () => {
      setTitle('');
      setBody('');
      await queryClient.invalidateQueries({
        queryKey: ['management', 'support-templates'],
      });
    },
    onError: (error) =>
      toast.error(errorMessage(error, 'Não foi possível guardar o modelo.')),
  });

  function create(event: FormEvent) {
    event.preventDefault();
    saveMutation.mutate({
      title,
      body,
      category: null,
      channel: null,
      active: true,
    });
  }

  function toggle(template: SupportTemplate) {
    saveMutation.mutate({ ...template, active: !template.active });
  }

  return (
    <details className="rounded-lg border p-4">
      <summary className="cursor-pointer text-sm font-medium">
        Respostas padrão
      </summary>
      <div className="mt-3 grid gap-3">
        <p className="text-muted-foreground text-xs">
          Use {'{{nome}}'} e {'{{ticket}}'} para preencher automaticamente.
        </p>
        {templates.data?.map((template) => (
          <div
            className="flex items-start justify-between gap-3 text-sm"
            key={template.id}
          >
            <div className={template.active ? '' : 'opacity-50'}>
              <p className="font-medium">{template.title}</p>
              <p className="text-muted-foreground whitespace-pre-wrap">
                {template.body}
              </p>
            </div>
            <Button
              disabled={saveMutation.isPending}
              onClick={() => toggle(template)}
              size="sm"
              type="button"
              variant="outline"
            >
              {template.active ? 'Desativar' : 'Ativar'}
            </Button>
          </div>
        ))}
        <form className="grid gap-2" onSubmit={create}>
          <Input
            maxLength={120}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Título do modelo"
            required
            value={title}
          />
          <textarea
            aria-label="Texto do modelo"
            className={textAreaClass}
            maxLength={3000}
            onChange={(event) => setBody(event.target.value)}
            placeholder="Texto da resposta"
            required
            value={body}
          />
          <Button
            className="w-fit"
            disabled={saveMutation.isPending}
            size="sm"
            type="submit"
          >
            Adicionar modelo
          </Button>
        </form>
      </div>
    </details>
  );
}

export function SupportInbox() {
  const queryClient = useQueryClient();
  const isSuperAdmin = useUser()?.role === 'SUPER_ADMIN';
  const [filters, setFilters] = useState<SupportFilters>({
    page: 1,
    status: '',
    contactMethod: '',
    type: '',
    search: '',
    assigned: '',
    archived: '',
  });
  const [openId, setOpenId] = useState<number | null>(null);
  const agents = useQuery({
    queryKey: ['management', 'support-agents'],
    queryFn: fetchSupportAgents,
  });
  const assignMutation = useMutation({
    mutationFn: ({ id, accountId }: { id: number; accountId: number | null }) =>
      assignSupportRequest(id, accountId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['management'] });
    },
    onError: (error) =>
      toast.error(errorMessage(error, 'Não foi possível atribuir o pedido.')),
  });
  const requests = useQuery({
    queryKey: ['management', 'support-requests', filters],
    queryFn: () => fetchSupportRequests(filters),
    placeholderData: keepPreviousData,
  });
  const statusMutation = useMutation({
    mutationFn: ({
      id,
      status,
    }: {
      id: number;
      status: SupportRequest['status'];
    }) => updateSupportRequestStatus(id, status),
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: ['management', 'support-requests'],
      }),
    onError: (error) =>
      toast.error(errorMessage(error, 'Não foi possível atualizar o pedido.')),
  });

  const archiveMutation = useMutation({
    mutationFn: ({ id, archived }: { id: number; archived: boolean }) =>
      archiveSupportRequest(id, archived),
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: ['management', 'support-requests'],
      }),
    onError: (error) =>
      toast.error(errorMessage(error, 'Não foi possível arquivar o pedido.')),
  });

  function setFilter(key: Exclude<keyof SupportFilters, 'page'>, value: string) {
    setFilters((current) => ({ ...current, [key]: value, page: 1 }));
    setOpenId(null);
  }

  const data = requests.data;
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <LifeBuoy className="size-5" />
          Pedidos de suporte e sugestões
        </CardTitle>
        <CardDescription>
          Pedidos guardados no servidor local desta instalação. As respostas
          ficam registadas aqui, mas o envio continua a ser feito manualmente
          pelo email ou WhatsApp.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        <MetricsPanel />
        <TemplateManager />
        {isSuperAdmin && <SourceManager />}
        <div className="grid gap-2 sm:grid-cols-6">
          <select
            aria-label="Atribuição"
            className={selectClass}
            onChange={(event) => setFilter('assigned', event.target.value)}
            value={filters.assigned}
          >
            <option value="">Todas as atribuições</option>
            <option value="me">Atribuídos a mim</option>
            <option value="unassigned">Sem responsável</option>
          </select>
          <select
            aria-label="Arquivo"
            className={selectClass}
            onChange={(event) => setFilter('archived', event.target.value)}
            value={filters.archived}
          >
            <option value="">Pedidos ativos</option>
            <option value="true">Arquivados</option>
          </select>
          <Input
            aria-label="Pesquisar"
            maxLength={120}
            onChange={(event) => setFilter('search', event.target.value)}
            placeholder="Ticket, nome ou email"
            value={filters.search}
          />
          <select
            aria-label="Estado"
            className={selectClass}
            onChange={(event) => setFilter('status', event.target.value)}
            value={filters.status}
          >
            <option value="">Todos os estados</option>
            {statuses.map((status) => (
              <option key={status} value={status}>
                {statusLabel(status)}
              </option>
            ))}
          </select>
          <select
            aria-label="Canal"
            className={selectClass}
            onChange={(event) => setFilter('contactMethod', event.target.value)}
            value={filters.contactMethod}
          >
            <option value="">Todos os canais</option>
            <option value="EMAIL">Email</option>
            <option value="WHATSAPP">WhatsApp</option>
          </select>
          <select
            aria-label="Tipo"
            className={selectClass}
            onChange={(event) => setFilter('type', event.target.value)}
            value={filters.type}
          >
            <option value="">Todos os tipos</option>
            <option value="PROBLEM">Problema</option>
            <option value="SUGGESTION">Sugestão</option>
          </select>
        </div>

        {requests.isPending && <p>A carregar pedidos...</p>}
        {requests.isError && (
          <p className="text-destructive text-sm">
            {errorMessage(requests.error, 'Não foi possível carregar os pedidos.')}
          </p>
        )}
        {data?.requests.length === 0 && (
          <p className="text-muted-foreground text-sm">
            Nenhum pedido encontrado.
          </p>
        )}
        {data?.requests.map((request) => (
          <article className="grid gap-3 rounded-lg border p-4" key={request.id}>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <p className="font-mono font-semibold">{request.ticketNumber}</p>
                <p className="text-sm">
                  {request.type === 'PROBLEM' ? 'Problema' : 'Sugestão'} ·{' '}
                  {request.category} · {request.impact}
                </p>
                <p className="text-muted-foreground text-sm">
                  {request.requesterName} · {request.requesterEmail}
                  {request.requesterPhone ? ` · ${request.requesterPhone}` : ''}{' '}
                  ·{' '}
                  {request.contactMethod === 'EMAIL' ? 'Email' : 'WhatsApp'}
                </p>
                <p className="text-muted-foreground text-xs">
                  {request.source?.name
                    ? `${request.source.name} · `
                    : ''}
                  {request.gym?.name ??
                    request.sourceGymName ??
                    'Ginásio não identificado'}{' '}
                  ·{' '}
                  {formatDate(request.createdAt)}
                  {request.firstResponseAt
                    ? ` · 1.ª resposta ${formatDate(request.firstResponseAt)}`
                    : ' · sem resposta'}
                </p>
              </div>
              <div className="flex shrink-0 gap-2">
              <label className="grid gap-1 text-xs font-medium">
                Responsável
                <select
                  className={selectClass}
                  disabled={assignMutation.isPending}
                  onChange={(event) =>
                    assignMutation.mutate({
                      id: request.id,
                      accountId: event.target.value
                        ? Number(event.target.value)
                        : null,
                    })
                  }
                  value={request.assignedTo?.id ?? ''}
                >
                  <option value="">Sem responsável</option>
                  {agents.data?.map((agent) => (
                    <option key={agent.id} value={agent.id}>
                      {agent.username}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1 text-xs font-medium">
                Estado
                <select
                  className={selectClass}
                  disabled={statusMutation.isPending}
                  onChange={(event) =>
                    statusMutation.mutate({
                      id: request.id,
                      status: event.target.value as SupportRequest['status'],
                    })
                  }
                  value={request.status}
                >
                  {statuses.map((status) => (
                    <option key={status} value={status}>
                      {statusLabel(status)}
                    </option>
                  ))}
                </select>
              </label>
              </div>
            </div>
            {request.title && <p className="font-medium">{request.title}</p>}
            <p className="whitespace-pre-wrap text-sm">{request.description}</p>
            {request.page && (
              <p className="text-muted-foreground text-xs">
                Página: {request.page}
              </p>
            )}
            {request.referenceUrl && (
              <a
                className="text-primary break-all text-sm underline"
                href={request.referenceUrl}
                rel="noreferrer"
                target="_blank"
              >
                {request.referenceUrl}
              </a>
            )}
            {request.attachmentNames.length > 0 && (
              <p className="text-muted-foreground text-xs">
                Ficheiros indicados: {request.attachmentNames.join(', ')}. Os
                ficheiros não foram carregados para o servidor.
              </p>
            )}
            <Button
              className="w-fit"
              onClick={() =>
                setOpenId((current) =>
                  current === request.id ? null : request.id,
                )
              }
              size="sm"
              type="button"
              variant="outline"
            >
              {openId === request.id ? 'Fechar conversa' : 'Abrir conversa'}
            </Button>
            <Button
              className="w-fit"
              disabled={archiveMutation.isPending}
              onClick={() =>
                archiveMutation.mutate({
                  id: request.id,
                  archived: filters.archived !== 'true',
                })
              }
              size="sm"
              type="button"
              variant="ghost"
            >
              {filters.archived === 'true' ? 'Restaurar' : 'Arquivar'}
            </Button>
            {openId === request.id && (
              <Conversation agents={agents.data} request={request} />
            )}
          </article>
        ))}

        {data && data.total > 0 && (
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">
              {data.total} pedidos · página {data.page} de {totalPages}
            </span>
            <div className="flex gap-2">
              <Button
                disabled={filters.page <= 1}
                onClick={() =>
                  setFilters((current) => ({ ...current, page: current.page - 1 }))
                }
                size="sm"
                type="button"
                variant="outline"
              >
                Anterior
              </Button>
              <Button
                disabled={filters.page >= totalPages}
                onClick={() =>
                  setFilters((current) => ({ ...current, page: current.page + 1 }))
                }
                size="sm"
                type="button"
                variant="outline"
              >
                Seguinte
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
