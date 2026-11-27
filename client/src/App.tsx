import {
  Component,
  lazy,
  Suspense,
  useEffect,
  useState,
  type ErrorInfo,
  type PropsWithChildren,
} from 'react';
import AppLayout from './components/ui/applayout';
import { ThemeProvider } from './lib/themecontext';
import { QueryClientProvider } from '@tanstack/react-query';
import { QueryClient } from '@tanstack/query-core';
import {
  BrowserRouter as Router,
  Routes,
  Route,
  Navigate,
} from 'react-router-dom';
import ProtectedRoute from './lib/protectedroute';
import ThemedToaster from './lib/themedtoaster';
import ActivateInstallation from './pages/activate-installation';
import { getInstallationActivationStatus } from './features/reception/api';
import useUser from './features/auth/useUser';

const Dashboard = lazy(() => import('./pages/dashboard'));
const Members = lazy(() => import('./pages/members'));
const Checkin = lazy(() => import('./pages/checkin'));
const Payments = lazy(() => import('./pages/payments'));
const Products = lazy(() => import('./pages/products'));
const Settings = lazy(() => import('./pages/settings'));
const Login = lazy(() => import('./pages/login'));
const Promo = lazy(() => import('./pages/promo'));
const ChangeCredential = lazy(() => import('./pages/change-credential'));
const Help = lazy(() => import('./pages/help'));
const Management = lazy(() => import('./pages/management'));

class RouteErrorBoundary extends Component<
  PropsWithChildren,
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('GymFlow page failed to load:', error, info.componentStack);
  }

  render() {
    if (this.state.failed) {
      return (
        <main className="bg-background flex min-h-screen flex-col items-center justify-center gap-4 p-4 text-center">
          <p role="alert">
            Não foi possível carregar esta página. Recarregue o GymFlow para
            tentar novamente.
          </p>
          <button
            className="rounded-md border px-4 py-2"
            onClick={() => window.location.reload()}
            type="button"
          >
            Recarregar
          </button>
        </main>
      );
    }
    return this.props.children;
  }
}

function HomeRedirect() {
  const user = useUser();
  return (
    <Navigate
      replace
      to={
        user?.role === 'SUPER_ADMIN' || user?.role === 'SUPPORT_AGENT'
          ? '/management'
          : '/dashboard'
      }
    />
  );
}

function DesktopActivationGate({ children }: PropsWithChildren) {
  const isDesktop = Boolean(window.gymflowDesktop);
  const [status, setStatus] = useState<
    'checking' | 'active' | 'required' | 'error'
  >(isDesktop ? 'checking' : 'active');
  const [statusError, setStatusError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    if (!isDesktop) {
      return;
    }

    let isCurrent = true;
    setStatus('checking');
    setStatusError(null);
    void getInstallationActivationStatus()
      .then((active) => {
        if (isCurrent) {
          setStatus(active ? 'active' : 'required');
        }
      })
      .catch((error: unknown) => {
        if (isCurrent) {
          setStatus('error');
          setStatusError(
            error instanceof Error
              ? error.message
              : 'Não foi possível verificar a ativação.',
          );
        }
      });

    return () => {
      isCurrent = false;
    };
  }, [isDesktop, retryCount]);

  if (status === 'active') {
    return children;
  }
  if (status === 'checking') {
    return (
      <main
        aria-live="polite"
        className="bg-background text-muted-foreground flex min-h-screen items-center justify-center"
      >
        A verificar a ativação do GymFlow...
      </main>
    );
  }
  return (
    <ActivateInstallation
      onActivated={() => setStatus('active')}
      onRetry={() => setRetryCount((count) => count + 1)}
      statusError={status === 'error' ? statusError : null}
    />
  );
}

const queryClient: QueryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60 * 1000,
      gcTime: 1000 * 60 * 60 * 24,
    },
  },
});
export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <DesktopActivationGate>
          <Router>
            <RouteErrorBoundary>
              <Suspense
                fallback={
                  <main
                    aria-live="polite"
                    className="bg-background text-muted-foreground flex min-h-screen items-center justify-center"
                  >
                    A carregar o GymFlow...
                  </main>
                }
              >
                <Routes>
                  <Route
                    element={
                      <ProtectedRoute>
                        <AppLayout />
                      </ProtectedRoute>
                    }
                  >
                    <Route element={<HomeRedirect />} index />
                    <Route
                      element={
                        <ProtectedRoute permission="dashboard">
                          <Dashboard />
                        </ProtectedRoute>
                      }
                      path="/dashboard"
                    />
                    <Route
                      element={
                        <ProtectedRoute permission="members">
                          <Members />
                        </ProtectedRoute>
                      }
                      path="/members"
                    />
                    <Route
                      element={
                        <ProtectedRoute permission="check-in">
                          <Checkin />
                        </ProtectedRoute>
                      }
                      path="/check-in"
                    />
                    <Route
                      element={
                        <ProtectedRoute permission="payments">
                          <Payments />
                        </ProtectedRoute>
                      }
                      path="/payments"
                    />
                    <Route
                      element={
                        <ProtectedRoute permission="products">
                          <Products />
                        </ProtectedRoute>
                      }
                      path="/products"
                    />
                    <Route
                      element={
                        <ProtectedRoute permission="settings">
                          <Settings />
                        </ProtectedRoute>
                      }
                      path="/settings"
                    />
                    <Route
                      element={
                        <ProtectedRoute permission="management">
                          <Management />
                        </ProtectedRoute>
                      }
                      path="/management"
                    />
                    <Route
                      element={
                        <ProtectedRoute permission="promo">
                          <Promo />
                        </ProtectedRoute>
                      }
                      path="/promo"
                    />
                  </Route>
                  <Route element={<Login />} path="/login" />
                  <Route element={<Help />} path="/help" />
                  <Route
                    element={
                      <ProtectedRoute credentialChangeOnly>
                        <ChangeCredential />
                      </ProtectedRoute>
                    }
                    path="/change-credential"
                  />
                </Routes>
              </Suspense>
            </RouteErrorBoundary>
            <ThemedToaster />
          </Router>
        </DesktopActivationGate>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
