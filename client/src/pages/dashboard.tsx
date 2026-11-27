import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  fetchReceptionDashboard,
  type ReceptionAlert,
} from '@/features/reception/api';
import MembershipStatusBadge from '@/features/reception/membership-status';

function AlertRow({ alert }: { alert: ReceptionAlert }) {
  const isGrace = alert.membership.status === 'GRACE';
  const graceDay = 1 - alert.daysUntilEnd;
  return (
    <article className="flex flex-col gap-2 border-b py-3 last:border-b-0 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <p className="font-medium">{alert.member.name}</p>
        <p className="text-muted-foreground text-sm">
          {alert.member.memberCode}
          {alert.member.phone ? ` · ${alert.member.phone}` : ''}
        </p>
      </div>
      <div className="flex items-center gap-2">
        <MembershipStatusBadge status={alert.membership.status} />
        <span className="text-muted-foreground text-sm">
          {isGrace
            ? `Grace day ${graceDay} of 5`
            : `${alert.daysUntilEnd} day(s) left`}
        </span>
      </div>
    </article>
  );
}

export default function Dashboard() {
  const dashboardQuery = useQuery({
    queryKey: ['reception-dashboard'],
    queryFn: fetchReceptionDashboard,
    refetchInterval: 60_000,
  });
  const dashboard = dashboardQuery.data;

  return (
    <div className="grid gap-6 px-4 lg:px-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Dashboard</h1>
        <p className="text-muted-foreground">
          Reception overview for {dashboard?.date ?? 'today'}.
        </p>
      </div>

      {dashboardQuery.isError && (
        <p className="text-destructive" role="alert">
          {dashboardQuery.error instanceof Error
            ? dashboardQuery.error.message
            : 'Unable to load the reception dashboard.'}
        </p>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardHeader><CardTitle className="text-sm">Registered members</CardTitle></CardHeader>
          <CardContent className="text-3xl font-bold">{dashboard?.members ?? '—'}</CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-sm">Currently present</CardTitle></CardHeader>
          <CardContent className="text-3xl font-bold">{dashboard?.present ?? '—'}</CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-sm">Expiring in 7 days</CardTitle></CardHeader>
          <CardContent className="text-3xl font-bold text-yellow-700">
            {dashboard?.expiring ?? '—'}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-sm">In grace period</CardTitle></CardHeader>
          <CardContent className="text-3xl font-bold text-amber-900">
            {dashboard?.inGrace ?? '—'}
          </CardContent>
        </Card>
      </div>

      {dashboard?.revenueToday !== undefined && (
        <Card>
          <CardHeader><CardTitle className="text-sm">Revenue today</CardTitle></CardHeader>
          <CardContent className="text-2xl font-bold">
            {dashboard.revenueToday} MZN
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Membership alerts</CardTitle>
          <p className="text-muted-foreground text-sm">
            Expiring members are yellow. Grace-period access is shown in brown.
          </p>
        </CardHeader>
        <CardContent>
          {dashboardQuery.isPending && <p>Loading membership alerts...</p>}
          {dashboard?.alerts.length === 0 && (
            <p className="text-muted-foreground">No memberships need attention.</p>
          )}
          {dashboard?.alerts.map((alert) => (
            <AlertRow alert={alert} key={alert.membership.id} />
          ))}
          {(dashboard?.expiring ?? 0) + (dashboard?.inGrace ?? 0) > 0 && (
            <Link className="mt-4 inline-block text-sm underline" to="/members">
              Open member list
            </Link>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
