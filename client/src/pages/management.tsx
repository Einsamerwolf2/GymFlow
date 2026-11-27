import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Building2,
  DatabaseBackup,
  KeyRound,
  Users,
} from 'lucide-react';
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
import { prepareMigrationDraft } from '@/features/reception/migration-draft';
import {
  createAccount,
  createGym,
  createInstallationActivationCode,
  fetchAccounts,
  fetchGyms,
  recoverAccount,
  setAccountActive,
  createMigrationBatch,
  executeMigrationBatch,
  fetchMigrationBatches,
  rollbackMigrationBatch,
  validateMigrationBatch,
  type MigrationBatch,
  type MigrationRow,
  type StaffAccount,
} from '@/features/reception/api';
import { SupportInbox } from '@/features/support/support-inbox';
import { PlatformOverview } from '@/features/support/platform-overview';
import { LockedAccounts } from '@/features/support/locked-accounts';

const staffRoles: StaffAccount['role'][] = [
  'ADMIN',
  'SUPPORT_AGENT',
  'MANAGER',
  'RECEPTIONIST',
  'TRAINER',
];
const gymAdminRoles: StaffAccount['role'][] = [
  'MANAGER',
  'RECEPTIONIST',
  'TRAINER',
];

const migrationFields: Record<MigrationBatch['entityType'], string[]> = {
  MEMBERS: [
    'legacyCode',
    'name',
    'gender',
    'email',
    'phone',
    'birthDate',
    'address',
    'emergencyContact',
    'emergencyPhone',
  ],
  MEMBERSHIPS: [
    'legacyMemberCode',
    'legacyMembershipCode',
    'planName',
    'months',
    'price',
    'startDate',
    'endDate',
    'status',
    'paymentAmount',
    'paymentDate',
    'paymentMethod',
    'receiptNumber',
    'reference',
    'notes',
  ],
};

