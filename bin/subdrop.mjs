#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_ROOT = path.resolve(__dirname, '..');

function readVersion() {
  try {
    return JSON.parse(fs.readFileSync(path.join(APP_ROOT, 'package.json'), 'utf8')).version || '0.2.0';
  } catch {
    return '0.2.0';
  }
}

function parseCliArgs(argv) {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--version' || a === '-v') flags.version = true;
    else if (a === '--help' || a === '-h') flags.help = true;
    else if (a === '--dry-run') flags.dryRun = true;
    else if (a === '--uninstall') flags.uninstall = true;
    else if (a === '--yes' || a === '-y') flags.yes = true;
    else if (a === '--no-open') flags.noOpen = true;
    else if (a === '--mock') flags.mock = true;
    else if ((a === '--lang' || a === '--to' || a === '-o' || a === '--out' || a === '--port' || a === '--rights' || a === '--client' || a === '--scope') && i + 1 < argv.length) {
      const key = a === '-o' ? 'out' : a.replace(/^--/, '');
      flags[key] = argv[++i];
    } else if (a.startsWith('--')) {
      const [k, v] = a.slice(2).split('=');
      flags[k] = v === undefined ? true : v;
    } else {
      positionals.push(a);
    }
  }
  return { positionals, flags };
}

function openBrowser(url) {
  if (process.platform === 'darwin') execFile('open', [url], () => {});
  else if (process.platform === 'win32') execFile('cmd', ['/c', 'start', '', url], () => {});
  else execFile('xdg-open', [url], () => {});
}

function printHelp(lang) {
  const ko = lang === 'ko';
  console.log(ko ? `subdrop — 결정적 영상 자막 추출 · 로컬 학습 플레이어 (내 Claude와 MCP 연동)

사용법:
  subdrop open                     로컬 학습 플레이어 실행 (기본: http://127.0.0.1:8830)
  subdrop get <url|file> [-o dir]  다운로드·자막 추출(Whisper/YouTube) 후 파일 저장 (AI 미포함)
  subdrop doctor [--lang ko|en]    ffmpeg, yt-dlp, Whisper, Chrome 점검
  subdrop setup [--dry-run]        Claude Desktop / Code / Cursor / Codex MCP 자동 등록
  subdrop setup --uninstall        등록한 MCP 설정 제거
  subdrop reset-demo --yes         샘플(NASA)만 초기화 (내 영상·노트 유지)
  subdrop mcp                      stdio MCP 서버 실행
  subdrop --version                버전 출력
` : `subdrop — deterministic video transcript extractor & local study player (connect Claude via MCP)

Usage:
  subdrop open                     Start the local study player (default: http://127.0.0.1:8830)
  subdrop get <url|file> [-o dir]  Download & extract timed cues (YouTube captions or local Whisper; no AI inside)
  subdrop doctor [--lang ko|en]    Check ffmpeg, yt-dlp, Whisper, Chrome, and optional Claude CLI
  subdrop setup [--dry-run]        Register MCP in Claude Desktop / Code / Cursor / Codex
  subdrop setup --uninstall        Remove registered MCP entries
  subdrop reset-demo --yes         Reset the NASA sample only (keeps your videos & notes)
  subdrop mcp                      Run the stdio MCP server
  subdrop --version                Print version
`);
}

