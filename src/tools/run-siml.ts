import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import { runSimlScript, type RunSimlInput } from '../sim-service.js';
import { jsonResult, toolError } from './response.js';

export function toRunSimlInput(args: {
  siml: string;
  mode?: 'auto' | 'setup' | 'rotation';
  settings?: string;
  iterations?: number;
  seed?: number;
  include_breakdown?: boolean;
  max_spells?: number;
  include_timeline?: boolean;
  timeout_ms?: number;
}): RunSimlInput {
  const input: RunSimlInput = { siml: args.siml };
  if (args.mode !== undefined) input.mode = args.mode;
  if (args.settings !== undefined) input.settings = args.settings;
  if (args.iterations !== undefined) input.iterations = args.iterations;
  if (args.seed !== undefined) input.seed = args.seed;
  if (args.include_breakdown !== undefined) input.includeBreakdown = args.include_breakdown;
  if (args.max_spells !== undefined) input.maxSpells = args.max_spells;
  if (args.include_timeline !== undefined) input.includeTimeline = args.include_timeline;
  if (args.timeout_ms !== undefined) input.timeoutMs = args.timeout_ms;
  return input;
}

export function registerRunSimlTool(server: McpServer): void {
  server.registerTool(
    'wowsim_run_siml',
    {
      title: 'Run a WoW Forever simulation from SIML',
      description:
        'Run SIML text with wowsimcli and return a concise structured summary (DPS mean/stdev, iterations, duration, ' +
        'optional per-spell breakdown). A full setup (`x.siml`: siml 1 + spec + settings/gear/talents/rotation) is run ' +
        'with `wowsimcli sim --infile setup.siml`. A bare rotation (`.apl.siml`) is run with `wowsimcli siml sim` and ' +
        'needs `settings` (full-setup SIML or IndividualSimSettings JSON). `iterations`/`seed` override the setup sim options.',
      inputSchema: {
        siml: z
          .string()
          .describe('SIML text. Full setup (`siml 1`, `spec <name>`, settings/gear/talents/priority...) or a bare rotation `.apl.siml` (then pass `settings`).'),
        mode: z
          .enum(['auto', 'setup', 'rotation'])
          .optional()
          .describe('auto (default) detects a full setup vs a bare rotation; setup runs `wowsimcli sim`; rotation runs `wowsimcli siml sim`.'),
        settings: z
          .string()
          .optional()
          .describe('Character for a bare rotation: full-setup SIML text or IndividualSimSettings JSON (protojson).'),
        iterations: z.number().int().positive().optional().describe('Override the number of iterations (sets `sim: iterations` or the siml sim request).'),
        seed: z.number().int().nonnegative().optional().describe('Fixed RNG seed so runs are reproducible / comparable.'),
        include_breakdown: z
          .boolean()
          .optional()
          .describe('Include per-spell DPS share, casts per iteration and crit% (default true).'),
        max_spells: z.number().int().positive().optional().describe('Max spell rows in the breakdown (default 15).'),
        include_timeline: z
          .boolean()
          .optional()
          .describe('Rotation mode only: include the first-iteration APL timeline (can be long; default false).'),
        timeout_ms: z.number().int().positive().optional().describe('Engine timeout in milliseconds.'),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const result = await runSimlScript(toRunSimlInput(args));
        return jsonResult({ ok: true, ...result } as unknown as Record<string, unknown>);
      } catch (error) {
        return toolError('wowsim_run_siml', error);
      }
    },
  );
}
