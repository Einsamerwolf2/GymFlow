import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { fetchLockedAccounts, unlockAccount } from '@/features/reception/api';

export function LockedAccounts() {
  const queryClient = useQueryClient();
  const locked = useQuery({
    queryKey: ['management', 'locked-accounts'],
    queryFn: fetchLockedAccounts,
    refetchInterval: 30_000,
  });
  const unlock = useMutation({
    mutationFn: unlockAccount,
    onSuccess: async () => {
      toast.success('Conta desbloqueada.');
      await queryClient.invalidateQueries({
        queryKey: ['management', 'locked-accounts'],
      });
    },
    onError: (error) =>
      toast.error(
        error instanceof Error ? error.message : 'Não foi possível desbloquear.',
      ),
  });

  if (!locked.data?.length) {
    return null;
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>Contas bloqueadas</CardTitle>
        <CardDescription>
          Bloqueadas após 3 tentativas falhadas. Confirme a identidade da pessoa
          antes de desbloquear.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-2">
        {locked.data.map((account) => (
          <div
            className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm"
            key={account.id}
          >
            <span>
              {account.username} · {account.role} · {account.gym.name}
            </span>
            <Button
              disabled={unlock.isPending}
              onClick={() => unlock.mutate(account.id)}
              size="sm"
              type="button"
            >
              Desbloquear
            </Button>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