async function main() {
  const { positionals, flags } = parseCliArgs(process.argv.slice(2));
  const lang = String(flags.lang || process.env.SUBDROP_LANG || 'en').toLowerCase().startsWith('ko') ? 'ko' : 'en';

  if (flags.version) {
    console.log(readVersion());
    return;
  }

  const cmd = positionals[0] || 'start';
  if (flags.help || cmd === 'help') {
    printHelp(lang);
    return;
  }

  // Enforce Node >=22.13 before importing node:sqlite modules
  const [maj, min] = process.versions.node.split('.').map(Number);
  if (maj < 22 || (maj === 22 && min < 13)) {
    console.error(`[subdrop] Node.js >=22.13 is required (current: v${process.versions.node}).`);
    process.exit(1);
  }

  if (cmd === 'doctor') {
    const { runDoctorChecks } = await import('../server/engine/doctor.mjs');
    const report = await runDoctorChecks(undefined, { lang });
    console.log(`subdrop doctor (${report.platform})`);
    for (const c of report.checks) {
      const tag = c.status === 'ok' ? 'OK  ' : c.status === 'warn' ? 'WARN' : 'FAIL';
      console.log(`  [${tag}] ${c.name}: ${c.detail}`);
      if (c.install) console.log(`         -> ${c.install}`);
    }
    console.log(lang === 'ko'
      ? `요약: 정상 ${report.summary.passed}, 주의 ${report.summary.warned}, 실패 ${report.summary.failed}`
      : `Summary: ${report.summary.passed} ok, ${report.summary.warned} warn, ${report.summary.failed} fail`);
    process.exit(report.ok ? 0 : 1);
  }

  if (cmd === 'setup') {
    const { runMcpSetup } = await import('../server/engine/setup.mjs');
    const only = flags.client ? String(flags.client).split(',').map((s) => s.trim()).filter(Boolean) : [];
    const scope = flags.scope === 'project' ? 'project' : 'user';
    const res = runMcpSetup({ dryRun: Boolean(flags.dryRun), uninstall: Boolean(flags.uninstall), only, scope });
    for (const r of res.results) {
      console.log(`  [${r.action}] ${r.name}: ${r.configPath}${r.reason ? ` (${r.reason})` : ''}`);
      if (res.dryRun && r.action === 'would-write') {
        console.log('    + mcpServers.subdrop = { command: "npx", args: ["-y", "github:woocheol33/subdrop", "mcp"] }');
      } else if (res.dryRun && r.action === 'would-remove') {
        console.log('    - mcpServers.subdrop');
      }
    }
    if (res.dryRun) console.log('[subdrop] Dry run only — no files were created or modified.');
    return;
  }

  if (cmd === 'mcp') {
    const { runMcpStdio } = await import('../server/mcp.mjs');
    await runMcpStdio();
    return;
  }

  if (cmd === 'reset-demo') {
    if (!flags.yes) {
      console.error('[subdrop] Refusing to reset sample without --yes flag.');
      process.exit(1);
    }
    const { createDb } = await import('../server/db.mjs');
    const { resetDemoSamples } = await import('../server/seed.mjs');
    const db = createDb();
    const out = resetDemoSamples(db);
    console.log(`[subdrop] Sample reset complete (${out.removedCount} sample removed, NASA demo reseeded). Your videos and notes were untouched.`);
    return;
  }

  if (cmd === 'open' || cmd === 'start' || cmd === 'serve') {
    // NEVER attempt to run npm run build at runtime (VERIFY A4).
    const distIndex = path.join(APP_ROOT, 'dist', 'index.html');
    if (!fs.existsSync(distIndex)) {
      console.error('[subdrop] UI bundle (dist/index.html) is missing. Reinstall subdrop or run `npm run build` from source.');
      process.exit(1);
    }
    const { startServer } = await import('../server/index.mjs');
    const port = flags.port ? Number(flags.port) : undefined;
    try {
      const { host, port: boundPort } = await startServer({ port });
      if (!flags.noOpen && process.env.SUBDROP_NO_OPEN !== '1' && process.stdout.isTTY) {
        openBrowser(`http://${host}:${boundPort}`);
      }
    } catch {
      process.exit(1);
    }
    return;
  }

  // Deterministic transcript extraction: subdrop get <url|file> [-o dir] (or subdrop <url|file>)
  const targetInput = cmd === 'get' ? positionals[1] : cmd;
  if (!targetInput) {
    printHelp(lang);
    process.exit(1);
  }
  const { processVideo } = await import('../server/sdk.mjs');
  const outDir = flags.out ? String(flags.out) : process.cwd();
  const res = await processVideo({
    urlOrPath: targetInput,
    outDir,
    targetLang: flags.to || (lang === 'en' ? 'en' : 'ko'),
    rightsType: flags.rights || 'personal_study',
    whisperProvider: flags.mock ? 'mock' : undefined,
  });
  console.log(JSON.stringify(res, null, 2));
}

main().catch((err) => {
  console.error(`[subdrop] ${err?.message || err}`);
  process.exit(1);
});
