import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { ListPager } from '@/components/list-pager';
import { useState } from 'react';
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
import { PaymentReceiptModal } from '@/features/reception/payment-receipt';
import {
  fetchMembershipPlans,
  fetchMembers,
  fetchPayments,
  sellMembership,
  type MembershipPlan,
  type Payment,
  type PaymentMethod,
  type PaymentReceipt,
} from '@/features/reception/api';

const paymentMethods: { value: PaymentMethod; label: string }[] = [
  { value: 'CASH', label: 'Dinheiro' },
  { value: 'POS', label: 'POS' },
  { value: 'MPESA', label: 'M-Pesa' },
  { value: 'EMOLA', label: 'e-Mola' },
  { value: 'BANK_TRANSFER', label: 'Transferência bancária' },
];

function isFinanceRole(role: string): boolean {
  return ['SUPER_ADMIN', 'ADMIN', 'MANAGER'].includes(role);
}

function canSellMembership(role: string): boolean {
  return ['SUPER_ADMIN', 'ADMIN', 'RECEPTIONIST'].includes(role);
}

function PaymentRow({
  payment,
  onOpenReceipt,
}: {
  payment: Payment;
  onOpenReceipt: (receipt: PaymentReceipt) => void;
}) {
  return (
    <article className="grid gap-2 border-b py-3 last:border-b-0 sm:grid-cols-[1fr_auto_auto_auto] sm:items-center sm:gap-4">
      <div>
        <p className="font-medium">{payment.member.name}</p>
        <p className="text-muted-foreground text-xs">
          {payment.member.memberCode} ·{' '}
          {paymentMethods.find((item) => item.value === payment.method)
            ?.label ?? payment.method}
          {payment.isHistoricalImport ? ' · importado do histórico' : ''}
        </p>
      </div>
      <span className="font-semibold">{payment.amount} MZN</span>
      <span className="text-muted-foreground text-sm">
        {new Intl.DateTimeFormat('pt-MZ', {
          dateStyle: 'short',
          timeStyle: 'short',
          timeZone: 'Africa/Maputo',
        }).format(new Date(payment.paidAt))}
      </span>
      {payment.receipt && (
        <Button
          onClick={() => {
            if (payment.receipt) {
              onOpenReceipt(payment.receipt);
            }
          }}
          size="sm"
          type="button"
          variant="outline"
        >
          Ver recibo
        </Button>
      )}
    </article>
  );
}

