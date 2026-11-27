import { Role } from '@prisma/client';

export type Permission =
  | 'members:read'
  | 'members:write'
  | 'attendance:write'
  | 'payments:read'
  | 'payments:write'
  | 'memberships:cancel'
  | 'membership-plans:manage'
  | 'promos:manage'
  | 'reports:read'
  | 'training:manage'
  | 'staff:manage'
  | 'staff:unlock'
  | 'settings:manage'
  | 'products:read'
  | 'products:manage'
  | 'product-sales:read'
  | 'product-sales:write'
  | 'account-charges:read'
  | 'migration:manage'
  | 'installations:manage'
  | 'support:manage';

const allPermissions: Permission[] = [
  'members:read',
  'members:write',
  'attendance:write',
  'payments:read',
  'payments:write',
  'memberships:cancel',
  'membership-plans:manage',
  'promos:manage',
  'reports:read',
  'training:manage',
  'staff:manage',
  'settings:manage',
  'products:read',
  'products:manage',
  'product-sales:read',
  'product-sales:write',
  'account-charges:read',
  'migration:manage',
];

const rolePermissions: Record<Role, ReadonlySet<Permission>> = {
  [Role.SUPER_ADMIN]: new Set([
    'staff:manage',
    'staff:unlock',
    'installations:manage',
    'support:manage',
  ]),
  [Role.SUPPORT_AGENT]: new Set(['support:manage']),
  [Role.ADMIN]: new Set<Permission>([...allPermissions, 'staff:unlock']),
  [Role.MANAGER]: new Set([
    'staff:unlock',
    'members:read',
    'payments:read',
    'reports:read',
    'training:manage',
    'memberships:cancel',
    'membership-plans:manage',
    'products:read',
    'products:manage',
    'product-sales:read',
    'account-charges:read',
  ]),
  [Role.RECEPTIONIST]: new Set([
    'members:read',
    'members:write',
    'attendance:write',
    'payments:write',
    'products:read',
    'product-sales:write',
    'account-charges:read',
  ]),
  [Role.TRAINER]: new Set(['members:read', 'training:manage']),
};

export function hasPermission(role: Role, permission: Permission): boolean {
  return rolePermissions[role].has(permission);
}

export function canAccessGym(
  actor: { role: Role; gymId: number },
  resourceGymId: number,
): boolean {
  return actor.role === Role.SUPER_ADMIN || actor.gymId === resourceGymId;
}

export function isPlatformRole(role: Role): boolean {
  return role === Role.SUPER_ADMIN || role === Role.SUPPORT_AGENT;
}

// Locked accounts are released by a higher or peer role, never by themselves:
// staff -> manager/admin of the gym; manager/admin -> another one; the
// platform super admin can release anyone except another super admin.
export function canUnlockAccount(
  actor: { role: Role; gymId: number; accountId: number },
  target: { role: Role; gymId: number; accountId: number },
): boolean {
  if (actor.accountId === target.accountId) {
    return false;
  }
  if (target.role === Role.SUPER_ADMIN) {
    return false;
  }
  if (actor.role === Role.SUPER_ADMIN) {
    return true;
  }
  if (target.role === Role.SUPPORT_AGENT) {
    return false;
  }
  return (
    (actor.role === Role.ADMIN || actor.role === Role.MANAGER) &&
    actor.gymId === target.gymId
  );
}

export function canAssignRole(actorRole: Role, targetRole: Role): boolean {
  if (actorRole === Role.SUPER_ADMIN) {
    return targetRole !== Role.SUPER_ADMIN;
  }
  return (
    actorRole === Role.ADMIN &&
    targetRole !== Role.SUPER_ADMIN &&
    targetRole !== Role.SUPPORT_AGENT &&
    targetRole !== Role.ADMIN
  );
}
