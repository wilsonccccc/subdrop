import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function getClientConfigTargets(homeDir = os.homedir()) {
  const isMac = process.platform === 'darwin';
  const isWin = process.platform === 'win32';
  const claudeDesktopPath = isMac
    ? path.join(homeDir, 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json')
    : isWin
      ? path.join(process.env.APPDATA || path.join(homeDir, 'AppData', 'Roaming'), 'Claude', 'claude_desktop_config.json')
      : path.join(homeDir, '.config', 'Claude', 'claude_desktop_config.json');

  return [
    { id: 'claude-desktop', name: 'Claude Desktop', format: 'json', configPath: claudeDesktopPath },
    { id: 'claude-code', name: 'Claude Code', format: 'json', configPath: path.join(homeDir, '.claude.json') },
    { id: 'cursor', name: 'Cursor', format: 'json', configPath: path.join(homeDir, '.cursor', 'mcp.json') },
    { id: 'codex', name: 'Codex CLI', format: 'toml', configPath: path.join(homeDir, '.codex', 'config.toml') },
  ];
}

const MCP_ENTRY = {
  command: 'npx',
  args: ['-y', 'github:woocheol33/subdrop', 'mcp'],
};

const CODEX_BLOCK_RE = /\n?\[mcp_servers\.subdrop\][\s\S]*?(?=\n\[|$)/g;
const CODEX_BLOCK = `\n[mcp_servers.subdrop]\ncommand = "npx"\nargs = ["-y", "github:woocheol33/subdrop", "mcp"]\n`;

function upsertJsonConfig(existingText, uninstall) {
  let obj = {};
  if (existingText && existingText.trim()) {
    obj = JSON.parse(existingText);
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
      throw new Error('Existing JSON config is not an object');
    }
  }
  const servers = obj.mcpServers && typeof obj.mcpServers === 'object' ? { ...obj.mcpServers } : {};
  if (uninstall) {
    if (!('subdrop' in servers)) return { changed: false, nextText: existingText };
    delete servers.subdrop;
    obj.mcpServers = servers;
  } else {
    const cur = servers.subdrop;
    if (cur && cur.command === MCP_ENTRY.command && JSON.stringify(cur.args) === JSON.stringify(MCP_ENTRY.args)) {
      return { changed: false, nextText: existingText };
    }
    servers.subdrop = MCP_ENTRY;
    obj.mcpServers = servers;
  }
  return { changed: true, nextText: JSON.stringify(obj, null, 2) + '\n' };
}

function upsertTomlConfig(existingText, uninstall) {
  const cur = String(existingText || '');
  const hasBlock = /\[mcp_servers\.subdrop\]/.test(cur);
  if (uninstall) {
    if (!hasBlock) return { changed: false, nextText: cur };
    return { changed: true, nextText: cur.replace(CODEX_BLOCK_RE, '').trimEnd() + '\n' };
  }
  if (hasBlock) {
    const cleaned = cur.replace(CODEX_BLOCK_RE, '').trimEnd();
    const next = (cleaned ? cleaned + '\n' : '') + CODEX_BLOCK;
    if (next.trim() === cur.trim()) return { changed: false, nextText: cur };
    return { changed: true, nextText: next };
  }
  return { changed: true, nextText: (cur.trimEnd() ? cur.trimEnd() + '\n' : '') + CODEX_BLOCK };
}

/**
 * Idempotent, backup-safe MCP setup for Claude Desktop, Claude Code, Cursor, and Codex.
 * In `--dry-run` mode, NEVER creates directories, backups, or writes any file on disk.
 */
export function runMcpSetup({ homeDir = os.homedir(), dryRun = false, uninstall = false, only = [], scope = 'user', projectDir = process.cwd() } = {}) {
  const targets = scope === 'project'
    ? [{ id: 'claude-code', name: 'Claude Code (project .mcp.json)', format: 'json', configPath: path.join(projectDir, '.mcp.json') }]
    : getClientConfigTargets(homeDir);
  const filter = new Set((only || []).map((s) => String(s).toLowerCase()));
  const results = [];

  for (const t of targets) {
    if (filter.size && !filter.has(t.id)) continue;
    const exists = fs.existsSync(t.configPath);
    const parentExists = fs.existsSync(path.dirname(t.configPath));

    // Only auto-configure clients whose config file or parent dir exists (or explicitly requested).
    if (!filter.size && !exists && !parentExists && t.id !== 'claude-code') {
      results.push({ id: t.id, name: t.name, configPath: t.configPath, action: 'skipped', reason: 'client not detected' });
      continue;
    }

    const existingText = exists ? fs.readFileSync(t.configPath, 'utf8') : '';
    let plan;
    try {
      plan = t.format === 'toml'
        ? upsertTomlConfig(existingText, uninstall)
        : upsertJsonConfig(existingText, uninstall);
    } catch (err) {
      results.push({ id: t.id, name: t.name, configPath: t.configPath, action: 'error', reason: err.message });
      continue;
    }

    if (!plan.changed) {
      results.push({ id: t.id, name: t.name, configPath: t.configPath, action: 'unchanged' });
      continue;
    }

    if (dryRun) {
      results.push({
        id: t.id,
        name: t.name,
        configPath: t.configPath,
        action: uninstall ? 'would-remove' : 'would-write',
        preview: plan.nextText,
      });
      continue;
    }

    fs.mkdirSync(path.dirname(t.configPath), { recursive: true });
    let backupPath = '';
    if (exists) {
      backupPath = `${t.configPath}.bak.${Date.now()}`;
      fs.copyFileSync(t.configPath, backupPath);
    }
    fs.writeFileSync(t.configPath, plan.nextText, { encoding: 'utf8', mode: 0o600 });
    results.push({
      id: t.id,
      name: t.name,
      configPath: t.configPath,
      action: uninstall ? 'removed' : 'written',
      backupPath,
    });
  }

  return { dryRun, uninstall, results };
}
