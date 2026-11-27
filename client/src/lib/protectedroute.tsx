import useUser from '@/features/auth/useUser';
import type { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { canAccessPage, type AppPage } from '@/features/auth/page-access';

type Props = {
  children: ReactNode;
  credentialChangeOnly?: boolean;
  permission?: AppPage;
};
export default function ProtectedRoute({
  children,
  credentialChangeOnly = false,
  permission,
}: Props) {
  const user = useUser();
  if (!user || !sessionStorage.getItem('accessToken')) {
    return <Navigate to="/login" replace />;
  }
  if (credentialChangeOnly && !user.mustChangeCredential) {
    return <Navigate to="/dashboard" replace />;
  }
  if (!credentialChangeOnly && user.mustChangeCredential) {
    return <Navigate to="/change-credential" replace />;
  }
  if (permission && !canAccessPage(user.role, permission)) {
    return (
      <Navigate
        to={
          user.role === 'SUPER_ADMIN' || user.role === 'SUPPORT_AGENT'
            ? '/management'
            : '/dashboard'
        }
        replace
      />
    );
  }
  return <>{children}</>;
}
