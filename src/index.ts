#!/usr/bin/env node
/**
 * wowforever-sim MCP server (stdio).
 *
 * Tools:
 *   wowsim_status        — engine availability / version / capabilities
 *   wowsim_decode_link   — decode a wowsims.com/forever share URL
 *   wowsim_run_siml      — run a SIML setup or rotation
 *   wowsim_run_json      — run a RaidSimRequest protojson
 *   wowsim_compare_gear  — compare gear/weapon variants, sorted by DPS
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

import { PACKAGE_ROOT } from './cli-runner.js';
import { registerStatusTool } from './tools/status.js';
import { registerDecodeLinkTool } from './tools/decode-link.js';
import { registerRunSimlTool } from './tools/run-siml.js';
import { registerRunJsonTool } from './tools/run-json.js';
import { registerCompareGearTool } from './tools/compare-gear.js';
import { registerSearchItemsTool } from './tools/search-items.js';
import { registerGetPanelStateTool } from './tools/get-panel-state.js';
import { registerSetPanelStateTool } from './tools/set-panel-state.js';

function readPackageVersion(): string {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, 'package.json'), 'utf8')) as { version?: string };
    return pkg.version ?? '0.1.0';
  } catch {
    return '0.1.0';
  }
}

export const SERVER_NAME = 'wowforever-sim';
export const SERVER_VERSION = readPackageVersion();

export function createServer(): McpServer {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION });
  registerStatusTool(server);
  registerDecodeLinkTool(server);
  registerRunSimlTool(server);
  registerRunJsonTool(server);
  registerCompareGearTool(server);
  registerSearchItemsTool(server);
  registerGetPanelStateTool(server);
  registerSetPanelStateTool(server);
  return server;
}

async function main(): Promise<void> {
  const server = createServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  // stderr only: stdout is the JSON-RPC channel.
  process.stderr.write(`[${SERVER_NAME}] MCP server ${SERVER_VERSION} ready on stdio\n`);
}

function isDirectRun(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  const self = fileURLToPath(import.meta.url);
  return path.resolve(entry).toLowerCase() === path.resolve(self).toLowerCase();
}

if (isDirectRun()) {
  main().catch((error) => {
    process.stderr.write(`[${SERVER_NAME}] fatal: ${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
    process.exit(1);
  });
}
