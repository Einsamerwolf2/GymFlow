import type { Role } from '@prisma/client';

export interface AuthContext {
  accountId: number;
  gymId: number;
  role: Role;
  username: string;
  mustChangeCredential: boolean;
}
