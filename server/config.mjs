import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const APP_ROOT = path.resolve(__dirname, '..');

export const BRAND = {
  name: 'subdrop',
  version: readPackageVersion(),
  mcpName: 'io.github.woocheol33/subdrop',
  maker: 'UCHAL (woocheol33)',
  repoUrl: 'https://github.com/woocheol33/subdrop',
};

function readPackageVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(APP_ROOT, 'package.json'), 'utf8'));
    return String(pkg.version || '0.2.0');
  } catch {
    return '0.2.0';
  }
}

export const SUPPORTED_TARGET_LANGS = [
  { code: 'ko', nameEn: 'Korean', nameKo: '한국어', native: '한국어', maxCharsPerLine: 18, minDur: 1.2, maxDur: 6.0 },
  { code: 'en', nameEn: 'English', nameKo: '영어', native: 'English', maxCharsPerLine: 40, minDur: 1.2, maxDur: 6.5 },
  { code: 'ja', nameEn: 'Japanese', nameKo: '일본어', native: '日本語', maxCharsPerLine: 18, minDur: 1.2, maxDur: 6.0 },
  { code: 'zh-Hans', nameEn: 'Simplified Chinese', nameKo: '중국어(간체)', native: '简体中文', maxCharsPerLine: 16, minDur: 1.2, maxDur: 6.0 },
  { code: 'es', nameEn: 'Spanish', nameKo: '스페인어', native: 'Español', maxCharsPerLine: 40, minDur: 1.2, maxDur: 6.5 },
  { code: 'fr', nameEn: 'French', nameKo: '프랑스어', native: 'Français', maxCharsPerLine: 40, minDur: 1.2, maxDur: 6.5 },
  { code: 'de', nameEn: 'German', nameKo: '독일어', native: 'Deutsch', maxCharsPerLine: 40, minDur: 1.2, maxDur: 6.5 },
  { code: 'pt', nameEn: 'Portuguese', nameKo: '포르투갈어', native: 'Português', maxCharsPerLine: 40, minDur: 1.2, maxDur: 6.5 },
  { code: 'vi', nameEn: 'Vietnamese', nameKo: '베트남어', native: 'Tiếng Việt', maxCharsPerLine: 36, minDur: 1.2, maxDur: 6.5 },
  { code: 'id', nameEn: 'Indonesian', nameKo: '인도네시아어', native: 'Bahasa Indonesia', maxCharsPerLine: 40, minDur: 1.2, maxDur: 6.5 },
];

export const ALLOWED_ASPECT_RATIOS = ['16:9', '9:16', '1:1'];
export const ALLOWED_RIGHTS_TYPES = ['own', 'licensed', 'personal_study'];
export const ALLOWED_MEDIA_EXTS = new Set([
  '.mp4', '.mov', '.webm', '.mkv', '.m4v',
  '.mp3', '.m4a', '.wav', '.ogg', '.flac', '.aac', '.opus',
]);

export function resolveDataDir(overrideDir) {
  const raw = overrideDir || process.env.SUBDROP_DATA_DIR || path.join(os.homedir(), '.subdrop');
  return path.resolve(raw);
}

export function ensureDataDirs(dataDir = resolveDataDir()) {
  const jobsDir = path.join(dataDir, 'jobs');
  const uploadsDir = path.join(dataDir, 'uploads');
  for (const dir of [dataDir, jobsDir, uploadsDir]) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    try {
      fs.chmodSync(dir, 0o700);
    } catch {
      // ignore on platforms without POSIX chmod
    }
  }
  return { dataDir, jobsDir, uploadsDir };
}

export function getChromeExecutablePath() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }
  const candidates = process.platform === 'darwin'
    ? [
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        '/Applications/Chromium.app/Contents/MacOS/Chromium',
        '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
      ]
    : [
        '/usr/bin/google-chrome',
        '/usr/bin/chromium',
        '/usr/bin/chromium-browser',
      ];
  return candidates.find((p) => fs.existsSync(p)) || '';
}

