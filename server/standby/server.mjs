import http from 'node:http';
import crypto from 'node:crypto';
import { loadStandbyConfig } from './config.mjs';
import { openStandbyDb, runMigrationsUp, seedDemoContacts } from './db.mjs';
import {
  StandbyError,
  createRateLimiter,
  getStandbyBootstrap,
  getSessionByIdForUser,
  createStandbySession,
  checkInStandbySession,
  endStandbySession,
  createStandbyContact,
  verifyStandbyContact,
  resendContactVerificationCode,
  deleteStandbyContact,
  getRecipientView,
  acknowledgeRecipientLink,
  listSimulatedInbox,
  runStandbyWorkerTick
} from './service.mjs';

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer'
};

function sendJson(res, status, data, originHeader, allowedOrigins) {
  const headers = { ...JSON_HEADERS };
  if (originHeader && allowedOrigins.includes(originHeader)) {
    headers['Access-Control-Allow-Origin'] = originHeader;
    headers['Access-Control-Allow-Methods'] = 'GET,POST,DELETE,OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Content-Type,Authorization,X-Standby-User,X-Worker-Secret';
  }
  res.writeHead(status, headers);
  res.end(JSON.stringify(data));
}

function readJsonBody(req, maxBytes = 16_384) {
  return new Promise((resolve, reject) => {
    let raw = '';
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new StandbyError('PAYLOAD_TOO_LARGE', 'Request body too large.', 413));
        req.destroy();
        return;
      }
      raw += chunk.toString('utf8');
    });
    req.on('end', () => {
      if (!raw.trim()) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new StandbyError('INVALID_JSON', 'Invalid JSON body.', 400));
      }
    });
    req.on('error', reject);
  });
}

function resolveUserId(req, config) {
  // Reuse authenticated user header when deployed behind an auth gateway;
  // in demo mode fall back to configured demo identity.
  const headerUser = req.headers['x-standby-user'];
  if (typeof headerUser === 'string' && headerUser.trim()) {
    const cleaned = headerUser.trim();
    if (/^[a-zA-Z0-9_-]{3,64}$/.test(cleaned)) {
      return cleaned;
    }
  }
  if (config.demoMode) {
    return config.demoUserId;
  }
  throw new StandbyError('UNAUTHORIZED', 'Authentication required.', 401);
}

