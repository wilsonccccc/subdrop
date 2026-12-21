import { spawn } from 'node:child_process';

const server = spawn(process.execPath, ['server/index.mjs'], { stdio: 'inherit' });
const client = spawn('npx', ['vite'], { stdio: 'inherit' });

const shutdown = () => {
  try { server.kill('SIGTERM'); } catch {}
  try { client.kill('SIGTERM'); } catch {}
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
