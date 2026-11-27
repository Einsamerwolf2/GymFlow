import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { changeTemporaryCredential } from '@/features/auth/authapi';
import useUser from '@/features/auth/useUser';

export default function ChangeCredential() {
  const user = useUser();
  const navigate = useNavigate();
  const [credential, setCredential] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const isPin = user?.role === 'RECEPTIONIST';

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (credential !== confirmation) {
      toast.error('The credentials do not match.');
      return;
    }
    if (isPin ? !/^\d{4}$/.test(credential) : credential.length < 12 || credential.length > 256) {
      toast.error(
        isPin
          ? 'Choose a 4-digit PIN.'
          : 'Choose a password with 12 to 256 characters.',
      );
      return;
    }

    const accessToken = sessionStorage.getItem('accessToken');
    if (!accessToken || !user) {
      navigate('/login', { replace: true });
      return;
    }

    setIsSubmitting(true);
    try {
      await changeTemporaryCredential(
        isPin ? { pin: credential } : { password: credential },
        accessToken,
      );
      sessionStorage.setItem(
        'user',
        JSON.stringify({ ...user, mustChangeCredential: false }),
      );
      toast.success('Your credential has been updated.');
      navigate('/dashboard', { replace: true });
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Unable to update your credential.',
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="bg-muted flex min-h-svh items-center justify-center p-6">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>Set a new {isPin ? 'PIN' : 'password'}</CardTitle>
          <CardDescription>
            This temporary credential expires after 15 minutes. Choose one only
            you know.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={onSubmit} className="flex flex-col gap-5">
            <Field>
              <FieldLabel htmlFor="new-credential">
                {isPin ? 'New 4-digit PIN' : 'New password'}
              </FieldLabel>
              <Input
                id="new-credential"
                type="password"
                inputMode={isPin ? 'numeric' : undefined}
                maxLength={isPin ? 4 : 256}
                autoComplete="new-password"
                value={credential}
                onChange={(event) => setCredential(event.target.value)}
                required
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="confirm-credential">
                Confirm {isPin ? 'PIN' : 'password'}
              </FieldLabel>
              <Input
                id="confirm-credential"
                type="password"
                inputMode={isPin ? 'numeric' : undefined}
                maxLength={isPin ? 4 : 256}
                autoComplete="new-password"
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
                required
              />
            </Field>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Saving...' : 'Save new credential'}
            </Button>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