export function createStandbyServer({
  config = loadStandbyConfig(),
  db = null,
  startWorker = true
} = {}) {
  const ownDb = db == null;
  const database = db || openStandbyDb(config.dbPath);
  runMigrationsUp(database);
  seedDemoContacts(database, config);

  const userLimiter = createRateLimiter({ windowMs: 60_000, max: 60 });
  const recipientLimiter = createRateLimiter({ windowMs: 60_000, max: 30 });

  const server = http.createServer(async (req, res) => {
    const origin = req.headers.origin;
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;
    const method = (req.method || 'GET').toUpperCase();
    const clientIp = String(req.socket.remoteAddress || 'unknown');

    if (method === 'OPTIONS') {
      sendJson(res, 204, {}, origin, config.allowedOrigins);
      return;
    }

    try {
      // Health check (safe, no PII)
      if (method === 'GET' && pathname === '/api/standby/health') {
        sendJson(
          res,
          200,
          {
            ok: true,
            serverTimeUtc: new Date().toISOString(),
            demoMode: config.demoMode,
            deliveryMode: config.deliveryMode,
            schedulerConfigured: startWorker || Boolean(config.workerSecret)
          },
          origin,
          config.allowedOrigins
        );
        return;
      }

      // Optional cron endpoint for external schedulers (Vercel Cron, Render, etc.)
      if (method === 'POST' && pathname === '/api/standby/internal/tick') {
        const provided = String(req.headers['x-worker-secret'] || '');
        if (!config.workerSecret || provided.length !== config.workerSecret.length) {
          throw new StandbyError('FORBIDDEN', 'Worker secret required.', 403);
        }
        const ok = crypto.timingSafeEqual(
          Buffer.from(provided),
          Buffer.from(config.workerSecret)
        );
        if (!ok) {
          throw new StandbyError('FORBIDDEN', 'Invalid worker secret.', 403);
        }
        const tickResult = await runStandbyWorkerTick(database, config);
        sendJson(res, 200, { ok: true, ...tickResult }, origin, config.allowedOrigins);
        return;
      }

      // Recipient routes — narrowly scoped, no user auth required, rate-limited, GET never acknowledges
      const recipientGetMatch = pathname.match(/^\/api\/standby\/recipient\/([A-Za-z0-9_-]{16,128})$/);
      if (method === 'GET' && recipientGetMatch) {
        if (!recipientLimiter(`r:${clientIp}`)) {
          throw new StandbyError('RATE_LIMITED', 'Too many requests. Please try again shortly.', 429);
        }
        const view = getRecipientView(database, config, recipientGetMatch[1]);
        sendJson(res, 200, view, origin, config.allowedOrigins);
        return;
      }

      const recipientAckMatch = pathname.match(/^\/api\/standby\/recipient\/([A-Za-z0-9_-]{16,128})\/ack$/);
      if (method === 'POST' && recipientAckMatch) {
        if (!recipientLimiter(`ack:${clientIp}`)) {
          throw new StandbyError('RATE_LIMITED', 'Too many requests. Please try again shortly.', 429);
        }
        const view = acknowledgeRecipientLink(database, config, recipientAckMatch[1]);
        sendJson(res, 200, view, origin, config.allowedOrigins);
        return;
      }

      // Demo simulated inbox (explicitly disabled outside demo mode)
      if (method === 'GET' && pathname === '/api/standby/demo-inbox') {
        if (!config.demoMode) {
          throw new StandbyError('NOT_FOUND', 'Simulated inbox is disabled.', 404);
        }
        sendJson(
          res,
          200,
          {
            simulated: true,
            deliveryMode: config.deliveryMode,
            note: 'Demo simulated inbox only. Items here were NOT sent as real email or SMS.',
            messages: listSimulatedInbox(database, 20)
          },
          origin,
          config.allowedOrigins
        );
        return;
      }

      // User-authenticated Standby APIs
      if (!userLimiter(`u:${clientIp}`)) {
        throw new StandbyError('RATE_LIMITED', 'Too many requests. Please wait a moment.', 429);
      }

      if (method === 'GET' && pathname === '/api/standby/bootstrap') {
        const userId = resolveUserId(req, config);
        sendJson(res, 200, getStandbyBootstrap(database, config, userId), origin, config.allowedOrigins);
        return;
      }

      // Trusted contact management (per-user isolated)
      if (method === 'POST' && pathname === '/api/standby/contacts') {
        const userId = resolveUserId(req, config);
        const body = await readJsonBody(req);
        const result = await createStandbyContact(database, config, userId, body);
        sendJson(res, 201, result, origin, config.allowedOrigins);
        return;
      }

      const verifyMatch = pathname.match(/^\/api\/standby\/contacts\/(ct-[a-f0-9]+)\/verify$/);
      if (method === 'POST' && verifyMatch) {
        const userId = resolveUserId(req, config);
        const body = await readJsonBody(req);
        const contact = verifyStandbyContact(database, userId, verifyMatch[1], body?.code);
        sendJson(res, 200, { contact }, origin, config.allowedOrigins);
        return;
      }

      const resendMatch = pathname.match(/^\/api\/standby\/contacts\/(ct-[a-f0-9]+)\/resend-code$/);
      if (method === 'POST' && resendMatch) {
        const userId = resolveUserId(req, config);
        const result = await resendContactVerificationCode(database, config, userId, resendMatch[1]);
        sendJson(res, 200, result, origin, config.allowedOrigins);
        return;
      }

      const deleteContactMatch = pathname.match(/^\/api\/standby\/contacts\/((?:ct-[a-f0-9]+)|(?:demo-contact-[a-z0-9-]+))$/);
      if (method === 'DELETE' && deleteContactMatch) {
        const userId = resolveUserId(req, config);
        const result = deleteStandbyContact(database, userId, deleteContactMatch[1]);
        sendJson(res, 200, result, origin, config.allowedOrigins);
        return;
      }

      if (method === 'POST' && pathname === '/api/standby/sessions') {
        const userId = resolveUserId(req, config);
        const body = await readJsonBody(req);
        const session = createStandbySession(database, config, userId, body);
        sendJson(
          res,
          201,
          { session, serverTimeUtc: new Date().toISOString() },
          origin,
          config.allowedOrigins
        );
        return;
      }

      const sessionMatch = pathname.match(/^\/api\/standby\/sessions\/(stby-[a-f0-9]+)$/);
      if (method === 'GET' && sessionMatch) {
        const userId = resolveUserId(req, config);
        const session = getSessionByIdForUser(database, config, userId, sessionMatch[1]);
        sendJson(
          res,
          200,
          { session, serverTimeUtc: new Date().toISOString() },
          origin,
          config.allowedOrigins
        );
        return;
      }

      const checkInMatch = pathname.match(/^\/api\/standby\/sessions\/(stby-[a-f0-9]+)\/check-in$/);
      if (method === 'POST' && checkInMatch) {
        const userId = resolveUserId(req, config);
        const result = checkInStandbySession(database, config, userId, checkInMatch[1]);
        sendJson(
          res,
          200,
          { ...result, serverTimeUtc: new Date().toISOString() },
          origin,
          config.allowedOrigins
        );
        return;
      }

      const endMatch = pathname.match(/^\/api\/standby\/sessions\/(stby-[a-f0-9]+)\/end$/);
      if (method === 'POST' && endMatch) {
        const userId = resolveUserId(req, config);
        const result = endStandbySession(database, config, userId, endMatch[1]);
        sendJson(
          res,
          200,
          { ...result, serverTimeUtc: new Date().toISOString() },
          origin,
          config.allowedOrigins
        );
        return;
      }

      throw new StandbyError('NOT_FOUND', 'Standby endpoint not found.', 404);
    } catch (err) {
      if (err instanceof StandbyError) {
        sendJson(res, err.status, { error: err.code, message: err.message }, origin, config.allowedOrigins);
        return;
      }
      if (err && typeof err.code === 'string' && err.code === 'PROVIDER_REJECTED') {
        sendJson(
          res,
          err.status || 502,
          { error: err.code, message: String(err.message || 'Messaging provider rejected request.') },
          origin,
          config.allowedOrigins
        );
        return;
      }
      // Minimal safe logging — never log URL tokens, request bodies, coordinates, or contact info
      console.error(JSON.stringify({ event: 'standby_http_error', method, status: 500 }));
      sendJson(
        res,
        500,
        { error: 'INTERNAL_ERROR', message: 'Something went wrong on the Standby server.' },
        origin,
        config.allowedOrigins
      );
    }
  });

  let workerTimer = null;
  const start = () =>
    new Promise((resolve) => {
      server.listen(config.port, config.host, () => {
        if (startWorker) {
          // Run immediately on boot so overdue sessions from before restart are processed right away
          runStandbyWorkerTick(database, config).catch(() => {});
          workerTimer = setInterval(() => {
            runStandbyWorkerTick(database, config).catch(() => {});
          }, config.workerIntervalMs);
        }
        resolve(server);
      });
    });

  const stop = () =>
    new Promise((resolve) => {
      if (workerTimer) {
        clearInterval(workerTimer);
        workerTimer = null;
      }
      server.close(() => {
        if (ownDb) database.close();
        resolve();
      });
    });

  return { server, db: database, config, start, stop };
}

// Run directly when executed via `node server/standby/server.mjs`
const isMain = process.argv[1] && process.argv[1].endsWith('server.mjs');
if (isMain) {
  const instance = createStandbyServer();
  instance.start().then(() => {
    console.log(
      JSON.stringify({
        event: 'standby_server_listening',
        host: instance.config.host,
        port: instance.config.port,
        deliveryMode: instance.config.deliveryMode,
        demoMode: instance.config.demoMode
      })
    );
  });
  const shutdown = () => {
    instance.stop().then(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