let _cachedWhisperPython = null;
export function resolveDefaultWhisperPython() {
  if (process.env.WHISPER_PYTHON) return process.env.WHISPER_PYTHON;
  if (_cachedWhisperPython) return _cachedWhisperPython;
  const fallback = process.platform === 'win32' ? 'python' : 'python3';
  const candidates = process.platform === 'darwin'
    ? ['/usr/bin/python3', 'python3']
    : [fallback];
  for (const cand of candidates) {
    if (cand.startsWith('/') && !fs.existsSync(cand)) continue;
    try {
      const out = execFileSync(cand, [
        '-c',
        'import importlib.util as u; print("1" if (u.find_spec("mlx_whisper") or u.find_spec("faster_whisper")) else "0")',
      ], { encoding: 'utf8', timeout: 4000, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      if (out === '1') {
        _cachedWhisperPython = cand;
        return cand;
      }
    } catch {
      // keep probing
    }
  }
  _cachedWhisperPython = fallback;
  return fallback;
}

export function getBinaryPaths() {
  // Binary and model paths ONLY come from environment variables or system PATH (never HTTP).
  return {
    ffmpegBin: process.env.FFMPEG_BIN || 'ffmpeg',
    ffprobeBin: process.env.FFPROBE_BIN || 'ffprobe',
    ytdlpBin: process.env.YT_DLP_BIN || 'yt-dlp',
    pythonBin: resolveDefaultWhisperPython(),
    whisperCppBin: process.env.WHISPER_CPP_BIN || 'whisper-cli',
    whisperCppModel: process.env.WHISPER_CPP_MODEL || '',
    claudeBin: process.env.CLAUDE_BIN || 'claude',
    chromePath: getChromeExecutablePath(),
  };
}

export function getServerConfig() {
  const port = Math.max(1, Math.min(65535, Number(process.env.PORT || 8830)));
  // Always default to 127.0.0.1. Only explicit Docker/advanced opt-in allows overriding bind host.
  const rawHost = String(process.env.HOST || '127.0.0.1').trim();
  const host = rawHost === '127.0.0.1' || rawHost === 'localhost' || rawHost === '::1'
    ? rawHost
    : process.env.SUBDROP_ALLOW_NONLOOPBACK_BIND === '1'
      ? rawHost
      : '127.0.0.1';
  const dataDir = resolveDataDir();
  return {
    host,
    port,
    dataDir,
    jobsDir: path.join(dataDir, 'jobs'),
    uploadsDir: path.join(dataDir, 'uploads'),
    dbPath: path.join(dataDir, 'subdrop.sqlite'),
    tokenPath: path.join(dataDir, 'token'),
    aiConfigPath: path.join(dataDir, 'ai-config.json'),
    distDir: path.join(APP_ROOT, 'dist'),
    fixturesDir: path.join(APP_ROOT, 'fixtures'),
    llmConcurrency: Math.max(1, Math.min(12, Number(process.env.LLM_CONCURRENCY || 9))),
    studyBatchSize: Math.max(10, Math.min(80, Number(process.env.STUDY_BATCH_SIZE || 55))),
    maxDirectDownloadBytes: Number(process.env.MAX_DOWNLOAD_BYTES || 2 * 1024 * 1024 * 1024),
    maxUploadBytes: Number(process.env.MAX_UPLOAD_BYTES || 1 * 1024 * 1024 * 1024),
    claudeModel: process.env.CLAUDE_MODEL || 'sonnet',
    whisperModel: process.env.WHISPER_MODEL || (process.platform === 'darwin' && process.arch === 'arm64' ? 'mlx-community/whisper-small-mlx' : 'small'),
    whisperProvider: process.env.WHISPER_PROVIDER || 'auto',
    ytdlpCookiesFromBrowser: process.env.YT_DLP_COOKIES_FROM_BROWSER || '',
    ...getBinaryPaths(),
  };
}