export default function Payments() {
  const user = useUser();
  const canReadPayments = user ? isFinanceRole(user.role) : false;
  const canSell = user ? canSellMembership(user.role) : false;
  const queryClient = useQueryClient();
  const [memberSearch, setMemberSearch] = useState('');
  const [selectedMemberId, setSelectedMemberId] = useState('');
  const [historySearch, setHistorySearch] = useState('');
  const [historyPage, setHistoryPage] = useState(1);
  const [selectedPlanId, setSelectedPlanId] = useState('');
  const [receipt, setReceipt] = useState<PaymentReceipt | null>(null);

  const membersQuery = useQuery({
    queryKey: ['members', memberSearch],
    queryFn: () => fetchMembers(memberSearch),
  });
  const plansQuery = useQuery({
    queryKey: ['membership-plans'],
    queryFn: fetchMembershipPlans,
    enabled: canSell,
  });
  const paymentsQuery = useQuery({
    queryKey: ['payments', historySearch, historyPage],
    queryFn: () => fetchPayments(historySearch, historyPage),
    placeholderData: keepPreviousData,
    enabled: canReadPayments,
  });
  const saleMutation = useMutation({
    mutationFn: ({
      memberId,
      planId,
      method,
      receiptNumber,
      reference,
      notes,
    }: {
      memberId: number;
      planId: number;
      method: PaymentMethod;
      receiptNumber?: string;
      reference?: string;
      notes?: string;
    }) =>
      sellMembership(memberId, {
        planId,
        method,
        receiptNumber,
        reference,
        notes,
      }),
    onSuccess: async (result) => {
      setReceipt(result.receipt);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['members'] }),
        queryClient.invalidateQueries({ queryKey: ['payments'] }),
        queryClient.invalidateQueries({ queryKey: ['reception-dashboard'] }),
      ]);
      toast.success('Pagamento confirmado. Recibo emitido.');
    },
    onError: (error) => {
      toast.error(
        error instanceof Error
          ? error.message
          : 'Não foi possível registar o pagamento.',
      );
    },
  });

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (!selectedMemberId) {
      toast.error('Seleccione primeiro um membro.');
      return;
    }
    if (!selectedPlanId) {
      toast.error('Seleccione primeiro um plano de mensalidade.');
      return;
    }
    const methodValue = String(form.get('method') ?? '');
    const selectedMethod =
      paymentMethods.find((method) => method.value === methodValue)?.value ??
      'CASH';
    saleMutation.mutate({
      memberId: Number(selectedMemberId),
      planId: Number(selectedPlanId),
      method: selectedMethod,
      receiptNumber: String(form.get('receiptNumber') ?? ''),
      reference: String(form.get('reference') ?? ''),
      notes: String(form.get('notes') ?? ''),
    });
  }

  return (
    <>
      <div className="grid gap-6 px-4 lg:px-6 xl:grid-cols-[minmax(20rem,0.8fr)_minmax(0,1.2fr)]">
        {canSell && (
          <section>
            <div className="mb-5">
              <h1 className="text-3xl font-bold tracking-tight">
                Pagamentos de mensalidades
              </h1>
              <p className="text-muted-foreground">
                Registe o pagamento e emita o recibo electrónico do membro.
              </p>
            </div>
            <Card>
              <CardHeader>
                <CardTitle>Vender uma mensalidade</CardTitle>
                <CardDescription>
                  Um método de pagamento por venda. Não são aceites pagamentos
                  parciais.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form className="grid gap-3" onSubmit={onSubmit}>
                  <p className="text-muted-foreground text-sm">
                    Se a ligação falhar depois de confirmar, não volte a cobrar
                    sem verificar o histórico. Se não tiver acesso, peça ao
                    gerente para confirmar. Cancelar uma mensalidade não devolve
                    o pagamento.
                  </p>
                  <label
                    className="grid gap-1 text-sm font-medium"
                    htmlFor="member-search"
                  >
                    Procurar membro
                    <Input
                      id="member-search"
                      onChange={(event) => setMemberSearch(event.target.value)}
                      placeholder="Nome, telefone ou código de membro"
                      value={memberSearch}
                    />
                  </label>
                  <label
                    className="grid gap-1 text-sm font-medium"
                    htmlFor="sale-member"
                  >
                    Membro
                    <select
                      className="border-input bg-background h-9 rounded-md border px-3 text-sm"
                      id="sale-member"
                      onChange={(event) =>
                        setSelectedMemberId(event.target.value)
                      }
                      required
                      value={selectedMemberId}
                    >
                      <option value="">Seleccione um membro</option>
                      {membersQuery.data?.members.map((member) => (
                        <option key={member.id} value={member.id}>
                          {member.memberCode} — {member.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label
                    className="grid gap-1 text-sm font-medium"
                    htmlFor="sale-plan"
                  >
                    Plano de mensalidade
                    <select
                      className="border-input bg-background h-9 rounded-md border px-3 text-sm"
                      id="sale-plan"
                      onChange={(event) =>
                        setSelectedPlanId(event.target.value)
                      }
                      required
                      value={selectedPlanId}
                    >
                      <option value="">Seleccione um plano</option>
                      {plansQuery.data?.map((plan: MembershipPlan) => (
                        <option key={plan.id} value={plan.id}>
                          {plan.isPromotional ? 'PROMO · ' : ''}
                          {plan.name} · {plan.months}{' '}
                          {plan.months === 1 ? 'mês' : 'meses'} · {plan.price}{' '}
                          MZN
                        </option>
                      ))}
                    </select>
                  </label>
                  {plansQuery.isError && (
                    <p className="text-destructive text-sm">
                      {plansQuery.error instanceof Error
                        ? plansQuery.error.message
                        : 'Não foi possível carregar os planos.'}
                    </p>
                  )}
                  {plansQuery.data?.length === 0 && (
                    <p className="text-muted-foreground text-sm">
                      Não há planos activos. Peça a um gerente para configurar
                      um plano.
                    </p>
                  )}
                  <label
                    className="grid gap-1 text-sm font-medium"
                    htmlFor="sale-method"
                  >
                    Método de pagamento
                    <select
                      className="border-input bg-background h-9 rounded-md border px-3 text-sm"
                      id="sale-method"
                      name="method"
                      required
                    >
                      {paymentMethods.map((method) => (
                        <option key={method.value} value={method.value}>
                          {method.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label
                    className="grid gap-1 text-sm font-medium"
                    htmlFor="receipt-number"
                  >
                    Número do comprovativo externo (opcional)
                    <Input
                      id="receipt-number"
                      maxLength={100}
                      name="receiptNumber"
                    />
                  </label>
                  <label
                    className="grid gap-1 text-sm font-medium"
                    htmlFor="payment-reference"
                  >
                    Referência da transacção
                    <Input
                      id="payment-reference"
                      maxLength={120}
                      name="reference"
                    />
                  </label>
                  <label
                    className="grid gap-1 text-sm font-medium"
                    htmlFor="payment-notes"
                  >
                    Observações
                    <Input id="payment-notes" maxLength={1000} name="notes" />
                  </label>
                  <Button
                    disabled={
                      saleMutation.isPending ||
                      plansQuery.isPending ||
                      !plansQuery.data?.length
                    }
                    type="submit"
                  >
                    {saleMutation.isPending
                      ? 'A registar…'
                      : 'Registar pagamento'}
                  </Button>
                </form>
              </CardContent>
            </Card>
          </section>
        )}

        {canReadPayments && (
          <Card className="h-fit">
            <CardHeader>
              <CardTitle>Histórico de pagamentos</CardTitle>
              <CardDescription>
                Acesso restrito a utilizadores com permissão financeira.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Input
                aria-label="Pesquisar pagamentos"
                className="mb-3"
                onChange={(event) => {
                  setHistorySearch(event.target.value);
                  setHistoryPage(1);
                }}
                placeholder="Pesquisar membro, telefone ou código"
                value={historySearch}
              />
              {paymentsQuery.isError && (
                <p className="text-destructive">
                  {paymentsQuery.error instanceof Error
                    ? paymentsQuery.error.message
                    : 'Não foi possível carregar o histórico de pagamentos.'}
                </p>
              )}
              {paymentsQuery.data?.items.length === 0 && (
                <p className="text-muted-foreground">
                  Nenhum pagamento encontrado.
                </p>
              )}
              {paymentsQuery.data?.items.map((payment) => (
                <PaymentRow
                  key={payment.id}
                  onOpenReceipt={setReceipt}
                  payment={payment}
                />
              ))}
              {paymentsQuery.data && (
                <ListPager
                  onPageChange={setHistoryPage}
                  page={paymentsQuery.data.page}
                  pageSize={paymentsQuery.data.pageSize}
                  total={paymentsQuery.data.total}
                />
              )}
            </CardContent>
          </Card>
        )}
      </div>
      <PaymentReceiptModal onClose={() => setReceipt(null)} receipt={receipt} />
    </>
  );
}
