import { timingSafeEqual } from 'node:crypto';
import express from 'express';
import rateLimit from 'express-rate-limit';
import {
  approveRequest,
  denyRequest,
  pollRequest,
  requestActivation,
} from './engine.mjs';
import { hashLicenseKey } from './store.mjs';

function safeEqual(a, b) {
  const left = Buffer.from(String(a ?? ''));
  const right = Buffer.from(String(b ?? ''));
  return left.length === right.length && timingSafeEqual(left, right);
}

function limiter(windowMs, limit, key) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: key,
    validate: { keyGeneratorIpFallback: false, ip: false },
    message: { error: 'Too many requests. Try again later.' },
  });
}

export function createService({ store, signer, adminToken, botSecret, trustProxy = false }) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', trustProxy);
  app.use(express.json({ limit: '4kb' }));
  // The CLI approves requests in the same data file, so pick up its changes.
  app.use((_req, _res, next) => {
    store.reload();
    next();
  });

  // Requests relayed by the Telegram/Discord bot are limited per chat user, not per bot IP.
  function clientOf(req) {
    const relayed = req.get('x-plutokeys-client');
    if (botSecret && relayed && safeEqual(req.get('x-plutokeys-bot-secret'), botSecret)) {
      return `bot:${String(relayed).slice(0, 64)}`;
    }
    return `ip:${req.ip}`;
  }

  const perClient = limiter(15 * 60 * 1000, 10, clientOf);
  const perLicense = limiter(60 * 60 * 1000, 10, (req) =>
    `license:${hashLicenseKey(req.body?.licenseKey ?? req.get('x-license-key') ?? '')}`,
  );
  const perInstallation = limiter(60 * 60 * 1000, 6, (req) =>
    `installation:${String(req.body?.installationId ?? '').toLowerCase()}`,
  );
  const everyone = limiter(60 * 1000, 120, () => 'global');

  app.get('/health', (_req, res) => res.json({ ok: true }));

  app.post('/v1/activate', everyone, perClient, perLicense, perInstallation, (req, res) => {
    const result = requestActivation({
      store,
      signer,
      licenseKey: req.body?.licenseKey,
      installationId: req.body?.installationId,
      client: clientOf(req),
    });
    const status = { issued: 200, pending: 202, denied: 403, locked: 429 }[result.status] ?? 400;
    res.status(status).json(result);
  });

  app.get('/v1/requests/:id', everyone, perClient, perLicense, (req, res) => {
    const result = pollRequest({
      store,
      requestId: req.params.id,
      licenseKey: req.get('x-license-key'),
    });
    res.status(result.status === 'denied' ? 404 : 200).json(result);
  });

  const adminLimiter = limiter(15 * 60 * 1000, 30, (req) => `admin:${req.ip}`);
  function requireAdmin(req, res, next) {
    const header = req.get('authorization') ?? '';
    if (!adminToken || !safeEqual(header.replace(/^Bearer\s+/i, ''), adminToken)) {
      res.status(401).json({ error: 'Unauthorized.' });
      return;
    }
    next();
  }
  app.get('/admin/pending', adminLimiter, requireAdmin, (_req, res) => {
    res.json({
      requests: store.data.requests.filter((item) => item.status === 'pending'),
    });
  });
  app.post('/admin/approve/:id', adminLimiter, requireAdmin, (req, res) => {
    const result = approveRequest({ store, signer, requestId: req.params.id });
    res.status(result.status === 'issued' ? 200 : 404).json({ status: result.status });
  });
  app.post('/admin/deny/:id', adminLimiter, requireAdmin, (req, res) => {
    res.json({ denied: denyRequest({ store, requestId: req.params.id }) });
  });

  return app;
}
