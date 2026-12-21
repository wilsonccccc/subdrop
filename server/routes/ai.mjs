import express from 'express';
import { runDoctorChecks } from '../engine/doctor.mjs';

/**
 * R9 kordoc model: zero in-app AI providers or API keys.
 * Exposes local environment diagnostics only (absolute dataDir masked).
 */
export function createAiRouter() {
  const router = express.Router();

  router.get('/doctor', async (req, res) => {
    const lang = String(req.query.lang || 'en').startsWith('ko') ? 'ko' : 'en';
    const report = await runDoctorChecks(undefined, { lang });
    const { dataDir: _omitted, ...publicReport } = report;
    res.json({ ...publicReport, dataDir: '~/.subdrop' });
  });

  return router;
}
