import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { ListPager } from '@/components/list-pager';
import { useMemo, useState } from 'react';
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
  createProduct,
  createProductSale,
  fetchMembers,
  fetchOpenProductCharges,
  fetchProducts,
  fetchProductSales,
  settleProductCharge,
  updateProduct,
  type PaymentMethod,
  type PaymentReceipt,
  type Product,
  type ProductSale,
} from '@/features/reception/api';

const paymentMethods: { value: PaymentMethod; label: string }[] = [
  { value: 'CASH', label: 'Dinheiro' },
  { value: 'POS', label: 'POS' },
  { value: 'MPESA', label: 'M-Pesa' },
  { value: 'EMOLA', label: 'e-Mola' },
  { value: 'BANK_TRANSFER', label: 'Transferência bancária' },
];

type ProductForm = {
  sku: string;
  name: string;
  description: string;
  price: string;
  stockQuantity: string;
};

const emptyProductForm: ProductForm = {
  sku: '',
  name: '',
  description: '',
  price: '',
  stockQuantity: '0',
};

function money(value: string | number): string {
  return new Intl.NumberFormat('pt-MZ', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(value));
}

function saleLabel(sale: ProductSale): string {
  return sale.items
    .map((item) => `${item.quantity} × ${item.productName}`)
    .join(', ');
}

