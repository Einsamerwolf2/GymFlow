import { useEffect, useState, type FormEvent } from 'react';
import { KeyRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  activateInstallation,
  normalizeApiBaseUrl,
} from '@/features/reception/api';

function formatActivationCode(value: string): string {
  const trimmed = value.replace(/\s+/g, '');
  const signedPrefix = 'GF1.';
  if (
    trimmed.length >= signedPrefix.length
      ? trimmed.startsWith(signedPrefix)
      : signedPrefix.startsWith(trimmed)
  ) {
    return trimmed.slice(0, 600);
  }
  const characters = value
    .toUpperCase()
    .replace(/[^A-HJ-NP-Z2-9]/g, '')
    .slice(0, 12);
  return [characters.slice(0, 4), characters.slice(4, 8), characters.slice(8)]
    .filter(Boolean)
    .join('-');
}

export default function ActivateInstallation({
  statusError,
  onActivated,
  onRetry,
}: {
  statusError: string | null;
  onActivated: () => void;
  onRetry: () => void;
}) {
  const isManagementDesktop =
    window.gymflowDesktop?.mode === 'management';
  const [code, setCode] = useState('');
  const [serverAddress, setServerAddress] = useState(
    localStorage.getItem('gymflow:api-url') ?? '',
  );
  const [installationId, setInstallationId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    let isCurrent = true;
    if (!window.gymflowDesktop) {
      return;
    }
    void window.gymflowDesktop
      .getInstallationCredentials()
      .then(({ installationId: id }) => {
        if (isCurrent) {
          setInstallationId(id);
        }
      })
      .catch((credentialError: unknown) => {
        if (isCurrent) {
          setError(
            credentialError instanceof Error
              ? credentialError.message
              : 'Não foi possível ler o identificador desta instalação.',
          );
        }
      });
    return () => {
      isCurrent = false;
    };
  }, []);

  async function submitActivation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setIsSubmitting(true);
    try {
      await activateInstallation(code);
      onActivated();
    } catch (activationError) {
      setError(
        activationError instanceof Error
          ? activationError.message
          : 'Não foi possível ativar esta instalação.',
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  function saveServerAddress() {
    const normalized = normalizeApiBaseUrl(serverAddress);
    if (!normalized) {
      setError('Indique um endereço HTTP ou HTTPS válido para o servidor GymFlow.');
      return;
    }
    localStorage.setItem('gymflow:api-url', normalized);
    setServerAddress(normalized);
    setError(null);
    onRetry();
  }

  return (
    <main className="bg-background flex min-h-screen items-center justify-center px-4 py-8">
      <Card className="w-full max-w-lg">
        <CardHeader>
          <div className="bg-primary/10 text-primary mb-2 flex size-11 items-center justify-center rounded-xl">
            <KeyRound className="size-5" />
          </div>
          <CardTitle>Ativação do GymFlow</CardTitle>
          <CardDescription>
            Esta instalação precisa de um código emitido pelo Super Admin do
            GymFlow. O código tem 12 caracteres, é de uso único e expira após
            15 minutos. O código fica associado a este computador e ao ginásio
            escolhido pelo Super Admin.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-5">
          <div className="bg-muted grid gap-1 rounded-md border p-3">
            <p className="text-sm font-medium">
              Identificador para o Super Admin
            </p>
            <code className="break-all text-sm">
              {installationId || 'A carregar identificador...'}
            </code>
            <p className="text-muted-foreground text-xs">
              Envie este identificador ao Super Admin. Não é o código de
              ativação nem um segredo.
            </p>
          </div>
          {isManagementDesktop && (
            <section className="grid gap-3 rounded-md border p-3">
              <label
                className="grid gap-1.5 text-sm font-medium"
                htmlFor="activation-server-address"
              >
                Endereço do servidor GymFlow
                <Input
                  autoComplete="url"
                  id="activation-server-address"
                  onChange={(event) => setServerAddress(event.target.value)}
                  placeholder="https://gymflow.exemplo/api"
                  value={serverAddress}
                />
              </label>
              <Button
                onClick={saveServerAddress}
                type="button"
                variant="outline"
              >
                Guardar endereço e verificar
              </Button>
            </section>
          )}

          {statusError && (
            <div className="border-destructive/40 bg-destructive/5 rounded-md border p-3 text-sm">
              <p role="alert">{statusError}</p>
              <Button
                className="mt-3"
                onClick={onRetry}
                type="button"
                variant="outline"
              >
                Tentar novamente
              </Button>
            </div>
          )}

          <form className="grid gap-3" onSubmit={submitActivation}>
            <label
              className="grid gap-1.5 text-sm font-medium"
              htmlFor="activation-code"
            >
              Código de ativação
              <Input
                autoCapitalize="characters"
                autoComplete="off"
                id="activation-code"
                maxLength={600}
                onChange={(event) =>
                  setCode(formatActivationCode(event.target.value))
                }
                pattern="GF1\.[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+|[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}"
                placeholder="ABCD-EFGH-JKLM ou GF1.…"
                required
                value={code}
              />
            </label>
            {error && (
              <p className="text-destructive text-sm" role="alert">
                {error}
              </p>
            )}
            <Button disabled={isSubmitting} type="submit">
              {isSubmitting ? 'A ativar...' : 'Ativar instalação'}
            </Button>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
