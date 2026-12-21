import express from 'express';
import { runDoctorChecks } from '../engine/doctor.mjs';
import {
  getPublicAiConfig,
  testProviderConnection,
  updateAiConfig,
} from '../engine/providers/index.mjs';

const FORBIDDEN_HTTP_KEYS = new Set([
  'whisperCppBin',
  'whisperCppModel',
  'ffmpegBin',
  'ffprobeBin',
  'ytdlpBin',
  'pythonBin',
  'claudeBin',
  'chromePath',
]);

function hasForbiddenExecPath(obj) {
  if (!obj || typeof obj !== 'object') return false;
  for (const [k, v] of Object.entries(obj)) {
    if (FORBIDDEN_HTTP_KEYS.has(k)) return true;
    if (v && typeof v === 'object' && hasForbiddenExecPath(v)) return true;
  }
  return false;
}

export function createAiRouter() {
  const router = express.Router();

  router.get('/config', async (_req, res) => {
    try {
      res.json(await getPublicAiConfig());
    } catch (err) {
      res.status(500).json({ error: err?.message || 'Failed to read AI config.' });
    }
  });

  router.put('/config', async (req, res) => {
    // Reject any attempt to send executable/model paths over HTTP (VERIFY A1)
    if (hasForbiddenExecPath(req.body)) {
      return res.status(400).json({
        error: 'Executable and model paths cannot be set over HTTP. Configure them via environment variables.',
      });
    }
    try {
      const updated = await updateAiConfig(req.body || {});
      res.json(updated);
    } catch (err) {
      res.status(400).json({ error: err?.message || 'Invalid AI configuration.' });
    }
  });

  router.post('/test', async (req, res) => {
    if (hasForbiddenExecPath(req.body)) {
      return res.status(400).json({
        error: 'Executable and model paths cannot be supplied over HTTP.',
      });
    }
    try {
      const { provider, model, apiKey, baseUrl } = req.body || {};
      const result = await testProviderConnection({ provider, model, apiKey, baseUrl });
      res.status(result.ok ? 200 : 400).json(result);
    } catch (err) {
      res.status(400).json({ ok: false, detail: err?.message || 'Connection test failed.' });
    }
  });

  router.get('/doctor', async (req, res) => {
    const lang = String(req.query.lang || 'en').startsWith('ko') ? 'ko' : 'en';
    const report = await runDoctorChecks(undefined, { lang });
    // Never leak host absolute paths via HTTP (VERIFY_A4 minor)
    const { dataDir: _omitted, ...publicReport } = report;
    res.json({ ...publicReport, dataDir: '~/.subdrop' });
  });

  return router;
}
