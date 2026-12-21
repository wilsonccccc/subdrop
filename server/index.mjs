import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { APP_ROOT, BRAND, getServerConfig } from './config.mjs';
import { createDb } from './db.mjs';
import { cleanupTempArtifacts } from './engine/pipeline.mjs';
import { defaultJobQueue } from './engine/queue.mjs';
import { createAiRouter } from './routes/ai.mjs';
import { createLibraryRouter } from './routes/library.mjs';
import { createProjectsRouter } from './routes/projects.mjs';
import {
  getAllowedHosts,
  getAllowedOrigins,
  getOrCreateInstallToken,
  verifyTokenConstantTime,
} from './security.mjs';
import { bootstrapDemoData } from './seed.mjs';

export function createApp({ db: customDb, dataDir, port } = {}) {
  const cfg = getServerConfig();
  const effectivePort = Number(port || cfg.port);
  const effectiveDataDir = dataDir || cfg.dataDir;
  const installToken = getOrCreateInstallToken(effectiveDataDir);

  const db = customDb || createDb(path.join(effectiveDataDir, 'subdrop.sqlite'));
  bootstrapDemoData(db, effectiveDataDir);
  cleanupTempArtifacts(db);

  const app = express();
  app.disable('x-powered-by');

  const allowedHosts = getAllowedHosts(effectivePort);
  const allowedOrigins = getAllowedOrigins(effectivePort);

  // 1. Strict Host allowlist middleware FIRST (blocks DNS rebinding — VERIFY A3)
  app.use((req, res, next) => {
    const rawHost = String(req.headers.host || '').trim().toLowerCase();
    // Allow dynamic port during supertest/port-0 tests ONLY if explicitly passed port=0
    if (effectivePort > 0 && !allowedHosts.has(rawHost)) {
      return res.status(421).json({ error: 'Misdirected Request: invalid Host header.' });
    }
    next();
  });

  // 2. Security headers
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });

  // 3. Same-origin + Content-Type enforcement for all non-GET/HEAD requests (VERIFY A3 + A13)
  app.use((req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
      return next();
    }
    const origin = String(req.headers.origin || '').trim().toLowerCase();
    if (origin && effectivePort > 0 && !allowedOrigins.has(origin)) {
      return res.status(403).json({ error: 'Forbidden: cross-origin write rejected.' });
    }
    const ct = String(req.headers['content-type'] || '').toLowerCase();
    const isJson = ct.startsWith('application/json');
    const isMultipart = ct.startsWith('multipart/form-data');
    const hasBody = Number(req.headers['content-length'] || 0) > 0 || Boolean(req.headers['transfer-encoding']);
    // Allow body-less DELETE (still strictly protected by Host, Origin, and install token);
    // require JSON or multipart for every other write or any request carrying a body/content-type.
    if (req.method === 'DELETE' && !hasBody && !ct) {
      return next();
    }
    if (!isJson && !isMultipart) {
      return res.status(415).json({ error: 'Unsupported Media Type: use application/json or multipart/form-data.' });
    }
    next();
  });

  // JSON parser only (NO express.urlencoded — VERIFY A13)
  app.use(express.json({ limit: '2mb' }));

  // Public health check (no sensitive paths or tokens)
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      name: BRAND.name,
      version: BRAND.version,
      queue: defaultJobQueue.status(),
    });
  });

  // OpenAPI spec (served with root option for dot-dir safety — VERIFY N2)
  const docsDir = path.join(APP_ROOT, 'docs');
  app.get('/api/openapi.yaml', (_req, res) => {
    if (!fs.existsSync(path.join(docsDir, 'openapi.yaml'))) {
      return res.status(404).json({ error: 'OpenAPI spec not found.' });
    }
    res.sendFile('openapi.yaml', { root: docsDir });
  });

  // 4. Per-install token gate on EVERY other /api call (VERIFY A3)
  app.use('/api', (req, res, next) => {
    const headerTok = String(req.headers['x-subdrop-token'] || '');
    // Allow ?token= strictly on EventSource SSE endpoint (and media/thumb GETs for <img>/<video>)
    const isMediaOrSse = req.method === 'GET' && /\/(events|media|thumb)$/.test(req.path);
    const queryTok = isMediaOrSse ? String(req.query.token || '') : '';
    const candidate = headerTok || queryTok;
    if (!verifyTokenConstantTime(candidate, installToken)) {
      return res.status(401).json({ error: 'Unauthorized: missing or invalid subdrop session token.' });
    }
    next();
  });

  app.use('/api/projects', createProjectsRouter(db));
  app.use('/api/library', createLibraryRouter(db));
  app.use('/api/ai', createAiRouter());
  app.use('/api', createAiRouter());

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Not Found' });
  });

  // Serve built SPA static assets (dot-dir safe via root option — VERIFY N2)
  const distDir = cfg.distDir;
  if (fs.existsSync(distDir)) {
    app.use('/assets', express.static(path.join(distDir, 'assets'), { dotfiles: 'allow' }));
    app.use('/brand', express.static(path.join(distDir, 'brand'), { dotfiles: 'allow' }));
    app.use('/embed', express.static(path.join(distDir, 'embed'), { dotfiles: 'allow' }));
  }

  // SPA fallback: injects the per-install token into <meta name="subdrop-token"> and serves with root safety
  const serveIndex = (_req, res) => {
    const indexPath = path.join(distDir, 'index.html');
    if (!fs.existsSync(indexPath)) {
      return res.status(503).type('text/plain').send('subdrop UI bundle missing. Reinstall subdrop or run npm run build.');
    }
    const html = fs.readFileSync(indexPath, 'utf8').replace(
      /<meta\s+name="subdrop-token"\s+content="[^"]*"\s*\/?>/i,
      `<meta name="subdrop-token" content="${installToken}" />`
    );
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.send(html);
  };

  app.get('/{*splat}', (req, res) => {
    if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'Not Found' });
    serveIndex(req, res);
  });

  return { app, db, port: effectivePort, host: cfg.host, installToken };
}

export function startServer(options = {}) {
  const cfg = getServerConfig();
  const port = Number(options.port || cfg.port);
  const host = options.host || cfg.host;
  const { app, db } = createApp({ ...options, port });

  return new Promise((resolve, reject) => {
    const server = app.listen(port, host, (err) => {
      if (err) {
        console.error(`[subdrop] Failed to listen on http://${host}:${port} — ${err.message}`);
        return reject(err);
      }
      console.log(`[subdrop] Ready at http://${host}:${port}`);
      resolve({ server, db, host, port });
    });
    server.on('error', (err) => {
      if (err?.code === 'EADDRINUSE') {
        console.error(`[subdrop] Port ${port} is already in use. Set PORT=<free-port> and try again.`);
      } else {
        console.error(`[subdrop] Server error: ${err?.message || err}`);
      }
      reject(err);
    });
  });
}

// Run directly if executed as main module
const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  startServer().catch(() => process.exit(1));
}
