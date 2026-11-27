import assert from 'node:assert/strict';
import test from 'node:test';
import { Role } from '@prisma/client';
import {
  canAccessGym,
  canAssignRole,
  canUnlockAccount,
  hasPermission,
} from './permissions.js';

test('role permissions separate front-desk, trainer, and financial access', () => {
  assert.equal(hasPermission(Role.RECEPTIONIST, 'attendance:write'), true);
  assert.equal(hasPermission(Role.RECEPTIONIST, 'payments:write'), true);
  assert.equal(hasPermission(Role.RECEPTIONIST, 'payments:read'), false);
  assert.equal(hasPermission(Role.RECEPTIONIST, 'memberships:cancel'), false);
  assert.equal(hasPermission(Role.RECEPTIONIST, 'products:read'), true);
  assert.equal(hasPermission(Role.RECEPTIONIST, 'product-sales:write'), true);
  assert.equal(hasPermission(Role.RECEPTIONIST, 'products:manage'), false);
  assert.equal(hasPermission(Role.RECEPTIONIST, 'product-sales:read'), false);
  assert.equal(hasPermission(Role.TRAINER, 'training:manage'), true);
  assert.equal(hasPermission(Role.TRAINER, 'payments:read'), false);
  assert.equal(hasPermission(Role.MANAGER, 'reports:read'), true);
  assert.equal(hasPermission(Role.MANAGER, 'memberships:cancel'), true);
  assert.equal(hasPermission(Role.MANAGER, 'membership-plans:manage'), true);
  assert.equal(hasPermission(Role.MANAGER, 'products:manage'), true);
  assert.equal(hasPermission(Role.MANAGER, 'product-sales:read'), true);
  assert.equal(hasPermission(Role.MANAGER, 'product-sales:write'), false);
  assert.equal(hasPermission(Role.MANAGER, 'payments:write'), false);
  assert.equal(
    hasPermission(Role.RECEPTIONIST, 'membership-plans:manage'),
    false,
  );
  assert.equal(hasPermission(Role.ADMIN, 'staff:manage'), true);
  assert.equal(hasPermission(Role.SUPER_ADMIN, 'staff:manage'), true);
  assert.equal(hasPermission(Role.SUPER_ADMIN, 'installations:manage'), true);
  assert.equal(hasPermission(Role.ADMIN, 'installations:manage'), false);
  assert.equal(hasPermission(Role.MANAGER, 'installations:manage'), false);
  assert.equal(hasPermission(Role.RECEPTIONIST, 'installations:manage'), false);
  assert.equal(hasPermission(Role.TRAINER, 'installations:manage'), false);
  assert.equal(hasPermission(Role.SUPER_ADMIN, 'members:read'), false);
  assert.equal(hasPermission(Role.SUPER_ADMIN, 'payments:read'), false);
});

test('tenant access and role assignment enforce their attribute boundaries', () => {
  assert.equal(canAccessGym({ role: Role.ADMIN, gymId: 7 }, 7), true);
  assert.equal(canAccessGym({ role: Role.ADMIN, gymId: 7 }, 8), false);
  assert.equal(canAccessGym({ role: Role.SUPER_ADMIN, gymId: 7 }, 8), true);

  assert.equal(canAssignRole(Role.ADMIN, Role.RECEPTIONIST), true);
  assert.equal(canAssignRole(Role.ADMIN, Role.ADMIN), false);
  assert.equal(canAssignRole(Role.ADMIN, Role.SUPER_ADMIN), false);
  assert.equal(canAssignRole(Role.SUPER_ADMIN, Role.ADMIN), true);
  assert.equal(canAssignRole(Role.SUPER_ADMIN, Role.SUPER_ADMIN), false);
  assert.equal(canAssignRole(Role.SUPER_ADMIN, Role.SUPPORT_AGENT), true);
  assert.equal(canAssignRole(Role.ADMIN, Role.SUPPORT_AGENT), false);
});

test('locked accounts are released by a manager, a peer manager or the super admin', () => {
  const who = (role: Role, accountId: number, gymId = 1) => ({
    role,
    accountId,
    gymId,
  });
  assert.equal(canUnlockAccount(who(Role.MANAGER, 1), who(Role.RECEPTIONIST, 2)), true);
  assert.equal(canUnlockAccount(who(Role.MANAGER, 1), who(Role.MANAGER, 3)), true);
  assert.equal(canUnlockAccount(who(Role.MANAGER, 1), who(Role.MANAGER, 1)), false);
  assert.equal(canUnlockAccount(who(Role.MANAGER, 1), who(Role.RECEPTIONIST, 2, 2)), false);
  assert.equal(canUnlockAccount(who(Role.RECEPTIONIST, 1), who(Role.RECEPTIONIST, 2)), false);
  assert.equal(canUnlockAccount(who(Role.MANAGER, 1), who(Role.SUPPORT_AGENT, 2)), false);
  assert.equal(canUnlockAccount(who(Role.SUPER_ADMIN, 1), who(Role.MANAGER, 2, 9)), true);
  assert.equal(canUnlockAccount(who(Role.SUPER_ADMIN, 1), who(Role.SUPER_ADMIN, 2)), false);
});

test('support agents only receive the support permission', () => {
  assert.equal(hasPermission(Role.SUPPORT_AGENT, 'support:manage'), true);
  assert.equal(hasPermission(Role.SUPPORT_AGENT, 'members:read'), false);
  assert.equal(hasPermission(Role.SUPPORT_AGENT, 'staff:manage'), false);
  assert.equal(hasPermission(Role.ADMIN, 'support:manage'), false);
});
