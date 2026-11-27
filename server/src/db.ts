import { AsyncLocalStorage } from 'node:async_hooks';
import { Prisma, PrismaClient, Role } from '@prisma/client';
import type { Request, RequestHandler } from 'express';
import { config } from './config.js';
import { fingerprintPin } from './auth/credentials.js';

export type RlsScope = {
  accountId?: number;
  gymId?: number;
  role?: Role;
  loginIdentifier?: string;
  pinFingerprint?: string;
  supportKey?: string;
  hubSourceId?: string;
  installationId?: string;
  activationCodeHash?: string;
};

type RlsStore = {
  scope: RlsScope;
  transaction?: Prisma.TransactionClient;
};

const requestScope = new AsyncLocalStorage<RlsStore>();
const applicationClient = new PrismaClient();

const modelDelegates = new Set([
  'account',
  'gym',
  'migrationBatch',
  'migrationRow',
  'installationActivationCode',
  'clientInstallation',
  'idempotencyRecord',
  'auditLog',
  'goer',
  'member',
  'membership',
  'membershipPlan',
  'product',
  'productSale',
  'productSaleItem',
  'promo',
  'payment',
  'attendance',
  'bodyMeasurement',
  'workoutPlan',
  'exercise',
  'workoutExercise',
  'supportRequest',
  'supportSource',
]);

const rawOperations = new Set([
  '$executeRaw',
  '$executeRawUnsafe',
  '$queryRaw',
  '$queryRawUnsafe',
]);

async function setTransactionScope(
  transaction: Prisma.TransactionClient,
  scope: RlsScope,
): Promise<void> {
  await transaction.$executeRaw`
    SELECT
      set_config('gymflow.account_id', ${scope.accountId?.toString() ?? ''}, true),
      set_config('gymflow.gym_id', ${scope.gymId?.toString() ?? ''}, true),
      set_config('gymflow.role', ${scope.role ?? ''}, true),
      set_config('gymflow.login_identifier', ${scope.loginIdentifier ?? ''}, true),
      set_config('gymflow.pin_fingerprint', ${scope.pinFingerprint ?? ''}, true),
      set_config('gymflow.support_key', ${scope.supportKey ?? ''}, true),
      set_config('gymflow.hub_source_id', ${scope.hubSourceId ?? ''}, true),
      set_config('gymflow.installation_id', ${scope.installationId ?? ''}, true),
      set_config('gymflow.activation_code_hash', ${scope.activationCodeHash ?? ''}, true)
  `;
}

function currentScope(): RlsScope {
  return requestScope.getStore()?.scope ?? {};
}

export function updateRlsScope(scope: RlsScope): void {
  const store = requestScope.getStore();
  if (!store) {
    throw new Error('RLS request scope is not initialized.');
  }
  Object.assign(store.scope, scope);
}

function updateScopeFromRequest(request: Request): RlsScope {
  const body =
    typeof request.body === 'object' &&
    request.body !== null &&
    !Array.isArray(request.body)
      ? (request.body as Record<string, unknown>)
      : {};
  const scope: RlsScope = {};
  if (request.path === '/auth/login' && typeof body.identifier === 'string') {
    scope.loginIdentifier = body.identifier.trim().toLowerCase();
  }
  if (
    request.path === '/auth/pin-login' &&
    typeof body.pin === 'string' &&
    /^\d{4}$/.test(body.pin)
  ) {
    scope.pinFingerprint = fingerprintPin(body.pin, config.credentialsPepper);
  }
  if (request.path === '/support/requests') {
    scope.supportKey = request.get('Idempotency-Key') ?? '';
  }
  if (request.path === '/support/hub/tickets') {
    scope.hubSourceId = request.get('X-GymFlow-Source-Id') ?? '';
  }
  return scope;
}

export function runWithRlsScope<T>(scope: RlsScope, action: () => Promise<T>): Promise<T> {
  return requestScope.run({ scope: { ...scope } }, action);
}

export const rlsRequestContext: RequestHandler = (request, _response, next) => {
  requestScope.run({ scope: updateScopeFromRequest(request) }, next);
};

type TransactionOperation<T> = (
  transaction: Prisma.TransactionClient,
) => Promise<T>;

