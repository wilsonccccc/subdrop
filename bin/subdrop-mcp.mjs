#!/usr/bin/env node
import { runMcpStdio } from '../server/mcp.mjs';

runMcpStdio().catch((err) => {
  console.error(`[subdrop-mcp] ${err?.message || err}`);
  process.exit(1);
});
