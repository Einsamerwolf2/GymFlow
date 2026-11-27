import { canUseReceptionistPin } from './client-mode';
import { apiBaseUrl } from '@/features/reception/api';

type LoginCredentials =
  | { identifier: string; pin: string }
  | { identifier: string; password: string };

interface LoginResponse {
  accessToken: string;
  tokenType: 'Bearer';
  expiresIn: string;
  account: {
    id: number;
    username: string;
    email: string;
    role: string;
    gymId: number;
    mustChangeCredential: boolean;
  };
}

function isLoginResponse(value: unknown): value is LoginResponse {
  if (typeof value !== 'object' || value === null || !('account' in value)) {
    return false;
  }
  const account = value.account;
  return (
    'accessToken' in value &&
    typeof value.accessToken === 'string' &&
    'tokenType' in value &&
    value.tokenType === 'Bearer' &&
    'expiresIn' in value &&
    typeof value.expiresIn === 'string' &&
    typeof account === 'object' &&
    account !== null &&
    'id' in account &&
    typeof account.id === 'number' &&
    'username' in account &&
    typeof account.username === 'string' &&
    'email' in account &&
    typeof account.email === 'string' &&
    'role' in account &&
    typeof account.role === 'string' &&
    'gymId' in account &&
    typeof account.gymId === 'number' &&
    'mustChangeCredential' in account &&
    typeof account.mustChangeCredential === 'boolean'
  );
}

export async function login(credentials: LoginCredentials): Promise<LoginResponse> {
  if ('pin' in credentials && !canUseReceptionistPin()) {
    throw new Error('Receptionist PIN login is available only in the Windows app.');
  }
  const endpoint = 'pin' in credentials ? 'pin-login' : 'login';
  const response = await fetch(`${apiBaseUrl()}/auth/${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(credentials),
  });

  let result: unknown;
  try {
    result = await response.json();
  } catch {
    throw new Error('GymFlow API returned an invalid response.');
  }

  if (!response.ok) {
    const message =
      typeof result === 'object' &&
      result !== null &&
      'error' in result &&
      typeof result.error === 'string'
        ? result.error
        : 'Unable to authenticate.';
    throw new Error(message);
  }

  if (!isLoginResponse(result)) {
    throw new Error('GymFlow API returned an invalid login response.');
  }

  return result;
}

export async function changeTemporaryCredential(
  credential: { pin: string } | { password: string },
  accessToken: string,
): Promise<void> {
  const response = await fetch(`${apiBaseUrl()}/auth/change-credential`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(credential),
  });
  if (response.ok) {
    return;
  }

  let result: unknown;
  try {
    result = await response.json();
  } catch {
    throw new Error('GymFlow API returned an invalid response.');
  }
  const message =
    typeof result === 'object' &&
    result !== null &&
    'error' in result &&
    typeof result.error === 'string'
      ? result.error
      : 'Unable to change the temporary credential.';
  throw new Error(message);
}
