import type { MemberStatus } from './api';

const statusStyles: Record<MemberStatus, string> = {
  ACTIVE: 'bg-green-100 text-green-800',
  EXPIRING: 'bg-yellow-100 text-yellow-900',
  GRACE: 'bg-amber-800 text-white',
  CANCELLED: 'bg-red-100 text-red-800',
  EXPIRED: 'bg-red-100 text-red-800',
  SUSPENDED: 'bg-slate-200 text-slate-800',
  UNPAID: 'bg-slate-200 text-slate-800',
  UPCOMING: 'bg-blue-100 text-blue-800',
};

const statusLabels: Record<MemberStatus, string> = {
  ACTIVE: 'Active',
  EXPIRING: 'Expires soon',
  GRACE: 'Grace period',
  CANCELLED: 'Cancelled',
  EXPIRED: 'Expired',
  SUSPENDED: 'Suspended',
  UNPAID: 'Unpaid',
  UPCOMING: 'Upcoming',
};

export default function MembershipStatusBadge({
  status,
}: {
  status: MemberStatus;
}) {
  return (
    <span
      className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${statusStyles[status]}`}
    >
      {statusLabels[status]}
    </span>
  );
}