export default function Products() {
  const user = useUser();
  const queryClient = useQueryClient();
  const canManage = Boolean(
    user && ['SUPER_ADMIN', 'ADMIN', 'MANAGER'].includes(user.role),
  );
  const canSell = Boolean(
    user && ['SUPER_ADMIN', 'ADMIN', 'RECEPTIONIST'].includes(user.role),
  );
  const canReadSales = canManage;

  const [productForm, setProductForm] = useState<ProductForm>(emptyProductForm);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [cart, setCart] = useState<{ productId: number; quantity: number }[]>(
    [],
  );
  const [memberSearch, setMemberSearch] = useState('');
  const [selectedMemberId, setSelectedMemberId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [saleMode, setSaleMode] = useState<'PAY_NOW' | 'ON_ACCOUNT'>('PAY_NOW');
  const [saleMethod, setSaleMethod] = useState<PaymentMethod>('CASH');
  const [receiptNumber, setReceiptNumber] = useState('');
  const [settlementMethod, setSettlementMethod] =
    useState<PaymentMethod>('CASH');
  const [receipt, setReceipt] = useState<PaymentReceipt | null>(null);

  const productsQuery = useQuery({
    queryKey: ['products'],
    queryFn: fetchProducts,
  });
  const membersQuery = useQuery({
    queryKey: ['members', memberSearch],
    queryFn: () => fetchMembers(memberSearch),
    enabled: canSell && memberSearch.trim().length >= 2,
  });
  const chargesQuery = useQuery({
    queryKey: ['product-account-charges', selectedMemberId],
    queryFn: () => fetchOpenProductCharges(Number(selectedMemberId)),
    enabled: canSell && Boolean(selectedMemberId),
  });
  const [salesPage, setSalesPage] = useState(1);
  const salesQuery = useQuery({
    queryKey: ['product-sales', salesPage],
    queryFn: () => fetchProductSales(salesPage),
    placeholderData: keepPreviousData,
    enabled: canReadSales,
  });

  const cartTotal = useMemo(() => {
    const cents = cart.reduce((total, item) => {
      const product = productsQuery.data?.find(
        (candidate) => candidate.id === item.productId,
      );
      return (
        total + Math.round(Number(product?.price ?? 0) * 100) * item.quantity
      );
    }, 0);
    return (cents / 100).toFixed(2);
  }, [cart, productsQuery.data]);

  const saveProductMutation = useMutation({
    mutationFn: async (input: ProductForm) => {
      const productInput = {
        sku: input.sku.trim(),
        name: input.name.trim(),
        description: input.description.trim(),
        price: input.price,
        stockQuantity: Number(input.stockQuantity),
      };
      return editingProduct
        ? updateProduct(editingProduct.id, productInput)
        : createProduct(productInput);
    },
    onSuccess: async () => {
      setProductForm(emptyProductForm);
      setEditingProduct(null);
      await queryClient.invalidateQueries({ queryKey: ['products'] });
      toast.success('Produto guardado.');
    },
    onError: (error) => {
      toast.error(
        error instanceof Error
          ? error.message
          : 'Não foi possível guardar o produto.',
      );
    },
  });
  const productStatusMutation = useMutation({
    mutationFn: (product: Product) =>
      updateProduct(product.id, { isActive: !product.isActive }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['products'] });
      toast.success('Estado do produto atualizado.');
    },
    onError: (error) => {
      toast.error(
        error instanceof Error
          ? error.message
          : 'Não foi possível atualizar o estado do produto.',
      );
    },
  });
  const saleMutation = useMutation({
    mutationFn: () =>
      createProductSale({
        mode: saleMode,
        ...(selectedMemberId ? { memberId: Number(selectedMemberId) } : {}),
        ...(saleMode === 'PAY_NOW' && !selectedMemberId
          ? { customerName: customerName.trim() }
          : {}),
        items: cart,
        ...(saleMode === 'PAY_NOW'
          ? { method: saleMethod, receiptNumber }
          : {}),
      }),
    onSuccess: async (sale) => {
      if (sale.receipt) {
        setReceipt(sale.receipt);
      }
      setCart([]);
      setCustomerName('');
      setReceiptNumber('');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['products'] }),
        queryClient.invalidateQueries({ queryKey: ['product-sales'] }),
        queryClient.invalidateQueries({
          queryKey: ['product-account-charges', selectedMemberId],
        }),
        queryClient.invalidateQueries({ queryKey: ['reception-dashboard'] }),
      ]);
      toast.success(
        sale.status === 'ON_ACCOUNT'
          ? `Venda adicionada à conta. Vencimento: ${sale.dueAt}.`
          : `Venda concluída: ${money(sale.total)} MZN.`,
      );
    },
    onError: (error) => {
      toast.error(
        error instanceof Error
          ? error.message
          : 'Não foi possível concluir a venda.',
      );
    },
  });
  const settleMutation = useMutation({
    mutationFn: (saleId: number) =>
      settleProductCharge(saleId, { method: settlementMethod }),
    onSuccess: async (sale) => {
      if (sale.receipt) {
        setReceipt(sale.receipt);
      }
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ['product-account-charges', selectedMemberId],
        }),
        queryClient.invalidateQueries({ queryKey: ['product-sales'] }),
        queryClient.invalidateQueries({ queryKey: ['reception-dashboard'] }),
      ]);
      toast.success('Dívida do produto liquidada.');
    },
    onError: (error) => {
      toast.error(
        error instanceof Error
          ? error.message
          : 'Não foi possível liquidar a dívida.',
      );
    },
  });

  function addToCart(product: Product) {
    if (!product.isActive || product.stockQuantity < 1) {
      return;
    }
    setCart((current) => {
      const existing = current.find((item) => item.productId === product.id);
      if (existing) {
        if (existing.quantity >= product.stockQuantity) {
          toast.error('A quantidade no carrinho excede o stock disponível.');
          return current;
        }
        return current.map((item) =>
          item.productId === product.id
            ? { ...item, quantity: item.quantity + 1 }
            : item,
        );
      }
      return [...current, { productId: product.id, quantity: 1 }];
    });
  }

  function setCartQuantity(productId: number, quantity: number) {
    setCart((current) =>
      quantity < 1
        ? current.filter((item) => item.productId !== productId)
        : current.map((item) =>
            item.productId === productId ? { ...item, quantity } : item,
          ),
    );
  }

  function selectProductToEdit(product: Product) {
    setEditingProduct(product);
    setProductForm({
      sku: product.sku ?? '',
      name: product.name,
      description: product.description ?? '',
      price: product.price,
      stockQuantity: String(product.stockQuantity),
    });
  }

  function submitProduct(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    saveProductMutation.mutate(productForm);
  }

  return (
    <>
      <div className="grid gap-6 px-4 lg:px-6">
        <header>
          <h1 className="text-3xl font-bold tracking-tight">
            Produtos e vendas
          </h1>
          <p className="text-muted-foreground">
            Gerir stock, vender no balcão ou lançar produtos na conta de um
            membro.
          </p>
        </header>

        <div className="grid gap-6 xl:grid-cols-[minmax(0,1.2fr)_minmax(20rem,0.8fr)]">
          <Card>
            <CardHeader>
              <CardTitle>Produtos disponíveis</CardTitle>
              <CardDescription>
                O stock é validado novamente pelo servidor ao confirmar cada
                venda.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3">
              {productsQuery.isError && (
                <p className="text-destructive text-sm">
                  {productsQuery.error instanceof Error
                    ? productsQuery.error.message
                    : 'Não foi possível carregar os produtos.'}
                </p>
              )}
              {productsQuery.data?.length === 0 && (
                <p className="text-muted-foreground text-sm">
                  Ainda não há produtos. Um gerente pode adicionar o primeiro
                  produto.
                </p>
              )}
              {productsQuery.data?.map((product) => {
                const cartItem = cart.find(
                  (item) => item.productId === product.id,
                );
                return (
                  <article
                    className="flex flex-wrap items-center justify-between gap-3 border-b pb-3 last:border-b-0"
                    key={product.id}
                  >
                    <div className="min-w-0">
                      <p className="font-medium">{product.name}</p>
                      <p className="text-muted-foreground text-sm">
                        {product.sku ? `${product.sku} · ` : ''}
                        {money(product.price)} MZN · stock{' '}
                        {product.stockQuantity}
                      </p>
                      {!product.isActive && (
                        <p className="text-muted-foreground text-xs">Inativo</p>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      {canSell && (
                        <>
                          <Button
                            disabled={
                              !product.isActive || product.stockQuantity < 1
                            }
                            onClick={() => addToCart(product)}
                            type="button"
                            variant="outline"
                          >
                            Adicionar
                          </Button>
                          {cartItem && (
                            <Input
                              aria-label={`Quantidade de ${product.name}`}
                              className="w-20"
                              max={product.stockQuantity}
                              min={0}
                              onChange={(event) =>
                                setCartQuantity(
                                  product.id,
                                  Number(event.target.value),
                                )
                              }
                              type="number"
                              value={cartItem.quantity}
                            />
                          )}
                        </>
                      )}
                      {canManage && (
                        <>
                          <Button
                            onClick={() => selectProductToEdit(product)}
                            type="button"
                            variant="ghost"
                          >
                            Editar
                          </Button>
                          <Button
                            disabled={productStatusMutation.isPending}
                            onClick={() =>
                              productStatusMutation.mutate(product)
                            }
                            type="button"
                            variant="ghost"
                          >
                            {product.isActive ? 'Desativar' : 'Ativar'}
                          </Button>
                        </>
                      )}
                    </div>
                  </article>
                );
              })}
            </CardContent>
          </Card>

          {canSell && (
            <Card>
              <CardHeader>
                <CardTitle>Caixa</CardTitle>
                <CardDescription>
                  Cobrar agora ou lançar o total para a próxima renovação do
                  membro.
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-4">
                <p className="text-muted-foreground text-sm">
                  Se a ligação falhar depois de confirmar uma venda ou
                  liquidação, não volte a cobrar sem verificar o histórico ou
                  pedir ao gerente que confirme. Esta versão não permite
                  cancelar vendas nem registar devoluções.
                </p>
                <label
                  className="grid gap-1 text-sm font-medium"
                  htmlFor="sale-member-search"
                >
                  Pesquisar membro (opcional para pagamento imediato)
                  <Input
                    id="sale-member-search"
                    onChange={(event) => {
                      setMemberSearch(event.target.value);
                      setSelectedMemberId('');
                    }}
                    placeholder="Nome, telefone ou código"
                    value={memberSearch}
                  />
                </label>
                {memberSearch.trim().length >= 2 && (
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
                      value={selectedMemberId}
                    >
                      <option value="">Venda sem associar membro</option>
                      {membersQuery.data?.members.map((member) => (
                        <option key={member.id} value={member.id}>
                          {member.memberCode} — {member.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {saleMode === 'PAY_NOW' && !selectedMemberId && (
                  <label
                    className="grid gap-1 text-sm font-medium"
                    htmlFor="sale-customer-name"
                  >
                    Nome do cliente
                    <Input
                      autoComplete="name"
                      id="sale-customer-name"
                      maxLength={150}
                      onChange={(event) => setCustomerName(event.target.value)}
                      required
                      value={customerName}
                    />
                  </label>
                )}

                <div className="grid gap-2 text-sm">
                  <label className="flex items-center gap-2">
                    <input
                      checked={saleMode === 'PAY_NOW'}
                      name="sale-mode"
                      onChange={() => setSaleMode('PAY_NOW')}
                      type="radio"
                    />
                    Pagar agora
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      checked={saleMode === 'ON_ACCOUNT'}
                      name="sale-mode"
                      onChange={() => setSaleMode('ON_ACCOUNT')}
                      type="radio"
                    />
                    Lançar na conta do membro
                  </label>
                </div>

                {saleMode === 'PAY_NOW' ? (
                  <>
                    <label
                      className="grid gap-1 text-sm font-medium"
                      htmlFor="product-sale-method"
                    >
                      Método de pagamento
                      <select
                        className="border-input bg-background h-9 rounded-md border px-3 text-sm"
                        id="product-sale-method"
                        onChange={(event) =>
                          setSaleMethod(event.target.value as PaymentMethod)
                        }
                        value={saleMethod}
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
                      htmlFor="product-sale-receipt"
                    >
                      Número do comprovativo (opcional)
                      <Input
                        id="product-sale-receipt"
                        maxLength={100}
                        onChange={(event) =>
                          setReceiptNumber(event.target.value)
                        }
                        value={receiptNumber}
                      />
                    </label>
                  </>
                ) : (
                  <p className="text-muted-foreground text-sm">
                    Só é permitido para membros com mensalidade ativa e paga. A
                    dívida vence na data de renovação e será liquidada na
                    totalidade.
                  </p>
                )}

                <div className="grid gap-2 border-t pt-3">
                  {cart.map((item) => {
                    const product = productsQuery.data?.find(
                      (candidate) => candidate.id === item.productId,
                    );
                    if (!product) {
                      return null;
                    }
                    return (
                      <div
                        className="flex justify-between gap-3 text-sm"
                        key={item.productId}
                      >
                        <span>
                          {item.quantity} × {product.name}
                        </span>
                        <span>
                          {money(Number(product.price) * item.quantity)} MZN
                        </span>
                      </div>
                    );
                  })}
                  <div className="flex justify-between font-semibold">
                    <span>Total</span>
                    <span>{money(cartTotal)} MZN</span>
                  </div>
                </div>
                <Button
                  disabled={
                    cart.length === 0 ||
                    saleMutation.isPending ||
                    (saleMode === 'ON_ACCOUNT' && !selectedMemberId)
                  }
                  onClick={() => {
                    if (
                      saleMode === 'PAY_NOW' &&
                      !selectedMemberId &&
                      !customerName.trim()
                    ) {
                      toast.error(
                        'Introduza o nome do cliente para emitir o recibo.',
                      );
                      return;
                    }
                    saleMutation.mutate();
                  }}
                >
                  {saleMutation.isPending ? 'A processar…' : 'Confirmar venda'}
                </Button>
              </CardContent>
            </Card>
          )}
        </div>

        {(canManage || canSell) && (
          <div className="grid gap-6 xl:grid-cols-2">
            {canManage && (
              <Card>
                <CardHeader>
                  <CardTitle>
                    {editingProduct ? 'Editar produto' : 'Adicionar produto'}
                  </CardTitle>
                  <CardDescription>
                    Alterações de preço só se aplicam a vendas futuras; o
                    histórico guarda o preço praticado em cada venda.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <form
                    className="grid gap-3 sm:grid-cols-2"
                    onSubmit={submitProduct}
                  >
                    <label
                      className="grid gap-1 text-sm font-medium"
                      htmlFor="product-name"
                    >
                      Nome
                      <Input
                        id="product-name"
                        maxLength={120}
                        minLength={2}
                        onChange={(event) =>
                          setProductForm({
                            ...productForm,
                            name: event.target.value,
                          })
                        }
                        required
                        value={productForm.name}
                      />
                    </label>
                    <label
                      className="grid gap-1 text-sm font-medium"
                      htmlFor="product-sku"
                    >
                      SKU (opcional)
                      <Input
                        id="product-sku"
                        maxLength={64}
                        onChange={(event) =>
                          setProductForm({
                            ...productForm,
                            sku: event.target.value,
                          })
                        }
                        value={productForm.sku}
                      />
                    </label>
                    <label
                      className="grid gap-1 text-sm font-medium"
                      htmlFor="product-price"
                    >
                      Preço (MZN)
                      <Input
                        id="product-price"
                        min="0.01"
                        onChange={(event) =>
                          setProductForm({
                            ...productForm,
                            price: event.target.value,
                          })
                        }
                        required
                        step="0.01"
                        type="number"
                        value={productForm.price}
                      />
                    </label>
                    <label
                      className="grid gap-1 text-sm font-medium"
                      htmlFor="product-stock"
                    >
                      Quantidade em stock
                      <Input
                        id="product-stock"
                        min="0"
                        onChange={(event) =>
                          setProductForm({
                            ...productForm,
                            stockQuantity: event.target.value,
                          })
                        }
                        required
                        step="1"
                        type="number"
                        value={productForm.stockQuantity}
                      />
                    </label>
                    <label
                      className="grid gap-1 text-sm font-medium sm:col-span-2"
                      htmlFor="product-description"
                    >
                      Descrição (opcional)
                      <Input
                        id="product-description"
                        maxLength={1000}
                        onChange={(event) =>
                          setProductForm({
                            ...productForm,
                            description: event.target.value,
                          })
                        }
                        value={productForm.description}
                      />
                    </label>
                    <div className="flex gap-2 sm:col-span-2">
                      <Button
                        disabled={saveProductMutation.isPending}
                        type="submit"
                      >
                        {editingProduct
                          ? 'Guardar alterações'
                          : 'Adicionar produto'}
                      </Button>
                      {editingProduct && (
                        <Button
                          onClick={() => {
                            setEditingProduct(null);
                            setProductForm(emptyProductForm);
                          }}
                          type="button"
                          variant="outline"
                        >
                          Cancelar
                        </Button>
                      )}
                    </div>
                  </form>
                </CardContent>
              </Card>
            )}

            {canSell && (
              <Card>
                <CardHeader>
                  <CardTitle>Contas pendentes do membro</CardTitle>
                  <CardDescription>
                    Selecione um membro no caixa para consultar e liquidar
                    cobranças vencíveis na renovação.
                  </CardDescription>
                </CardHeader>
                <CardContent className="grid gap-3">
                  {!selectedMemberId && (
                    <p className="text-muted-foreground text-sm">
                      Pesquise e selecione um membro na secção Caixa.
                    </p>
                  )}
                  {chargesQuery.data?.length === 0 && selectedMemberId && (
                    <p className="text-muted-foreground text-sm">
                      Sem cobranças pendentes.
                    </p>
                  )}
                  {chargesQuery.isError && (
                    <p className="text-destructive text-sm">
                      {chargesQuery.error instanceof Error
                        ? chargesQuery.error.message
                        : 'Não foi possível consultar a conta.'}
                    </p>
                  )}
                  {selectedMemberId &&
                    chargesQuery.data &&
                    chargesQuery.data.length > 0 && (
                      <label
                        className="grid gap-1 text-sm font-medium"
                        htmlFor="settlement-method"
                      >
                        Método para liquidar
                        <select
                          className="border-input bg-background h-9 rounded-md border px-3 text-sm"
                          id="settlement-method"
                          onChange={(event) =>
                            setSettlementMethod(
                              event.target.value as PaymentMethod,
                            )
                          }
                          value={settlementMethod}
                        >
                          {paymentMethods.map((method) => (
                            <option key={method.value} value={method.value}>
                              {method.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                  {chargesQuery.data?.map((charge) => (
                    <article
                      className="grid gap-2 border-b pb-3 last:border-b-0"
                      key={charge.id}
                    >
                      <div className="flex flex-wrap justify-between gap-2">
                        <div>
                          <p className="font-medium">{saleLabel(charge)}</p>
                          <p className="text-muted-foreground text-sm">
                            Vence {charge.dueAt} · {money(charge.total)} MZN
                          </p>
                        </div>
                        <Button
                          disabled={settleMutation.isPending}
                          onClick={() => settleMutation.mutate(charge.id)}
                          type="button"
                          variant="outline"
                        >
                          Liquidar
                        </Button>
                      </div>
                    </article>
                  ))}
                </CardContent>
              </Card>
            )}
          </div>
        )}

        {canReadSales && (
          <Card>
            <CardHeader>
              <CardTitle>Vendas recentes</CardTitle>
              <CardDescription>
                Vendas registadas neste ginásio, da mais recente para a mais antiga.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3">
              {salesQuery.isError && (
                <p className="text-destructive text-sm">
                  {salesQuery.error instanceof Error
                    ? salesQuery.error.message
                    : 'Não foi possível carregar o histórico de vendas.'}
                </p>
              )}
              {salesQuery.data?.items.map((sale) => (
                <article
                  className="grid gap-1 border-b pb-3 last:border-b-0 sm:grid-cols-[1fr_auto_auto]"
                  key={sale.id}
                >
                  <div>
                    <p className="font-medium">{saleLabel(sale)}</p>
                    <p className="text-muted-foreground text-xs">
                      {sale.member
                        ? `${sale.member.memberCode} · ${sale.member.name}`
                        : 'Venda de balcão'}
                    </p>
                  </div>
                  <span className="font-semibold">{money(sale.total)} MZN</span>
                  <span className="text-muted-foreground text-sm">
                    {sale.status === 'ON_ACCOUNT'
                      ? `Conta · vence ${sale.dueAt}`
                      : `${sale.paymentMethod ?? ''} · ${sale.status}`}
                  </span>
                  {sale.receipt && (
                    <Button
                      onClick={() => setReceipt(sale.receipt)}
                      size="sm"
                      type="button"
                      variant="outline"
                    >
                      Ver recibo
                    </Button>
                  )}
                </article>
              ))}
              {salesQuery.data && (
                <ListPager
                  onPageChange={setSalesPage}
                  page={salesQuery.data.page}
                  pageSize={salesQuery.data.pageSize}
                  total={salesQuery.data.total}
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
