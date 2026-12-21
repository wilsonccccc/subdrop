import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'subdrop-bench-'));
const port = 18990 + Math.floor(Math.random() * 90);

const t0 = performance.now();
const child = spawn(process.execPath, [path.join(ROOT, 'bin', 'subdrop.mjs'), '--no-open'], {
  env: { ...process.env, SUBDROP_DATA_DIR: tmpDir, PORT: String(port) },
  stdio: ['ignore', 'pipe', 'pipe'],
});

let readyMs = null;
try {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (res.ok) {
        readyMs = Math.round(performance.now() - t0);
        break;
      }
    } catch {
      // retry until listening
    }
    await new Promise((r) => setTimeout(r, 25));
  }
  console.log(JSON.stringify({
    platform: process.platform,
    arch: process.arch,
    cpus: os.cpus().length,
    cpuModel: os.cpus()[0]?.model || 'unknown',
    node: process.version,
    coldStartMs: readyMs,
  }, null, 2));
} finally {
  try { child.kill('SIGTERM'); } catch {}
  await new Promise((r) => setTimeout(r, 200));
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
