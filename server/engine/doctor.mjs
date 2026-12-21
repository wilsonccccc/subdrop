import fs from 'node:fs';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { getServerConfig, resolveDataDir } from '../config.mjs';

function tryExec(cmd, args, opts = {}) {
  try {
    const out = execFileSync(cmd, args, { encoding: 'utf8', timeout: 8000, stdio: ['ignore', 'pipe', 'pipe'], ...opts });
    return { ok: true, out: String(out || '').trim() };
  } catch (err) {
    return { ok: false, out: String(err.stdout || err.stderr || err.message || '').trim() };
  }
}

/**
 * Deterministic local environment diagnostics (R9 kordoc model: zero AI keys or LLM SDKs required).
 */
export async function runDoctorChecks(dataDir, { lang = 'en' } = {}) {
  const isKo = String(lang || 'en').toLowerCase().startsWith('ko');
  const cfg = getServerConfig();
  const dir = resolveDataDir(dataDir);
  const isMac = process.platform === 'darwin';
  const isArm64 = process.arch === 'arm64';
  const checks = [];

  const [maj, min] = process.versions.node.split('.').map(Number);
  const nodeOk = maj > 22 || (maj === 22 && min >= 13);
  checks.push({
    key: 'node',
    name: isKo ? 'Node.js 런타임' : 'Node.js runtime',
    status: nodeOk ? 'ok' : 'fail',
    detail: `v${process.versions.node} (>=22.13)`,
    install: nodeOk ? '' : isMac ? 'brew install node@22' : 'Install Node.js >= 22.13',
  });

  const ff = tryExec(cfg.ffmpegBin, ['-version']);
  const fp = tryExec(cfg.ffprobeBin, ['-version']);
  checks.push({
    key: 'ffmpeg',
    name: 'ffmpeg / ffprobe',
    status: ff.ok && fp.ok ? 'ok' : 'fail',
    detail: ff.ok ? ff.out.split('\n')[0] : (isKo ? '설치되지 않음' : 'not found'),
    install: ff.ok && fp.ok ? '' : isMac ? 'brew install ffmpeg' : 'sudo apt-get install -y ffmpeg',
  });

  const yt = tryExec(cfg.ytdlpBin, ['--version']);
  checks.push({
    key: 'ytdlp',
    name: 'yt-dlp',
    status: yt.ok ? 'ok' : 'fail',
    detail: yt.ok ? `v${yt.out.split('\n')[0]}` : (isKo ? '설치되지 않음' : 'not found'),
    install: yt.ok ? '' : isMac ? 'brew install yt-dlp' : 'pip install -U yt-dlp',
  });

  const pyCandidates = [...new Set([cfg.pythonBin, ...(isMac ? ['/usr/bin/python3', 'python3'] : ['python3'])].filter(Boolean))];
  let mods = { mlx_whisper: false, faster_whisper: false };
  let workingPy = cfg.pythonBin;
  for (const pyBin of pyCandidates) {
    if (pyBin.startsWith('/') && !fs.existsSync(pyBin)) continue;
    const pyLibs = tryExec(
      pyBin,
      ['-c', 'import json, importlib.util as u; print(json.dumps({"mlx_whisper": bool(u.find_spec("mlx_whisper")), "faster_whisper": bool(u.find_spec("faster_whisper"))}))'],
      { timeout: 10000 }
    );
    if (pyLibs.ok) {
      try {
        const parsed = JSON.parse(pyLibs.out);
        if (parsed.mlx_whisper || parsed.faster_whisper) {
          mods = parsed;
          workingPy = pyBin;
          break;
        }
      } catch {}
    }
  }
  const wcppOk = tryExec(cfg.whisperCppBin, ['--help']).ok && Boolean(cfg.whisperCppModel) && fs.existsSync(cfg.whisperCppModel);
  const hasWhisper = mods.mlx_whisper || mods.faster_whisper || wcppOk;

  checks.push({
    key: 'whisper',
    name: isKo ? '로컬 음성 인식 (Whisper)' : 'Local transcription (Whisper)',
    status: hasWhisper ? 'ok' : 'warn',
    detail: hasWhisper
      ? `mlx=${mods.mlx_whisper}, faster-whisper=${mods.faster_whisper}, whisper.cpp=${wcppOk} (${workingPy.split('/').pop()})`
      : (isKo ? '로컬 Whisper 미준비 (자막 있는 YouTube 영상은 그대로 추출돼요)' : 'No local Whisper ready (YouTube videos with captions still work)'),
    install: hasWhisper
      ? ''
      : isMac && isArm64
        ? (isKo ? 'pip install mlx-whisper   # 또는 WHISPER_PYTHON=/경로/python 설정' : 'pip install mlx-whisper   # or set WHISPER_PYTHON=/path/to/python')
        : 'pip install faster-whisper',
  });

  const chromeOk = Boolean(cfg.chromePath) || tryExec('which', ['google-chrome']).ok || tryExec('which', ['chromium']).ok;
  checks.push({
    key: 'chrome',
    name: isKo ? '헤드리스 Chrome (자막 입히기·PDF)' : 'Headless Chrome (burn-in & PDF)',
    status: chromeOk ? 'ok' : 'warn',
    detail: chromeOk
      ? (isKo ? '사용 가능' : 'available')
      : (isKo ? '없음 (읽기·SRT/VTT/ASS 내보내기는 정상 동작해요)' : 'not found (player and SRT/VTT/ASS exports still work)'),
    install: chromeOk ? '' : isMac ? 'brew install --cask google-chrome' : 'npx playwright-core install chromium',
  });

  // Optional Claude MCP connection check (informational only — never required for deterministic core!)
  const claudeVer = tryExec(cfg.claudeBin || 'claude', ['--version']);
  checks.push({
    key: 'claude',
    name: isKo ? 'Claude 연결 (선택: 번역·요약·모션)' : 'Claude CLI (optional: translate, summarize, motion)',
    status: claudeVer.ok ? 'ok' : 'warn',
    detail: claudeVer.ok
      ? `${claudeVer.out} · ${isKo ? 'MCP 연결: npx -y github:woocheol33/subdrop setup' : 'Connect MCP: npx -y github:woocheol33/subdrop setup'}`
      : (isKo ? '미설치 (번역·요약·모션은 내 Claude가 MCP로 처리해요)' : 'not found (optional — connect Claude via MCP for translation & summary)'),
    install: claudeVer.ok ? '' : 'npm install -g @anthropic-ai/claude-code && npx -y github:woocheol33/subdrop setup',
  });

  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const df = tryExec('df', ['-Pk', dir]);
  let availGb = null;
  if (df.ok) {
    const parts = df.out.split('\n')[1]?.trim().split(/\s+/);
    const kb = Number(parts?.[3] || 0);
    if (Number.isFinite(kb) && kb > 0) availGb = Number((kb / 1024 / 1024).toFixed(2));
  }
  checks.push({
    key: 'disk',
    name: isKo ? '디스크 여유 공간' : 'Disk space',
    status: availGb === null ? 'warn' : availGb >= 2.0 ? 'ok' : 'fail',
    detail: availGb !== null ? (isKo ? `${availGb} GB 남음` : `${availGb} GB free`) : (isKo ? '확인 불가' : 'unknown'),
    install: availGb !== null && availGb < 2.0 ? (isKo ? '디스크 공간을 2 GB 이상 확보해 주세요' : 'Free at least 2 GB of disk space') : '',
  });

  const failed = checks.filter((c) => c.status === 'fail').length;
  const warned = checks.filter((c) => c.status === 'warn').length;
  return {
    ok: failed === 0,
    platform: `${process.platform}/${process.arch} (${os.cpus()?.[0]?.model || 'CPU'})`,
    dataDir: dir,
    checks,
    summary: { passed: checks.filter((c) => c.status === 'ok').length, warned, failed },
  };
}
