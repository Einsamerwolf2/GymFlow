import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import type { PaymentReceipt } from './api';

const paymentMethodLabels: Record<PaymentReceipt['paymentMethod'], string> = {
  CASH: 'Dinheiro',
  POS: 'POS',
  MPESA: 'M-Pesa',
  EMOLA: 'e-Mola',
  BANK_TRANSFER: 'Transferência bancária',
};

function formatAmount(amount: string): string {
  return new Intl.NumberFormat('pt-MZ', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(amount));
}

function formatPaidAt(value: string): string {
  return new Intl.DateTimeFormat('pt-MZ', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Africa/Maputo',
  }).format(new Date(value));
}

function receiptText(receipt: PaymentReceipt): string {
  const lines = [
    receipt.gymName,
    'RECIBO ELETRÓNICO DE PAGAMENTO',
    `Recibo: ${receipt.receiptCode}`,
    `Cliente: ${receipt.customerName}`,
    ...(receipt.customerCode
      ? [`Código de membro: ${receipt.customerCode}`]
      : []),
    `Serviço: ${receipt.service}`,
    ...receipt.items.map(
      (item) =>
        `${item.quantity} × ${item.name}: ${formatAmount(item.amount)} MZN`,
    ),
    `Total pago: ${formatAmount(receipt.amount)} MZN`,
    `Pagamento: ${paymentMethodLabels[receipt.paymentMethod]}`,
    `Data e hora: ${formatPaidAt(receipt.paidAt)}`,
    ...(receipt.periodStart && receipt.periodEnd
      ? [`Período: ${receipt.periodStart} a ${receipt.periodEnd}`]
      : []),
    ...(receipt.externalReference
      ? [`Referência: ${receipt.externalReference}`]
      : []),
    'Obrigado pela preferência.',
  ];
  return lines.join('\n');
}

export function PaymentReceiptModal({
  receipt,
  onClose,
}: {
  receipt: PaymentReceipt | null;
  onClose: () => void;
}) {
  if (!receipt) {
    return null;
  }
  return <PaymentReceiptContent onClose={onClose} receipt={receipt} />;
}

function PaymentReceiptContent({
  receipt,
  onClose,
}: {
  receipt: PaymentReceipt;
  onClose: () => void;
}) {
  const [isSharing, setIsSharing] = useState(false);

  async function shareReceipt() {
    setIsSharing(true);
    try {
      const text = receiptText(receipt);
      if (navigator.share) {
        await navigator.share({
          title: `Recibo ${receipt.receiptCode}`,
          text,
        });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(text);
        toast.success(
          'Recibo copiado. Já pode colá-lo numa mensagem ou no WhatsApp.',
        );
      } else {
        const file = new Blob([text], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(file);
        const link = document.createElement('a');
        link.href = url;
        link.download = `${receipt.receiptCode}.txt`;
        link.click();
        URL.revokeObjectURL(url);
        toast.success('Recibo guardado como ficheiro de texto.');
      }
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        return;
      }
      toast.error(
        error instanceof Error
          ? error.message
          : 'Não foi possível partilhar o recibo.',
      );
    } finally {
      setIsSharing(false);
    }
  }

  return (
    <div
      className="receipt-modal-overlay receipt-no-print"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <section
        aria-labelledby="payment-receipt-title"
        aria-modal="true"
        className="receipt-modal"
        role="dialog"
      >
        <header className="receipt-modal-header">
          <div>
            <p className="text-sm font-semibold">Pagamento confirmado</p>
            <h2 className="text-muted-foreground text-sm">
              Recibo pronto para imprimir ou partilhar
            </h2>
          </div>
          <Button onClick={onClose} type="button" variant="ghost">
            Fechar
          </Button>
        </header>

        <article className="payment-receipt" data-payment-receipt>
          <div className="receipt-accent" />
          <header className="receipt-brand">
            <p className="receipt-kicker">RECIBO ELETRÓNICO</p>
            <h1 id="payment-receipt-title">{receipt.gymName}</h1>
            <p className="receipt-code">{receipt.receiptCode}</p>
          </header>

          <div className="receipt-status">PAGAMENTO CONFIRMADO</div>

          <section className="receipt-section">
            <p className="receipt-label">Recebemos de</p>
            <p className="receipt-value">{receipt.customerName}</p>
            {receipt.customerCode && (
              <p className="receipt-muted">
                Código de membro: {receipt.customerCode}
              </p>
            )}
          </section>

          <section className="receipt-section">
            <p className="receipt-label">Serviço adquirido</p>
            <p className="receipt-value">{receipt.service}</p>
            {receipt.items.map((item, index) => (
              <div className="receipt-line" key={`${item.name}-${index}`}>
                <span>
                  {item.quantity} × {item.name}
                </span>
                <span>{formatAmount(item.amount)} MZN</span>
              </div>
            ))}
            {receipt.periodStart && receipt.periodEnd && (
              <p className="receipt-muted">
                Período: {receipt.periodStart} a {receipt.periodEnd}
              </p>
            )}
          </section>

          <section className="receipt-total">
            <span>Total pago</span>
            <strong>{formatAmount(receipt.amount)} MZN</strong>
          </section>

          <section className="receipt-details">
            <div>
              <p className="receipt-label">Método de pagamento</p>
              <p>{paymentMethodLabels[receipt.paymentMethod]}</p>
            </div>
            <div>
              <p className="receipt-label">Data e hora</p>
              <p>{formatPaidAt(receipt.paidAt)}</p>
            </div>
            {receipt.externalReference && (
              <div>
                <p className="receipt-label">Referência</p>
                <p>{receipt.externalReference}</p>
              </div>
            )}
          </section>

          <footer className="receipt-footer">
            Guarde este recibo como comprovativo do pagamento.
            <br />
            Obrigado pela preferência.
          </footer>
        </article>

        <div className="receipt-actions">
          <Button
            onClick={() => window.print()}
            type="button"
            variant="outline"
          >
            Imprimir
          </Button>
          <Button
            disabled={isSharing}
            onClick={() => void shareReceipt()}
            type="button"
          >
            {isSharing ? 'A preparar…' : 'Partilhar recibo'}
          </Button>
        </div>
      </section>
    </div>
  );
}