function MigrationErrors({ rows }: { rows: MigrationRow[] }) {
  const [page, setPage] = useState(0);
  const errors = rows.filter(
    (row) => row.status === 'ERROR' || row.status === 'DUPLICATE',
  );
  const totalPages = Math.ceil(errors.length / 20);
  const currentPage = Math.min(page, Math.max(totalPages - 1, 0));
  if (!errors.length) return null;

  return (
    <div className="grid gap-2">
      <p className="text-sm font-medium">
        Problemas de validação: {errors.length} registo(s).
      </p>
      {errors.slice(currentPage * 20, currentPage * 20 + 20).map((row) => (
        <p className="text-destructive text-xs" key={row.id}>
          Registo {row.rowNumber}:{' '}
          {row.errors.map((error) => error.message).join(' ')}
        </p>
      ))}
      {totalPages > 1 && (
        <div className="flex items-center gap-2">
          <Button
            disabled={currentPage === 0}
            onClick={() => setPage(currentPage - 1)}
            size="sm"
            type="button"
            variant="outline"
          >
            Anterior
          </Button>
          <span className="text-sm">
            Página {currentPage + 1} de {totalPages}
          </span>
          <Button
            disabled={currentPage + 1 >= totalPages}
            onClick={() => setPage(currentPage + 1)}
            size="sm"
            type="button"
            variant="outline"
          >
            Seguinte
          </Button>
        </div>
      )}
    </div>
  );
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('pt-MZ', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

function roleLabel(role: StaffAccount['role']): string {
  return {
    SUPER_ADMIN: 'Super Admin',
    SUPPORT_AGENT: 'Agente de suporte',
    ADMIN: 'Administrador',
    MANAGER: 'Gerente',
    RECEPTIONIST: 'Recepcionista',
    TRAINER: 'Treinador',
  }[role];
}

function csvHeaderName(value: string): string {
  const header = value.replace(/^\uFEFF/, '').trim();
  const alias = header.toLowerCase();
  const aliases: Record<string, string> = {
    legacycode: 'legacyCode',
    membercode: 'memberCode',
    legacymembercode: 'legacyMemberCode',
    legacymembershipcode: 'legacyMembershipCode',
    planname: 'planName',
    startdate: 'startDate',
    enddate: 'endDate',
    paymentamount: 'paymentAmount',
    paymentdate: 'paymentDate',
    paymentmethod: 'paymentMethod',
    receiptnumber: 'receiptNumber',
    emergencycontact: 'emergencyContact',
    emergencyphone: 'emergencyPhone',
    birthdate: 'birthDate',
  };
  if (aliases[alias]) return aliases[alias];
  if (!/[_\s-]/.test(header)) return header;
  return header
    .toLowerCase()
    .split(/[_\s-]+/)
    .filter(Boolean)
    .map((part, index) =>
      index === 0 ? part : part[0].toUpperCase() + part.slice(1),
    )
    .join('');
}

function rowsToObjects(
  records: unknown[][],
  format: 'CSV' | 'XLSX' | 'DOCX',
): Record<string, string>[] {
  const rows = records.filter((row) =>
    row.some((value) => String(value ?? '').trim()),
  );
  if (rows.length < 2) {
    throw new Error(
      `${format} must contain a header row and at least one data row.`,
    );
  }
  const headers = rows[0].map((value) =>
    csvHeaderName(String(value ?? '').trim()),
  );
  if (headers.some((header) => !header)) {
    throw new Error(`${format} contains an empty column header.`);
  }
  if (new Set(headers).size !== headers.length) {
    throw new Error(`${format} contains duplicate column headers.`);
  }
  return rows.slice(1).map((values, index) => {
    if (
      values.length > headers.length &&
      values.slice(headers.length).some((value) => String(value ?? '').trim())
    ) {
      throw new Error(
        `${format} row ${index + 2} has values without matching headers.`,
      );
    }
    return Object.fromEntries(
      headers.map((header, columnIndex) => {
        const value = values[columnIndex];
        const normalizedValue =
          value instanceof Date
            ? value.toISOString().slice(0, 10)
            : String(value ?? '').trim();
        return [header, normalizedValue];
      }),
    );
  });
}

function parseCsv(source: string): Record<string, string>[] {
  const firstLine = source.split(/\r?\n/, 1)[0] ?? '';
  const delimiter =
    (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0)
      ? ';'
      : ',';
  const records: string[][] = [];
  let record: string[] = [];
  let field = '';
  let quoted = false;
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (character === '"') {
      if (quoted && source[index + 1] === '"') {
        field += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (character === delimiter && !quoted) {
      record.push(field);
      field = '';
    } else if ((character === '\n' || character === '\r') && !quoted) {
      if (character === '\r' && source[index + 1] === '\n') index += 1;
      record.push(field);
      if (record.some((value) => value.trim())) records.push(record);
      record = [];
      field = '';
    } else {
      field += character;
    }
  }
  if (quoted) throw new Error('O CSV contém aspas sem par correspondente.');
  record.push(field);
  if (record.some((value) => value.trim())) records.push(record);
  if (records.length < 2) {
    throw new Error('O CSV deve conter cabeçalhos e pelo menos uma linha.');
  }
  return rowsToObjects(records, 'CSV');
}

async function parseMigrationFile(
  file: File,
): Promise<Record<string, string>[]> {
  if (file.size > 15 * 1024 * 1024) {
    throw new Error('Import files must not exceed 15 MB.');
  }
  const extension = file.name.split('.').pop()?.toLowerCase();
  if (extension === 'csv') {
    return parseCsv(await file.text());
  }
  if (extension === 'xlsx') {
    const { default: readXlsxFile } = await import('read-excel-file/browser');
    const sheets = await readXlsxFile(file);
    if (sheets.length !== 1) {
      throw new Error('XLSX must contain exactly one worksheet.');
    }
    return rowsToObjects(sheets[0].data, 'XLSX');
  }
  if (extension === 'docx') {
    const { default: mammoth } = await import('mammoth');
    const document = await mammoth.convertToHtml({
      arrayBuffer: await file.arrayBuffer(),
    });
    const conversionErrors = document.messages.filter(
      (message) => message.type === 'error',
    );
    if (conversionErrors.length) {
      throw new Error(
        `DOCX could not be read: ${conversionErrors
          .map((message) => message.message)
          .join(' ')}`,
      );
    }
    const parsedDocument = new DOMParser().parseFromString(
      document.value,
      'text/html',
    );
    const tables = parsedDocument.querySelectorAll('table');
    if (tables.length !== 1) {
      throw new Error(
        'DOCX must contain exactly one table with the import headers and data rows.',
      );
    }
    const rows = Array.from(tables[0].rows, (row) =>
      Array.from(row.cells, (cell) => cell.textContent?.trim() ?? ''),
    );
    return rowsToObjects(rows, 'DOCX');
  }
  throw new Error('Choose a CSV, XLSX, or DOCX file.');
}

export default function Management() {
  const user = useUser();
  if (user?.role === 'SUPPORT_AGENT') {
    return (
      <div className="space-y-6">
        <SupportInbox />
      </div>
    );
  }
  return <ManagementWorkspace />;
}

function ManagementWorkspace() {
  const user = useUser();
  const isSuperAdmin = user?.role === 'SUPER_ADMIN';
  const [selectedGymId, setSelectedGymId] = useState(user?.gymId ?? 0);
  const [accountSearch, setAccountSearch] = useState('');
  const [accountRoleFilter, setAccountRoleFilter] = useState<
    'ALL' | StaffAccount['role']
  >('ALL');
  const [accountStatusFilter, setAccountStatusFilter] = useState<
    'ALL' | 'ACTIVE' | 'INACTIVE'
  >('ALL');
  const [newRole, setNewRole] = useState<StaffAccount['role']>(
    isSuperAdmin ? 'ADMIN' : 'RECEPTIONIST',
  );
  const [recoveryResult, setRecoveryResult] = useState<{
    username: string;
    credential: string;
    expiresAt: string;
  } | null>(null);
  const [issuedActivationCode, setIssuedActivationCode] = useState<{
    code: string;
    expiresAt: string;
  } | null>(null);
  const [targetInstallationId, setTargetInstallationId] = useState('');
  const migrationFileInput = useRef<HTMLInputElement>(null);
  const migrationReadId = useRef(0);
  const [migrationFileName, setMigrationFileName] = useState('');
  const [migrationRows, setMigrationRows] = useState<
    Record<string, string>[] | null
  >(null);
  const [migrationReadPending, setMigrationReadPending] = useState(false);
  const [migrationReadError, setMigrationReadError] = useState<string | null>(
    null,
  );
  const [migrationPage, setMigrationPage] = useState(0);
  const [migrationSourceName, setMigrationSourceName] = useState('');
  const [migrationEntityType, setMigrationEntityType] =
    useState<MigrationBatch['entityType']>('MEMBERS');
  const queryClient = useQueryClient();

  const gymsQuery = useQuery({
    queryKey: ['management', 'gyms'],
    queryFn: fetchGyms,
    enabled: isSuperAdmin,
  });
  useEffect(() => {
    if (
      isSuperAdmin &&
      gymsQuery.data?.length &&
      !gymsQuery.data.some((gym) => gym.id === selectedGymId)
    ) {
      setSelectedGymId(gymsQuery.data[0].id);
    }
  }, [gymsQuery.data, isSuperAdmin, selectedGymId]);

  const accountsQuery = useQuery({
    queryKey: ['management', 'accounts', selectedGymId],
    queryFn: () => fetchAccounts(selectedGymId || undefined),
    enabled: !!user && (!isSuperAdmin || selectedGymId > 0),
  });
  const migrationQuery = useQuery({
    queryKey: ['management', 'migration-batches'],
    queryFn: fetchMigrationBatches,
    enabled: !!user && !isSuperAdmin,
  });

  const createGymMutation = useMutation({
    mutationFn: createGym,
    onSuccess: (gym) => {
      setSelectedGymId(gym.id);
      toast.success('Ginásio criado.');
      void queryClient.invalidateQueries({ queryKey: ['management', 'gyms'] });
    },
    onError: (error) =>
      toast.error(
        error instanceof Error
          ? error.message
          : 'Não foi possível criar o ginásio.',
      ),
  });
  const createActivationCodeMutation = useMutation({
    mutationFn: () =>
      createInstallationActivationCode({
        gymId: selectedGymId,
        installationId: targetInstallationId.trim(),
      }),
    onSuccess: setIssuedActivationCode,
    onError: (error) =>
      toast.error(
        error instanceof Error
          ? error.message
          : 'Não foi possível gerar o código de ativação.',
      ),
  });
  const createAccountMutation = useMutation({
    mutationFn: createAccount,
    onSuccess: () => {
      toast.success('Conta criada.');
      void queryClient.invalidateQueries({
        queryKey: ['management', 'accounts'],
      });
    },
    onError: (error) =>
      toast.error(
        error instanceof Error
          ? error.message
          : 'Não foi possível criar a conta.',
      ),
  });
  const accountStatusMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: number; isActive: boolean }) =>
      setAccountActive(id, isActive),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ['management', 'accounts'],
      });
      toast.success('Estado da conta atualizado.');
    },
    onError: (error) =>
      toast.error(
        error instanceof Error
          ? error.message
          : 'Não foi possível atualizar a conta.',
      ),
  });
  const recoveryMutation = useMutation({
    mutationFn: recoverAccount,
    onSuccess: (result) => {
      setRecoveryResult({
        username: result.account.username,
        credential: result.temporaryCredential,
        expiresAt: result.expiresAt,
      });
      toast.success('Credencial temporária criada.');
    },
    onError: (error) =>
      toast.error(
        error instanceof Error
          ? error.message
          : 'Não foi possível recuperar a conta.',
      ),
  });
  async function loadMigrationFile(file: File | null) {
    if (
      migrationRows &&
      !window.confirm(
        'Substituir a pré-visualização atual? As alterações ainda não guardadas serão perdidas.',
      )
    ) {
      if (migrationFileInput.current) migrationFileInput.current.value = '';
      return;
    }
    const readId = ++migrationReadId.current;
    setMigrationRows(null);
    setMigrationFileName('');
    setMigrationReadError(null);
    setMigrationPage(0);
    setMigrationReadPending(Boolean(file));
    if (!file) return;

    try {
      const rows = await parseMigrationFile(file);
      const draft = prepareMigrationDraft(rows.map((rawData) => ({ rawData })));
      if (readId === migrationReadId.current) {
        setMigrationRows(draft);
        setMigrationFileName(file.name);
      }
    } catch (error) {
      if (readId === migrationReadId.current) {
        if (migrationFileInput.current) migrationFileInput.current.value = '';
        setMigrationReadError(
          error instanceof Error
            ? error.message
            : 'Não foi possível ler o ficheiro.',
        );
      }
    } finally {
      if (readId === migrationReadId.current) setMigrationReadPending(false);
    }
  }

  function correctMigrationBatch(batch: MigrationBatch) {
    try {
      if (
        migrationRows &&
        !window.confirm(
          'Substituir a pré-visualização atual? As alterações ainda não guardadas serão perdidas.',
        )
      )
        return;
      if (!batch.rows || batch.rows.length !== batch.totalRows) {
        throw new Error('Não foi possível carregar todos os registos do lote.');
      }
      const draft = prepareMigrationDraft(batch.rows);
      migrationReadId.current += 1;
      if (migrationFileInput.current) migrationFileInput.current.value = '';
      setMigrationReadPending(false);
      setMigrationReadError(null);
      setMigrationRows(draft);
      setMigrationFileName(batch.sourceName);
      setMigrationSourceName(batch.sourceName);
      setMigrationEntityType(batch.entityType);
      setMigrationPage(0);
      document.getElementById('migration-draft')?.scrollIntoView();
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : 'Não foi possível preparar a correção.',
      );
    }
  }

  const createMigrationMutation = useMutation({
    mutationFn: async () => {
      if (!migrationRows) {
        throw new Error(
          'Selecione um ficheiro ou prepare a correção de um lote.',
        );
      }
      return createMigrationBatch({
        sourceName: migrationSourceName.trim() || migrationFileName,
        entityType: migrationEntityType,
        rows: migrationRows,
      });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ['management', 'migration-batches'],
      });
      migrationReadId.current += 1;
      if (migrationFileInput.current) migrationFileInput.current.value = '';
      setMigrationRows(null);
      setMigrationFileName('');
      setMigrationReadError(null);
      setMigrationPage(0);
      setMigrationSourceName('');
      setMigrationEntityType('MEMBERS');
      toast.success('Lote de migração criado.');
    },
    onError: (error) =>
      toast.error(
        error instanceof Error
          ? error.message
          : 'Não foi possível criar o lote.',
      ),
  });

  const validateMigrationMutation = useMutation({
    mutationFn: validateMigrationBatch,
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ['management', 'migration-batches'],
      });
      toast.success('Lote validado.');
    },
    onError: (error) =>
      toast.error(
        error instanceof Error ? error.message : 'A validação falhou.',
      ),
  });
  const executeMigrationMutation = useMutation({
    mutationFn: executeMigrationBatch,
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ['management', 'migration-batches'],
      });
      await queryClient.invalidateQueries({ queryKey: ['members'] });
      toast.success('Migração executada.');
    },
    onError: (error) =>
      toast.error(
        error instanceof Error ? error.message : 'A migração falhou.',
      ),
  });
  const rollbackMigrationMutation = useMutation({
    mutationFn: rollbackMigrationBatch,
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ['management', 'migration-batches'],
      });
      await queryClient.invalidateQueries({ queryKey: ['members'] });
      toast.success('Migração revertida.');
    },
    onError: (error) =>
      toast.error(
        error instanceof Error ? error.message : 'A reversão falhou.',
      ),
  });

  function submitGym(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    createGymMutation.mutate(
      {
        name: String(values.get('name') ?? ''),
        slug: String(values.get('slug') ?? ''),
      },
      { onSuccess: () => form.reset() },
    );
  }

  function submitAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const credential = String(values.get('credential') ?? '');
    createAccountMutation.mutate(
      {
        username: String(values.get('username') ?? ''),
        email: String(values.get('email') ?? ''),
        role: newRole,
        ...(newRole === 'RECEPTIONIST'
          ? { pin: credential }
          : { password: credential }),
        ...(isSuperAdmin ? { gymId: selectedGymId } : {}),
      },
      { onSuccess: () => form.reset() },
    );
  }

  const manageableRoles = isSuperAdmin ? staffRoles : gymAdminRoles;
  const visibleAccounts = (accountsQuery.data ?? []).filter((account) => {
    const search = accountSearch.trim().toLowerCase();
    return (
      (!search ||
        account.username.toLowerCase().includes(search) ||
        account.email.toLowerCase().includes(search) ||
        account.gym?.name.toLowerCase().includes(search)) &&
      (accountRoleFilter === 'ALL' || account.role === accountRoleFilter) &&
      (accountStatusFilter === 'ALL' ||
        (accountStatusFilter === 'ACTIVE' && account.isActive) ||
        (accountStatusFilter === 'INACTIVE' && !account.isActive))
    );
  });

  return (
    <div className="grid gap-6 px-4 lg:px-6">
      <header>
        <h1 className="text-3xl font-bold tracking-tight">Ginásios e contas</h1>
        <p className="text-muted-foreground">
          Gere os ginásios, as contas da equipa e os pedidos de suporte.
        </p>
      </header>

      {isSuperAdmin && <PlatformOverview />}
      {(isSuperAdmin ||
        user?.role === 'ADMIN' ||
        user?.role === 'MANAGER') && <LockedAccounts />}

      {isSuperAdmin && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Building2 className="size-5" />
              Ginásios
            </CardTitle>
            <CardDescription>
              Cada ginásio tem contas e dados isolados dos restantes.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-5 lg:grid-cols-[minmax(18rem,0.8fr)_minmax(0,1.2fr)]">
            <form className="grid content-start gap-3" onSubmit={submitGym}>
              <label
                className="grid gap-1.5 text-sm font-medium"
                htmlFor="gym-name"
              >
                Nome do ginásio
                <Input
                  id="gym-name"
                  maxLength={120}
                  minLength={2}
                  name="name"
                  required
                />
              </label>
              <label
                className="grid gap-1.5 text-sm font-medium"
                htmlFor="gym-slug"
              >
                Identificador (slug)
                <Input
                  id="gym-slug"
                  maxLength={64}
                  minLength={2}
                  name="slug"
                  pattern="[a-z0-9]+(-[a-z0-9]+)*"
                  placeholder="exemplo-ginasio"
                  required
                />
              </label>
              <Button disabled={createGymMutation.isPending} type="submit">
                {createGymMutation.isPending ? 'A criar...' : 'Criar ginásio'}
              </Button>
            </form>

            <div className="grid content-start gap-3">
              <label
                className="grid gap-1.5 text-sm font-medium"
                htmlFor="selected-gym"
              >
                Ginásio selecionado
                <select
                  className="border-input bg-background h-10 rounded-md border px-3 text-sm"
                  id="selected-gym"
                  onChange={(event) => {
                    setSelectedGymId(Number(event.target.value));
                    setIssuedActivationCode(null);
                  }}
                  value={selectedGymId || ''}
                >
                  <option disabled value="">
                    Selecione um ginásio
                  </option>
                  {gymsQuery.data?.map((gym) => (
                    <option key={gym.id} value={gym.id}>
                      {gym.name} · {gym.slug}
                    </option>
                  ))}
                </select>
              </label>
              {gymsQuery.isPending && <p>A carregar ginásios...</p>}
              {gymsQuery.isError && (
                <p className="text-destructive text-sm">
                  {gymsQuery.error instanceof Error
                    ? gymsQuery.error.message
                    : 'Não foi possível carregar os ginásios.'}
                </p>
              )}
              {gymsQuery.data?.length === 0 && (
                <p className="text-muted-foreground text-sm" role="status">
                  Nenhum ginásio registado. Crie o primeiro ginásio para poder
                  criar contas.
                </p>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {isSuperAdmin && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <KeyRound className="size-5" />
              Ativar uma instalação
            </CardTitle>
            <CardDescription>
              Gere um código de uso único para o ginásio selecionado. O código
              expira em 15 minutos e só é mostrado uma vez.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            <p className="text-sm">
              Ginásio:{' '}
              <strong>
                {gymsQuery.data?.find((gym) => gym.id === selectedGymId)
                  ?.name ?? 'Selecione um ginásio'}
              </strong>
            </p>
            <label
              className="grid gap-1.5 text-sm font-medium"
              htmlFor="activation-installation-id"
            >
              Identificador mostrado no computador a ativar
              <Input
                autoComplete="off"
                id="activation-installation-id"
                maxLength={36}
                onChange={(event) =>
                  setTargetInstallationId(event.target.value.trim())
                }
                pattern="[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"
                placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                required
                value={targetInstallationId}
              />
              <span className="text-muted-foreground text-xs">
                O código só poderá ativar esta instalação e o ginásio
                selecionado.
              </span>
            </label>
            <Button
              disabled={
                selectedGymId < 1 ||
                !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
                  targetInstallationId,
                ) ||
                createActivationCodeMutation.isPending
              }
              onClick={() => createActivationCodeMutation.mutate()}
              type="button"
            >
              {createActivationCodeMutation.isPending
                ? 'A gerar código...'
                : 'Gerar código de ativação'}
            </Button>
            {issuedActivationCode && (
              <div
                className="bg-muted grid gap-3 rounded-md border p-4"
                role="status"
              >
                <p className="text-sm font-medium">
                  Copie e entregue este código agora. Não poderá consultá-lo
                  novamente.
                </p>
                <code className="break-all text-lg font-semibold tracking-wider">
                  {issuedActivationCode.code}
                </code>
                <p className="text-muted-foreground text-sm">
                  Expira em {formatDate(issuedActivationCode.expiresAt)}.
                </p>
                <Button
                  className="w-fit"
                  onClick={() => {
                    if (!navigator.clipboard?.writeText) {
                      toast.error(
                        'Não é possível copiar neste ambiente. Selecione o código e copie manualmente.',
                      );
                      return;
                    }
                    void navigator.clipboard
                      .writeText(issuedActivationCode.code)
                      .then(() => toast.success('Código copiado.'))
                      .catch(() =>
                        toast.error(
                          'Não foi possível copiar o código. Selecione-o e copie manualmente.',
                        ),
                      );
                  }}
                  type="button"
                  variant="outline"
                >
                  Copiar código
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Users className="size-5" />
            Contas da equipa
          </CardTitle>
          <CardDescription>
            Recepcionistas usam PIN individual de quatro dígitos. Os restantes
            cargos usam email e senha.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-6 xl:grid-cols-[minmax(18rem,0.8fr)_minmax(0,1.2fr)]">
          <form className="grid content-start gap-3" onSubmit={submitAccount}>
            {isSuperAdmin && (
              <p className="text-muted-foreground text-sm">
                A nova conta será criada no ginásio selecionado.
              </p>
            )}
            {isSuperAdmin && gymsQuery.data?.length === 0 && (
              <p className="text-destructive text-sm" role="alert">
                Crie primeiro um ginásio. Ainda não é possível associar contas a
                um ginásio inexistente.
              </p>
            )}
            <label
              className="grid gap-1.5 text-sm font-medium"
              htmlFor="staff-username"
            >
              Nome de utilizador
              <Input
                autoComplete="off"
                id="staff-username"
                maxLength={64}
                minLength={3}
                name="username"
                pattern="[a-zA-Z0-9._-]+"
                required
              />
            </label>
            <label
              className="grid gap-1.5 text-sm font-medium"
              htmlFor="staff-email"
            >
              Email
              <Input
                autoComplete="email"
                id="staff-email"
                maxLength={254}
                name="email"
                required
                type="email"
              />
            </label>
            <label
              className="grid gap-1.5 text-sm font-medium"
              htmlFor="staff-role"
            >
              Cargo
              <select
                className="border-input bg-background h-10 rounded-md border px-3 text-sm"
                id="staff-role"
                onChange={(event) =>
                  setNewRole(event.target.value as StaffAccount['role'])
                }
                value={newRole}
              >
                {manageableRoles.map((role) => (
                  <option key={role} value={role}>
                    {roleLabel(role)}
                  </option>
                ))}
              </select>
            </label>
            <label
              className="grid gap-1.5 text-sm font-medium"
              htmlFor="staff-credential"
            >
              {newRole === 'RECEPTIONIST'
                ? 'PIN inicial (4 dígitos)'
                : 'Senha inicial (mínimo 12 caracteres)'}
              <Input
                autoComplete="new-password"
                id="staff-credential"
                maxLength={newRole === 'RECEPTIONIST' ? 4 : 128}
                minLength={newRole === 'RECEPTIONIST' ? 4 : 12}
                name="credential"
                pattern={newRole === 'RECEPTIONIST' ? '[0-9]{4}' : undefined}
                required
                type="password"
              />
            </label>
            <Button
              disabled={
                createAccountMutation.isPending ||
                (isSuperAdmin && selectedGymId < 1)
              }
              type="submit"
            >
              {createAccountMutation.isPending ? 'A criar...' : 'Criar conta'}
            </Button>
          </form>

          <div className="grid content-start gap-3">
            <Input
              aria-label="Pesquisar contas"
              onChange={(event) => setAccountSearch(event.target.value)}
              placeholder="Pesquisar por utilizador, email ou ginásio"
              value={accountSearch}
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1 text-sm font-medium">
                Filtrar por cargo
                <select
                  aria-label="Filtrar contas por cargo"
                  className="border-input bg-background h-9 rounded-md border px-3 text-sm"
                  onChange={(event) =>
                    setAccountRoleFilter(
                      event.target.value as 'ALL' | StaffAccount['role'],
                    )
                  }
                  value={accountRoleFilter}
                >
                  <option value="ALL">Todos os cargos</option>
                  {staffRoles.map((role) => (
                    <option key={role} value={role}>
                      {roleLabel(role)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1 text-sm font-medium">
                Filtrar por estado
                <select
                  aria-label="Filtrar contas por estado"
                  className="border-input bg-background h-9 rounded-md border px-3 text-sm"
                  onChange={(event) =>
                    setAccountStatusFilter(
                      event.target.value as 'ALL' | 'ACTIVE' | 'INACTIVE',
                    )
                  }
                  value={accountStatusFilter}
                >
                  <option value="ALL">Ativas e desativadas</option>
                  <option value="ACTIVE">Ativas</option>
                  <option value="INACTIVE">Desativadas</option>
                </select>
              </label>
            </div>
            {accountsQuery.isPending && <p>A carregar contas...</p>}
            {accountsQuery.isError && (
              <p className="text-destructive text-sm">
                {accountsQuery.error instanceof Error
                  ? accountsQuery.error.message
                  : 'Não foi possível carregar as contas.'}
              </p>
            )}
            {accountsQuery.data?.length === 0 && (
              <p className="text-muted-foreground text-sm">
                Ainda não existem contas neste ginásio.
              </p>
            )}
            {accountsQuery.data &&
              accountsQuery.data.length > 0 &&
              visibleAccounts.length === 0 && (
                <p className="text-muted-foreground text-sm">
                  Nenhuma conta corresponde aos filtros.
                </p>
              )}
            {visibleAccounts.map((account) => {
              const canManage =
                account.username !== user?.name &&
                (isSuperAdmin ||
                  (account.role !== 'ADMIN' && account.role !== 'SUPER_ADMIN'));
              return (
                <article
                  className="flex flex-col gap-3 rounded-lg border p-4 sm:flex-row sm:items-center sm:justify-between"
                  key={account.id}
                >
                  <div className="min-w-0">
                    <p className="font-semibold">{account.username}</p>
                    <p className="text-muted-foreground truncate text-sm">
                      {account.email}
                    </p>
                    <p className="text-muted-foreground text-xs">
                      {roleLabel(account.role)}
                      {isSuperAdmin && account.gym
                        ? ` · ${account.gym.name}`
                        : ''}
                      {` · ${account.isActive ? 'Ativa' : 'Desativada'}`}
                      {account.mustChangeCredential
                        ? ' · credencial temporária'
                        : ''}
                    </p>
                  </div>
                  {canManage && (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        disabled={recoveryMutation.isPending}
                        onClick={() => {
                          setRecoveryResult(null);
                          recoveryMutation.mutate(account.id);
                        }}
                        size="sm"
                        type="button"
                        variant="outline"
                      >
                        <KeyRound />
                        Recuperar acesso
                      </Button>
                      <Button
                        disabled={accountStatusMutation.isPending}
                        onClick={() =>
                          accountStatusMutation.mutate({
                            id: account.id,
                            isActive: !account.isActive,
                          })
                        }
                        size="sm"
                        type="button"
                        variant="outline"
                      >
                        {account.isActive ? 'Desativar' : 'Ativar'}
                      </Button>
                    </div>
                  )}
                </article>
              );
            })}
            {recoveryResult && (
              <Card className="border-primary/50">
                <CardHeader>
                  <CardTitle>
                    Credencial temporária de {recoveryResult.username}
                  </CardTitle>
                  <CardDescription>
                    Entregue-a ao utilizador por um canal seguro. Expira em{' '}
                    {formatDate(recoveryResult.expiresAt)} e terá de ser
                    alterada no próximo acesso.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <p className="rounded-md bg-muted p-3 font-mono text-lg">
                    {recoveryResult.credential}
                  </p>
                </CardContent>
              </Card>
            )}
          </div>
        </CardContent>
      </Card>

      {!isSuperAdmin && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <DatabaseBackup className="size-5" />
              Migração de dados históricos
            </CardTitle>
            <CardDescription>
              Membros: legacyCode, name, gender, email, phone, birthDate,
              address, emergencyContact, emergencyPhone. Mensalidades:
              legacyMemberCode, legacyMembershipCode, planName, months, price,
              startDate, endDate, status, paymentAmount, paymentDate,
              paymentMethod, receiptNumber, reference, notes. Pagamentos
              múltiplos repetem a referência da mensalidade.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-5" id="migration-draft">
            <form
              className="grid gap-3 lg:grid-cols-[minmax(12rem,1fr)_minmax(12rem,1fr)_minmax(12rem,1fr)_auto]"
              onSubmit={(event) => {
                event.preventDefault();
                createMigrationMutation.mutate();
              }}
            >
              <label className="grid gap-1.5 text-sm font-medium">
                Origem dos dados
                <Input
                  disabled={createMigrationMutation.isPending}
                  maxLength={255}
                  onChange={(event) =>
                    setMigrationSourceName(event.target.value)
                  }
                  placeholder="Ex.: fichas de matrícula 2025"
                  value={migrationSourceName}
                />
              </label>
              <label className="grid gap-1.5 text-sm font-medium">
                Tipo de dados
                <select
                  className="border-input bg-background h-10 rounded-md border px-3 text-sm"
                  disabled={createMigrationMutation.isPending}
                  onChange={(event) =>
                    setMigrationEntityType(
                      event.target.value as MigrationBatch['entityType'],
                    )
                  }
                  value={migrationEntityType}
                >
                  <option value="MEMBERS">Membros</option>
                  <option value="MEMBERSHIPS">Mensalidades e pagamentos</option>
                </select>
              </label>
              <label className="grid gap-1.5 text-sm font-medium">
                Ficheiro CSV, XLSX ou DOCX (até 15 MB; um separador/tabela)
                <Input
                  accept=".csv,.xlsx,.docx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                  disabled={createMigrationMutation.isPending}
                  onChange={(event) =>
                    void loadMigrationFile(event.target.files?.[0] ?? null)
                  }
                  ref={migrationFileInput}
                  type="file"
                />
              </label>
              <Button
                className="lg:self-end"
                disabled={
                  createMigrationMutation.isPending ||
                  migrationReadPending ||
                  !migrationRows
                }
                type="submit"
              >
                {createMigrationMutation.isPending
                  ? 'A criar...'
                  : 'Criar lote'}
              </Button>
            </form>

            {migrationReadPending && <p>A ler o ficheiro...</p>}
            {migrationReadError && (
              <p className="text-destructive text-sm" role="alert">
                {migrationReadError}
              </p>
            )}
            {migrationRows && (
              <section className="grid gap-3 rounded-lg border p-4">
                <div>
                  <p className="font-semibold">
                    Pré-visualização: {migrationFileName} ·{' '}
                    {migrationRows.length} registo(s)
                  </p>
                  <p className="text-muted-foreground text-sm">
                    Abra cada registo para rever ou corrigir os campos. As
                    alterações só entram num novo lote; a validação do servidor
                    continua obrigatória antes da execução. A pré-visualização
                    não é guardada até criar o lote.
                  </p>
                </div>
                {migrationRows
                  .slice(migrationPage * 10, migrationPage * 10 + 10)
                  .map((row, index) => {
                    const rowIndex = migrationPage * 10 + index;
                    return (
                      <details className="rounded-md border p-2" key={rowIndex}>
                        <summary className="cursor-pointer text-sm font-medium">
                          Registo {rowIndex + 1}
                          {row.legacyCode || row.legacyMembershipCode
                            ? ` · ${row.legacyCode || row.legacyMembershipCode}`
                            : ''}
                        </summary>
                        <div className="mt-3 grid gap-3 sm:grid-cols-2">
                          {[
                            ...Object.keys(row),
                            ...migrationFields[migrationEntityType].filter(
                              (field) =>
                                !Object.hasOwn(row, field) &&
                                !(
                                  (field === 'legacyCode' ||
                                    field === 'legacyMemberCode') &&
                                  Object.hasOwn(row, 'memberCode')
                                ),
                            ),
                          ].map((field) => (
                            <label className="grid gap-1 text-sm" key={field}>
                              {field}
                              <Input
                                disabled={createMigrationMutation.isPending}
                                onChange={(event) => {
                                  const nextValue = event.target.value;
                                  setMigrationRows(
                                    (current) =>
                                      current?.map((item, currentIndex) =>
                                        currentIndex === rowIndex
                                          ? { ...item, [field]: nextValue }
                                          : item,
                                      ) ?? null,
                                  );
                                }}
                                value={row[field] ?? ''}
                              />
                            </label>
                          ))}
                        </div>
                      </details>
                    );
                  })}
                {migrationRows.length > 10 && (
                  <div className="flex items-center gap-2">
                    <Button
                      disabled={
                        migrationPage === 0 || createMigrationMutation.isPending
                      }
                      onClick={() => setMigrationPage((page) => page - 1)}
                      size="sm"
                      type="button"
                      variant="outline"
                    >
                      Anterior
                    </Button>
                    <span className="text-sm">
                      Página {migrationPage + 1} de{' '}
                      {Math.ceil(migrationRows.length / 10)}
                    </span>
                    <Button
                      disabled={
                        (migrationPage + 1) * 10 >= migrationRows.length ||
                        createMigrationMutation.isPending
                      }
                      onClick={() => setMigrationPage((page) => page + 1)}
                      size="sm"
                      type="button"
                      variant="outline"
                    >
                      Seguinte
                    </Button>
                  </div>
                )}
              </section>
            )}

            {migrationQuery.isPending && <p>A carregar lotes...</p>}
            {migrationQuery.isError && (
              <p className="text-destructive text-sm">
                Não foi possível carregar os lotes de migração.
              </p>
            )}
            {migrationQuery.data?.length === 0 && (
              <p className="text-muted-foreground text-sm">
                Ainda não existem lotes de migração.
              </p>
            )}
            {migrationQuery.data?.map((batch) => (
              <article
                className="grid gap-3 rounded-lg border p-4"
                key={batch.id}
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <p className="font-semibold">{batch.sourceName}</p>
                    <p className="text-muted-foreground text-sm">
                      Lote #{batch.id} ·{' '}
                      {batch.entityType === 'MEMBERS'
                        ? 'Membros'
                        : 'Mensalidades e pagamentos'}{' '}
                      · {batch.totalRows} linhas · {batch.status}
                    </p>
                    <p className="text-muted-foreground text-xs">
                      Válidas: {batch.validRows} · Erros: {batch.errorRows} ·
                      Duplicados: {batch.duplicateRows} · Executadas:{' '}
                      {batch.executedRows}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {(batch.status === 'DRAFT' ||
                      batch.status === 'VALIDATED' ||
                      batch.status === 'READY') && (
                      <Button
                        disabled={createMigrationMutation.isPending}
                        onClick={() => correctMigrationBatch(batch)}
                        size="sm"
                        type="button"
                        variant="outline"
                      >
                        Corrigir em novo lote
                      </Button>
                    )}
                    {(batch.status === 'DRAFT' ||
                      batch.status === 'VALIDATED') && (
                      <Button
                        disabled={validateMigrationMutation.isPending}
                        onClick={() =>
                          validateMigrationMutation.mutate(batch.id)
                        }
                        size="sm"
                        type="button"
                        variant="outline"
                      >
                        Validar
                      </Button>
                    )}
                    {batch.status === 'READY' && (
                      <Button
                        disabled={executeMigrationMutation.isPending}
                        onClick={() => {
                          if (
                            window.confirm('Executar este lote de migração?')
                          ) {
                            executeMigrationMutation.mutate(batch.id);
                          }
                        }}
                        size="sm"
                        type="button"
                      >
                        Executar
                      </Button>
                    )}
                    {batch.status === 'EXECUTED' && (
                      <Button
                        disabled={rollbackMigrationMutation.isPending}
                        onClick={() => {
                          if (
                            window.confirm(
                              'Reverter este lote? Isto só funciona antes de existirem operações ligadas aos membros.',
                            )
                          ) {
                            rollbackMigrationMutation.mutate(batch.id);
                          }
                        }}
                        size="sm"
                        type="button"
                        variant="outline"
                      >
                        Reverter
                      </Button>
                    )}
                  </div>
                </div>
                {batch.rows && <MigrationErrors rows={batch.rows} />}
              </article>
            ))}
          </CardContent>
        </Card>
      )}

      {isSuperAdmin && <SupportInbox />}
    </div>
  );
}
