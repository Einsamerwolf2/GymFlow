import cors from 'cors';
import express from 'express';
import type { ErrorRequestHandler } from 'express';
import helmet from 'helmet';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import {
  assertRlsRuntimeRole,
  prisma,
  rlsRequestContext,
} from './db.js';
import { logError, logInfo, logWarn } from './logger.js';
import { accountsRouter, authRouter } from './auth/routes.js';
import { gymsRouter } from './auth/gyms.js';
import { attendanceRouter } from './reception/attendance.js';
import { dashboardRouter } from './reception/dashboard.js';
import { membersRouter } from './reception/members.js';
import { paymentsRouter } from './reception/payments.js';
import { membershipPlansRouter } from './reception/plans.js';
import { productsRouter } from './reception/products.js';
import { productSalesRouter } from './reception/product-sales.js';
import { supportRouter } from './support/routes.js';
import { startSupportHubSync } from './support/hub.js';
import { startRetentionJob } from './support/retention.js';
import { startBackupJob } from './backup.js';
import { migrationsRouter } from './migration/routes.js';
import { installationsRouter } from './installation/routes.js';

export const app = express();

app.disable('x-powered-by');
app.set(
  'trust proxy',
  config.trustedProxyCidrs.length ? config.trustedProxyCidrs : false,
);
app.use(helmet());
const allowedOrigins = new Set([
  config.clientUrl,
  ...config.pinAllowedClientOrigins,
]);

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.has(origin)) {
        callback(null, true);
        return;
      }
      callback(null, false);
    },
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Authorization',
      'Content-Type',
      'Idempotency-Key',
      'X-GymFlow-Client',
      'X-GymFlow-Installation-Id',
      'X-GymFlow-Installation-Secret',
    ],
  }),
);
app.use('/api/migrations', express.json({ limit: '25mb' }));
app.use(express.json({ limit: '100kb' }));
app.use('/api', rlsRequestContext);

app.get('/', (_req, res) => {
  res.json({ name: 'GymFlow API', status: 'ok' });
});

app.get('/health/live', (_req, res) => {
  res.json({ status: 'ok' });
});

app.get('/health/ready', async (_req, res) => {
  await prisma.$queryRaw`SELECT 1`;
  res.json({ status: 'ready' });
});

app.use('/api/auth', authRouter);
app.use('/api/accounts', accountsRouter);
app.use('/api/gyms', gymsRouter);
app.use('/api/members', membersRouter);
app.use('/api/attendance', attendanceRouter);
app.use('/api/payments', paymentsRouter);
app.use('/api/dashboard', dashboardRouter);
app.use('/api/membership-plans', membershipPlansRouter);
app.use('/api/products', productsRouter);
app.use('/api/product-sales', productSalesRouter);
app.use('/api/support', supportRouter);
app.use('/api/migrations', migrationsRouter);
app.use('/api/installations', installationsRouter);

if (config.isProduction) {
  const clientDist = fileURLToPath(
    new URL('../../client/dist/', import.meta.url),
  );
  const clientIndex = fileURLToPath(
    new URL('../../client/dist/index.html', import.meta.url),
  );
  app.use(express.static(clientDist, { index: false }));
  app.get(/^(?!\/api(?:\/|$)|\/health(?:\/|$)).*/, (_req, res, next) => {
    res.sendFile(clientIndex, (error) => {
      if (error) {
        next(error);
      }
    });
  });
}

const errorHandler: ErrorRequestHandler = (error, req, res, next) => {
  if (res.headersSent) {
    logError('api.request_failed_after_response', error, {
      method: req.method,
      path: req.path,
    });
    next(error);
    return;
  }

  if (error instanceof SyntaxError && 'body' in error) {
    logWarn('api.malformed_json', {
      method: req.method,
      path: req.path,
    });
    res.status(400).json({ error: 'Malformed JSON request body.' });
    return;
  }

  logError('api.request_failed', error, {
    method: req.method,
    path: req.path,
  });
  res.status(500).json({ error: 'Internal server error.' });
};

app.use(errorHandler);

export async function start(): Promise<void> {
  logInfo('api.database_connecting');
  await prisma.$connect();
  logInfo('api.database_connected');
  await assertRlsRuntimeRole();
  await new Promise<void>((resolve, reject) => {
    const server = app.listen(config.port, () => {
      logInfo('api.listening', { port: config.port });
      console.info(`GymFlow API listening on port ${config.port}.`);
      resolve();
    });
    server.once('error', reject);
  });
  startSupportHubSync();
  startRetentionJob();
  startBackupJob();
}