async function withRlsTransaction<T>(
  operation: TransactionOperation<T>,
): Promise<T> {
  const store = requestScope.getStore();
  if (store?.transaction) {
    return operation(store.transaction);
  }

  return applicationClient.$transaction(async (transaction) => {
    await setTransactionScope(transaction, store?.scope ?? {});
    if (!store) {
      return operation(transaction);
    }
    return requestScope.run(
      { scope: store.scope, transaction },
      () => operation(transaction),
    );
  });
}

const prismaProxy = new Proxy(applicationClient, {
  get(target, property, receiver) {
    const store = requestScope.getStore();
    if (property === '$transaction') {
      return (
        action:
          | ((transaction: Prisma.TransactionClient) => Promise<unknown>)
          | Prisma.PrismaPromise<unknown>[],
        options?: { maxWait?: number; timeout?: number; isolationLevel?: Prisma.TransactionIsolationLevel },
      ) => {
        if (store?.transaction) {
          if (typeof action === 'function') {
            return action(store.transaction);
          }
          return Promise.all(action);
        }
        if (typeof action !== 'function') {
          return target.$transaction(action, options);
        }
        return target.$transaction(async (transaction) => {
          await setTransactionScope(transaction, store?.scope ?? {});
          return store
            ? requestScope.run(
                { scope: store.scope, transaction },
                () => action(transaction),
              )
            : action(transaction);
        }, options);
      };
    }

    if (typeof property === 'string' && modelDelegates.has(property)) {
      const activeTransaction = store?.transaction;
      const delegate = activeTransaction
        ? Reflect.get(activeTransaction, property)
        : Reflect.get(target, property, receiver);
      if (activeTransaction) {
        return delegate;
      }
      return new Proxy(delegate as object, {
        get(delegateTarget, operation, delegateReceiver) {
          const method = Reflect.get(
            delegateTarget,
            operation,
            delegateReceiver,
          );
          if (typeof method !== 'function') {
            return method;
          }
          return (...args: unknown[]) =>
            withRlsTransaction((transaction) => {
              const transactionDelegate = Reflect.get(
                transaction,
                property,
              ) as object;
              const transactionMethod = Reflect.get(
                transactionDelegate,
                operation,
                transactionDelegate,
              ) as (...values: unknown[]) => Promise<unknown>;
              return transactionMethod.apply(transactionDelegate, args);
            });
        },
      });
    }

    if (typeof property === 'string' && rawOperations.has(property)) {
      const activeTransaction = store?.transaction;
      const activeClient = activeTransaction ?? target;
      const method = Reflect.get(activeClient, property, activeClient);
      if (typeof method !== 'function' || activeTransaction) {
        return method;
      }
      return (...args: unknown[]) =>
        withRlsTransaction((transaction) => {
          const transactionMethod = Reflect.get(
            transaction,
            property,
            transaction,
          ) as (...values: unknown[]) => Promise<unknown>;
          return transactionMethod.apply(transaction, args);
        });
    }

    const activeClient = store?.transaction ?? target;
    const value = Reflect.get(activeClient, property, activeClient);
    return typeof value === 'function' ? value.bind(activeClient) : value;
  },
}) as PrismaClient;

export const prisma = prismaProxy;

export async function assertRlsRuntimeRole(): Promise<void> {
  const role = await applicationClient.$queryRaw<
    { rolsuper: boolean; rolbypassrls: boolean }[]
  >`
    SELECT rolsuper, rolbypassrls
    FROM pg_roles
    WHERE rolname = current_user
  `;
  if (!role[0] || role[0].rolsuper || role[0].rolbypassrls) {
    throw new Error(
      'DATABASE_URL must use a PostgreSQL role without SUPERUSER or BYPASSRLS.',
    );
  }
  const tables = await applicationClient.$queryRaw<
    { table_name: string; rls_enabled: boolean; rls_forced: boolean; has_policy: boolean }[]
  >`
    SELECT
      c.relname AS table_name,
      c.relrowsecurity AS rls_enabled,
      c.relforcerowsecurity AS rls_forced,
      EXISTS (
        SELECT 1
        FROM pg_policies p
        WHERE p.schemaname = n.nspname
          AND p.tablename = c.relname
      ) AS has_policy
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind = 'r'
      AND c.relname <> '_prisma_migrations'
  `;
  const unsecuredTables = tables.filter(
    (table) => !table.rls_enabled || !table.rls_forced || !table.has_policy,
  );
  if (unsecuredTables.length) {
    throw new Error(
      `RLS is not enabled, forced, and policy-protected on all application tables: ${unsecuredTables.map((table) => table.table_name).join(', ')}.`,
    );
  }
}
