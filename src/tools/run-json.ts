import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import { runJsonRequest, type RunJsonInput } from '../sim-service.js';
import { jsonResult, toolError } from './response.js';

export function registerRunJsonTool(server: McpServer): void {
  server.registerTool(
    'wowsim_run_json',
    {
      title: 'Run a WoW Forever simulation from RaidSimRequest JSON',
      description:
        'Run a RaidSimRequest (protojson: raid, encounter, simOptions) with `wowsimcli sim --infile request.json` and ' +
        'return a concise structured summary: DPS mean/stdev, iterations, duration, players and an optional per-spell ' +
        'breakdown (spell ids, DPS share, casts per iteration, crit%). Raw combat logs are never returned.',
      inputSchema: {
        request: z
          .union([z.record(z.string(), z.unknown()), z.string()])
          .describe('RaidSimRequest protojson object (or its JSON text). Must contain `simOptions`, `raid.parties[].players[]` and `encounter`.'),
        iterations: z.number().int().positive().optional().describe('Override simOptions.iterations.'),
        seed: z.number().int().nonnegative().optional().describe('Override simOptions.randomSeed (fixed seed for reproducibility).'),
        include_breakdown: z
          .boolean()
          .optional()
          .describe('Include per-spell DPS share, casts per iteration and crit% (default true).'),
        max_spells: z.number().int().positive().optional().describe('Max spell rows in the breakdown (default 15).'),
        timeout_ms: z.number().int().positive().optional().describe('Engine timeout in milliseconds.'),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const input: RunJsonInput = { request: args.request };
        if (args.iterations !== undefined) input.iterations = args.iterations;
        if (args.seed !== undefined) input.seed = args.seed;
        if (args.include_breakdown !== undefined) input.includeBreakdown = args.include_breakdown;
        if (args.max_spells !== undefined) input.maxSpells = args.max_spells;
        if (args.timeout_ms !== undefined) input.timeoutMs = args.timeout_ms;
        const result = await runJsonRequest(input);
        return jsonResult({ ok: true, ...result } as unknown as Record<string, unknown>);
      } catch (error) {
        return toolError('wowsim_run_json', error);
      }
    },
  );
}
