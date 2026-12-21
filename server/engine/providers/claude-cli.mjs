import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { getServerConfig } from '../../config.mjs';
import { ProviderError } from './base.mjs';

export function buildCleanClaudeEnv() {
  if (process.env.CLAUDE_CLI_KEEP_ENV === '1') return { ...process.env };
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (key === 'CLAUDECODE' || key.startsWith('CLAUDE_CODE_')) {
      delete env[key];
    }
  }
  if (typeof env.ANTHROPIC_API_KEY === 'string' && env.ANTHROPIC_API_KEY.startsWith('sk-ant-usr-')) {
    delete env.ANTHROPIC_API_KEY;
  }
  return env;
}

export function runClaudeCli(prompt, model, { signal, timeoutMs = 180000 } = {}) {
  const cfg = getServerConfig();
  const chosenModel = model || cfg.claudeModel || 'sonnet';
  const claudeBin = cfg.claudeBin || 'claude';

  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('Job cancelled'));

    // Run in an isolated temp dir with tools and MCP servers disabled so untrusted transcript text
    // can never invoke local tools or read user files (VERIFY A15).
    const tmpCwd = fs.mkdtempSync(path.join(os.tmpdir(), 'subdrop-claude-'));
    const p = spawn(
      claudeBin,
      ['-p', '--model', chosenModel, '--output-format', 'text', '--tools', '', '--strict-mcp-config'],
      { cwd: tmpCwd, env: buildCleanClaudeEnv() }
    );

    let out = '';
    let err = '';
    let settled = false;

    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      try {
        fs.rmSync(tmpCwd, { recursive: true, force: true });
      } catch {
        // ignore temp cleanup errors
      }
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      try { p.kill('SIGTERM'); } catch {}
      cleanup();
      reject(new Error('Job cancelled'));
    };

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { p.kill('SIGTERM'); } catch {}
      cleanup();
      reject(new ProviderError(`claude CLI timed out after ${Math.round(timeoutMs / 1000)}s`, {
        provider: 'claude-cli',
        code: 'timeout',
      }));
    }, timeoutMs);

    signal?.addEventListener('abort', onAbort, { once: true });
    p.stdin.on('error', () => {});
    p.stdin.write(prompt);
    p.stdin.end();
    p.on('error', (e) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new ProviderError(`claude CLI execution failed: ${e.message}`, { provider: 'claude-cli' }));
    });
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err += d));
    p.on('close', (code) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (code === 0) resolve(out);
      else {
        reject(new ProviderError(`claude CLI exited ${code}: ${(err || out).slice(-320)}`, {
          provider: 'claude-cli',
        }));
      }
    });
  });
}

export const claudeCliAdapter = {
  id: 'claude-cli',
  name: 'Claude CLI',
  recommended: true,
  isLocal: true,
  requiresKey: false,
  requiresBaseUrl: false,
  defaultModel: 'sonnet',
  models: ['sonnet', 'opus', 'haiku'],
  envVars: [],
  notesKo: '자연스러운 한국어 번역·요약·모션 기획 품질에 가장 최적화되어 있어요 (API 키 불필요).',
  notesEn: 'Recommended default — tuned for natural phrasing, summaries, and motion-graphics planning.',

  async generate({ prompt, model, signal, timeoutMs }) {
    return runClaudeCli(prompt, model || getServerConfig().claudeModel || 'sonnet', { signal, timeoutMs });
  },

  async testConnection({ model } = {}) {
    const t0 = Date.now();
    const claudeBin = getServerConfig().claudeBin || 'claude';
    try {
      const ver = execFileSync(claudeBin, ['--version'], {
        encoding: 'utf8',
        timeout: 6000,
        env: buildCleanClaudeEnv(),
      }).trim();
      const statusOut = execFileSync(claudeBin, ['auth', 'status'], {
        encoding: 'utf8',
        timeout: 6000,
        env: buildCleanClaudeEnv(),
      }).trim();
      const parsed = JSON.parse(statusOut);
      if (!parsed.loggedIn) {
        return {
          ok: false,
          provider: 'claude-cli',
          model: model || this.defaultModel,
          isLocal: true,
          latencyMs: Date.now() - t0,
          detail: 'Claude CLI is installed but not logged in. Run `claude auth login`.',
        };
      }
      return {
        ok: true,
        provider: 'claude-cli',
        model: model || this.defaultModel,
        isLocal: true,
        latencyMs: Date.now() - t0,
        detail: `${ver} · logged in (${parsed.authMethod || 'claude.ai'})`,
      };
    } catch (err) {
      return {
        ok: false,
        provider: 'claude-cli',
        model: model || this.defaultModel,
        isLocal: true,
        latencyMs: Date.now() - t0,
        detail: `Claude CLI check failed: ${err.message}`,
      };
    }
  },
};
