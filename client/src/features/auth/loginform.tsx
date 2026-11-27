import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { useState } from 'react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { login } from '@/features/auth/authapi';
import { canUseReceptionistPin } from '@/features/auth/client-mode';
import { normalizeApiBaseUrl } from '@/features/reception/api';
import { loginSchema, type LoginSchema } from '@/schema/login';

export function LoginForm({
  className,
  ...props
}: React.ComponentProps<'div'>) {
  const receptionistPinAvailable = canUseReceptionistPin();
  const isManagementDesktop =
    import.meta.env.VITE_GYMFLOW_CLIENT_MODE === 'management' &&
    window.location.protocol === 'gymflow:';
  const [serverAddress, setServerAddress] = useState(
    localStorage.getItem('gymflow:api-url') ?? '',
  );
  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<LoginSchema>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      method: receptionistPinAvailable ? 'pin' : 'password',
      identifier: '',
    },
  });
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const method = watch('method');

  function saveServerAddress() {
    const normalizedAddress = normalizeApiBaseUrl(serverAddress);
    if (!normalizedAddress) {
      toast.error('Enter a valid GymFlow server address using HTTP or HTTPS.');
      return;
    }
    localStorage.setItem('gymflow:api-url', normalizedAddress);
    setServerAddress(normalizedAddress);
    toast.success('GymFlow server address saved.');
  }

  const onSubmit = async (data: LoginSchema) => {
    try {
      const result = await login(
        data.method === 'pin'
          ? { identifier: data.identifier, pin: data.credential }
          : { identifier: data.identifier, password: data.credential },
      );
      queryClient.clear();
      sessionStorage.setItem('accessToken', result.accessToken);
      sessionStorage.setItem(
        'user',
        JSON.stringify({
          name: result.account.username,
          email: result.account.email,
          role: result.account.role,
          gymId: result.account.gymId,
          mustChangeCredential: result.account.mustChangeCredential,
        }),
      );
      toast.success('Login successful', {
        description: `Welcome to GymFlow, ${result.account.username}.`,
      });
      navigate(
        result.account.mustChangeCredential
          ? '/change-credential'
          : result.account.role === 'SUPER_ADMIN' ||
              result.account.role === 'SUPPORT_AGENT'
            ? '/management'
            : '/dashboard',
        { replace: true },
      );
    } catch (error) {
      toast.error('Login failed', {
        description:
          error instanceof TypeError
            ? 'Could not reach GymFlow API. Check your connection.'
            : error instanceof Error
              ? error.message
              : 'Unable to authenticate.',
      });
    }
  };

  return (
    <div className={cn('flex flex-col gap-6', className)} {...props}>
      <Card>
        <CardHeader className="text-center">
          <CardTitle className="text-xl">Welcome back</CardTitle>
          <CardDescription>Sign in with your GymFlow staff account.</CardDescription>
        </CardHeader>
        <CardContent>
          {isManagementDesktop && (
            <section className="mb-5 grid gap-2 rounded-md border p-3">
              <label className="grid gap-1.5 text-sm font-medium" htmlFor="gym-server-address">
                Address of the reception computer
                <Input
                  autoComplete="url"
                  id="gym-server-address"
                  onChange={(event) => setServerAddress(event.target.value)}
                  placeholder="http://192.168.1.10:3000/api"
                  value={serverAddress}
                />
              </label>
              <p className="text-muted-foreground text-xs">
                Use the GymFlow server address on the same local network. Internet
                is not required.
              </p>
              <Button onClick={saveServerAddress} type="button" variant="outline">
                Save server address
              </Button>
            </section>
          )}
          <form onSubmit={handleSubmit(onSubmit)}>
            <FieldGroup>
              <Field>
                <FieldLabel>Sign-in method</FieldLabel>
                <div className="flex gap-5">
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="radio"
                      value="password"
                      {...register('method')}
                    />
                    Other staff (email/password)
                  </label>
                  {receptionistPinAvailable && (
                    <label className="flex items-center gap-2 text-sm">
                      <input type="radio" value="pin" {...register('method')} />
                      Receptionist PIN
                    </label>
                  )}
                </div>
              </Field>
              <Field>
                <FieldLabel htmlFor="identifier">
                  {method === 'pin' ? 'Username' : 'Username or email'}
                </FieldLabel>
                <Input
                  id="identifier"
                  type="text"
                  autoComplete="username"
                  placeholder={method === 'pin' ? 'username' : 'name@example.com'}
                  {...register('identifier')}
                />
                {errors.identifier && (
                  <p className="mt-1 text-sm text-red-500">
                    {errors.identifier.message}
                  </p>
                )}
              </Field>
              <Field>
                <FieldLabel htmlFor="credential">
                  {method === 'pin' ? '4-digit PIN' : 'Password'}
                </FieldLabel>
                <Input
                  id="credential"
                  type="password"
                  autoComplete="current-password"
                  inputMode={method === 'pin' ? 'numeric' : undefined}
                  maxLength={method === 'pin' ? 4 : 256}
                  placeholder={method === 'pin' ? '••••' : undefined}
                  {...register('credential')}
                />
                {errors.credential && (
                  <p className="mt-1 text-sm text-red-500">
                    {errors.credential.message}
                  </p>
                )}
              </Field>
              <Field>
                <Button type="submit" disabled={isSubmitting}>
                  {isSubmitting ? 'Signing in...' : 'Sign in'}
                </Button>
                <FieldDescription className="text-center">
                  {method === 'pin' && receptionistPinAvailable
                    ? 'Os recepcionistas iniciam sessão com o nome de utilizador e o PIN, na rede do ginásio. Após 3 tentativas falhadas a conta bloqueia: peça a um gerente para desbloquear.'
                    : 'Os gerentes e administradores iniciam sessão com nome de utilizador/e-mail e palavra-passe.'}
                </FieldDescription>
              </Field>
            </FieldGroup>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
