import path from 'node:path';
import fs from 'node:fs';

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import {
  INSTALL_HINT,
  PACKAGE_ROOT,
  findWowSimCli,
  getHelpCommands,
  getVersion,
} from '../cli-runner.js';
import { jsonResult, toolError } from './response.js';

export interface EngineCapabilities {
  simJson: boolean;
  siml: boolean;
  decodeLink: boolean;
}

export interface EngineStatus {
  ok: true;
  installed: boolean;
  engine: 'wowsimcli';
  path?: string;
  source?: string;
  version?: string;
  commands?: string[];
  capabilities?: EngineCapabilities;
  simlReference?: { path: string; exists: boolean };
  hint?: string;
  error?: string;
}

export function simlReferencePath(): string {
  return path.join(PACKAGE_ROOT, 'skills', 'wowforever-sim', 'references', 'siml-reference.md');
}

export async function getEngineStatus(): Promise<EngineStatus> {
  const referencePath = simlReferencePath();
  const simlReference = { path: referencePath, exists: fs.existsSync(referencePath) };
  const location = findWowSimCli();
  if (!location) {
    return {
      ok: true,
      installed: false,
      engine: 'wowsimcli',
      simlReference,
      hint: INSTALL_HINT,
    };
  }
  try {
    const [version, commands] = await Promise.all([
      getVersion({ cliPath: location.path }),
      getHelpCommands({ cliPath: location.path }),
    ]);
    const capabilities: EngineCapabilities = {
      simJson: commands.includes('sim'),
      siml: commands.includes('siml'),
      decodeLink: commands.includes('decodelink'),
    };
    return {
      ok: true,
      installed: true,
      engine: 'wowsimcli',
      path: location.path,
      source: location.source,
      version,
      commands,
      capabilities,
      simlReference,
    };
  } catch (error) {
    return {
      ok: true,
      installed: false,
      engine: 'wowsimcli',
      path: location.path,
      source: location.source,
      simlReference,
      error: error instanceof Error ? error.message : String(error),
      hint: 'wowsimcli was found but failed to run. Re-run scripts/ensure-wowsimcli.ps1 -Force to reinstall it.',
    };
  }
}

export function registerStatusTool(server: McpServer): void {
  server.registerTool(
    'wowsim_status',
    {
      title: 'WoW Forever sim engine status',
      description:
        'Check whether the local wowsimcli engine is installed, which version it is, which commands it supports ' +
        '(sim / siml / decodelink) and where the SIML reference lives. Call this first when a simulation tool reports a missing engine.',
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => {
      try {
        return jsonResult((await getEngineStatus()) as unknown as Record<string, unknown>);
      } catch (error) {
        return toolError('wowsim_status', error);
      }
    },
  );
}
