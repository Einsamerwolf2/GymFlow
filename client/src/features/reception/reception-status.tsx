import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { checkServerReady, fetchReceptionDashboard } from './api';
import MembershipStatusBadge from './membership-status';
import { Button } from '@/components/ui/button';
import useUser from '@/features/auth/useUser';

export default function ReceptionStatus() {
  const user = useUser();
  const canViewDashboard = Boolean(
    user && ['ADMIN', 'MANAGER', 'RECEPTIONIST', 'TRAINER'].includes(user.role),
  );
  const serverQuery = useQuery({
    queryKey: ['gymflow-local-server'],
    queryFn: checkServerReady,
    retry: 3,
    retryDelay: (attempt) => Math.min(1_000 * 2 ** attempt, 5_000),
    refetchInterval: 5_000,
    enabled: canViewDashboard,
  });
  const dashboardQuery = useQuery({
    queryKey: ['reception-dashboard'],
    queryFn: fetchReceptionDashboard,
    retry: false,
    refetchInterval: 60_000,
    enabled: canViewDashboard,
  });
  const alerts = dashboardQuery.data?.alerts ?? [];

  if (!canViewDashboard) {
    return null;
  }

  return (
    <div className="grid gap-2 px-4 lg:px-6" aria-live="polite">
      {serverQuery.isError && (
        <div
          className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900"
          role="alert"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p>
              Não foi possível contactar o servidor local do ginásio. As
              operações não serão gravadas até a ligação ser restabelecida.
              Verifique se o servidor GymFlow está iniciado e se a rede local
              está disponível.
            </p>
            <Button
              disabled={serverQuery.isFetching}
              onClick={() => void serverQuery.refetch()}
              size="sm"
              type="button"
              variant="outline"
            >
              {serverQuery.isFetching ? 'A verificar...' : 'Tentar novamente'}
            </Button>
          </div>
        </div>
      )}
      {dashboardQuery.isError && !serverQuery.isError && (
        <div
          className="rounded-md border border-yellow-300 bg-yellow-50 px-3 py-2 text-sm text-yellow-900"
          role="alert"
        >
          Não foi possível actualizar os alertas dos membros. Verifique a
          ligação com o servidor do ginásio.
        </div>
      )}
      {alerts.length > 0 && (
        <section
          className="rounded-md border border-yellow-300 bg-yellow-50 p-3"
          aria-label="Membership alerts"
        >
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold text-yellow-950">
              {dashboardQuery.data?.expiring ?? 0} a expirar ·{' '}
              {dashboardQuery.data?.inGrace ?? 0} em período de tolerância
            </p>
            <Link className="text-sm underline" to="/members">
              Ver membros
            </Link>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {alerts.slice(0, 6).map((alert) => (
              <div
                className={`flex items-center justify-between gap-2 rounded-md p-2 text-sm ${
                  alert.membership.status === 'GRACE'
                    ? 'bg-amber-900 text-white'
                    : 'bg-yellow-100 text-yellow-950'
                }`}
                key={alert.membership.id}
              >
                <span className="truncate">
                  {alert.member.name} · {alert.member.memberCode}
                </span>
                <MembershipStatusBadge status={alert.membership.status} />
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
