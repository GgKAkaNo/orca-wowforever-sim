import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import { compareGear, type CompareGearInput } from '../sim-service.js';
import type { GearVariantInput } from '../compare.js';
import { GEAR_SLOTS } from '../validation.js';
import { jsonResult, toolError } from './response.js';

const gearSlotSchema = z.enum(GEAR_SLOTS);

const replacementSchema = z.object({
  find: z.string().describe('Literal text to find.'),
  replace: z.string().describe('Literal replacement text.'),
  all: z.boolean().optional().describe('Replace every occurrence (default true); false replaces only the first.'),
});

const variantSchema = z.object({
  label: z.string().optional().describe('Display label for the candidate row (defaults to the slot/item or variant index).'),
  slot: gearSlotSchema.optional().describe('Gear slot to change: head, neck, ..., main_hand, off_hand, ranged.'),
  item: z
    .union([z.string(), z.number()])
    .optional()
    .describe('SIML: replacement value for the slot row, e.g. "seeping_willow + weapon_crusader". JSON: numeric item id (e.g. 12969).'),
  item_id: z.number().optional().describe('JSON only: numeric item id (alias for a numeric `item`).'),
  enchant: z.number().optional().describe('JSON only: enchant effect id set on the item (0 clears it).'),
  replace: z.array(replacementSchema).optional().describe('Literal find/replace edits applied to the base SIML or JSON text.'),
  siml: z.string().optional().describe('Complete SIML setup to use for this candidate instead of editing the base.'),
  json: z.union([z.record(z.string(), z.unknown()), z.string()]).optional().describe('Complete RaidSimRequest for this candidate.'),
});

export function toCompareGearInput(args: {
  base: string | Record<string, unknown>;
  base_format?: 'auto' | 'siml' | 'json';
  base_label?: string;
  variants: Array<Record<string, unknown>>;
  iterations?: number;
  seed?: number;
  timeout_ms?: number;
}): CompareGearInput {
  const input: CompareGearInput = {
    base: args.base,
    variants: args.variants as unknown as GearVariantInput[],
  };
  if (args.base_format !== undefined) input.baseFormat = args.base_format;
  if (args.base_label !== undefined) input.baseLabel = args.base_label;
  if (args.iterations !== undefined) input.iterations = args.iterations;
  if (args.seed !== undefined) input.seed = args.seed;
  if (args.timeout_ms !== undefined) input.timeoutMs = args.timeout_ms;
  return input;
}

export function registerCompareGearTool(server: McpServer): void {
  server.registerTool(
    'wowsim_compare_gear',
    {
      title: 'Compare gear or weapon variants in WoW Forever',
      description:
        'Run several candidate gear/weapon changes against a base SIML setup (`x.siml`) or RaidSimRequest JSON and return ' +
        'a DPS-sorted comparison table (dps, deltaDps, deltaPct relative to the base). Each variant can change a gear ' +
        'slot (SIML: slot + item name string; JSON: slot + numeric item id + optional enchant), apply literal find/replace ' +
        'edits, or supply a complete alternative siml/json. All runs are sequential with the same iterations and seed.',
      inputSchema: {
        base: z
          .union([z.string(), z.record(z.string(), z.unknown())])
          .describe('Base config: a full-setup SIML string (with a gear: section) or a RaidSimRequest JSON object/text.'),
        base_format: z.enum(['auto', 'siml', 'json']).optional().describe('Force the base format (auto detects SIML vs JSON).'),
        base_label: z.string().optional().describe('Label for the base row (default "base").'),
        variants: z
          .array(variantSchema)
          .min(1)
          .describe('Candidate gear/weapon variants to simulate (at least one).'),
        iterations: z.number().int().positive().optional().describe('Iterations for every run (override).'),
        seed: z.number().int().nonnegative().optional().describe('Fixed RNG seed for every run (common random numbers).'),
        timeout_ms: z.number().int().positive().optional().describe('Per-run engine timeout in milliseconds.'),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const result = await compareGear(toCompareGearInput(args));
        return jsonResult({ ok: true, ...result } as unknown as Record<string, unknown>);
      } catch (error) {
        return toolError('wowsim_compare_gear', error);
      }
    },
  );
}
