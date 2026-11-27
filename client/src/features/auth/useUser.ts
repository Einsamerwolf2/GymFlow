export type User = {
  name: string;
  email: string;
  role: string;
  gymId: number;
  mustChangeCredential: boolean;
};

function isUser(value: unknown): value is User {
  return (
    typeof value === 'object' &&
    value !== null &&
    'name' in value &&
    typeof value.name === 'string' &&
    'email' in value &&
    typeof value.email === 'string' &&
    'role' in value &&
    typeof value.role === 'string' &&
    'gymId' in value &&
    typeof value.gymId === 'number' &&
    'mustChangeCredential' in value &&
    typeof value.mustChangeCredential === 'boolean'
  );
}

export default function useUser(): User | null {
  const userData = sessionStorage.getItem('user');
  if (!userData) {
    return null;
  }

  try {
    const currentUser: unknown = JSON.parse(userData);
    if (isUser(currentUser)) {
      return currentUser;
    }
  } catch {
    sessionStorage.removeItem('user');
    sessionStorage.removeItem('accessToken');
    return null;
  }

  sessionStorage.removeItem('user');
  sessionStorage.removeItem('accessToken');
  return null;
}
