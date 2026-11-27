import { useQuery } from '@tanstack/react-query';
import { Activity } from 'lucide-react';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { fetchPlatformOverview } from '@/features/reception/api';

function Stat({
  label,
  value,
  alert = false,
}: {
  label: string;
  value: number | string;
  alert?: boolean;
}) {
  return (
    <div className="rounded-md border p-3">
      <p className="text-muted-foreground text-xs">{label}</p>
      <p
        className={`text-2xl font-semibold ${alert ? 'text-destructive' : ''}`}
      >
        {value}
      </p>
    </div>
  );
}

export function PlatformOverview() {
  const overview = useQuery({
    queryKey: ['management', 'overview'],
    queryFn: fetchPlatformOverview,
    refetchInterval: 60_000,
  });
  const data = overview.data;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Activity className="size-5" />
          Visão geral da plataforma
        </CardTitle>
        <CardDescription>
          Estado dos ginásios, do suporte e das instalações ligadas. Atualiza
          a cada minuto.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {overview.isPending && <p>A carregar...</p>}
        {overview.isError && (
          <p className="text-destructive text-sm">
            Não foi possível carregar a visão geral.
          </p>
        )}
        {data && (
          <>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="Pedidos em aberto" value={data.support.open} />
              <Stat
                alert={data.support.unassigned > 0}
                label="Sem responsável"
                value={data.support.unassigned}
              />
              <Stat
                alert={data.support.overdue > 0}
                label={`Sem resposta há mais de ${data.support.slaHours} h`}
                value={data.support.overdue}
              />
              <Stat
                alert={data.support.failedEmails > 0}
                label="Emails com falha de envio"
                value={data.support.failedEmails}
              />
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-muted-foreground text-xs">
                  <tr>
                    <th className="py-1 pr-3">Ginásio</th>
                    <th className="pr-3">Membros</th>
                    <th className="pr-3">Planos ativos</th>
                    <th className="pr-3">Receita 30 dias</th>
                    <th className="pr-3">Equipa ativa</th>
                    <th>Pedidos abertos</th>
                  </tr>
                </thead>
                <tbody>
                  {data.gyms.map((gym) => (
                    <tr className="border-t" key={gym.id}>
                      <td className="py-1 pr-3 font-medium">{gym.name}</td>
                      <td className="pr-3">{gym.members}</td>
                      <td className="pr-3">{gym.activeMemberships}</td>
                      <td className="pr-3">{gym.revenueLast30Days}</td>
                      <td className="pr-3">{gym.activeStaff}</td>
                      <td>{gym.openTickets}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="grid gap-1 text-sm">
              <p className="font-medium">Instalações ligadas à central</p>
              {data.sources.length === 0 && (
                <p className="text-muted-foreground text-xs">
                  Nenhuma origem ativa.
                </p>
              )}
              {data.sources.map((source) => (
                <p key={source.id}>
                  {source.name} ·{' '}
                  {source.lastSeenAt
                    ? `visto ${new Date(source.lastSeenAt).toLocaleString('pt-PT')}`
                    : 'nunca sincronizou'}
                  {source.stale && (
                    <span className="text-destructive"> · sem contacto há 24 h</span>
                  )}
                </p>
              ))}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
