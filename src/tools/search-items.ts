import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import { searchCatalog } from '../catalog.js';
import { jsonResult, toolError } from './response.js';

export function registerSearchItemsTool(server: McpServer): void {
  server.registerTool(
    'wowsim_search_items',
    {
      title: 'Search WoW Forever items & enchants',
      description:
        'Search the compact wowsims/forever item catalog (data/items-index.json) for equippable items and enchants. ' +
        'Filter by gear slot (head, neck, shoulder, back, chest, wrist, hands, waist, legs, feet, finger1/finger2, trinket1/trinket2, main_hand, off_hand, ranged) ' +
        'and/or query (English name, Chinese nameZh like 横扫重锤 / 命令圣印 or 武器 - 十字军, SIML name like `seeping_willow`, item id, or the Chinese alias table 光铸 / 魂铸 / 风剑 …). ' +
        'Returns id, name, nameZh (Simplified Chinese), simlName, slot, slots, ilvl, quality, statsSummary, source and numeric stats (stat enum index -> value); enchants include nameZh too.',
      inputSchema: {
        query: z.string().optional().describe('Search text: Chinese nameZh, English item name, SIML name, item id or Chinese alias.'),
        slot: z
          .string()
          .optional()
          .describe('Gear slot filter: head, neck, shoulder, back, chest, wrist, hands, waist, legs, feet, finger1, finger2, trinket1, trinket2, main_hand, off_hand, ranged (or finger/trinket/weapon).'),
        limit: z.number().int().positive().optional().describe('Max results per kind (default 20, max 100).'),
        kind: z.enum(['items', 'enchants', 'all']).optional().describe('Search items, enchants or both (default all).'),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const result = searchCatalog({
          query: args.query,
          slot: args.slot,
          limit: args.limit,
          kind: args.kind,
        });
        return jsonResult({ ok: true, ...result } as unknown as Record<string, unknown>);
      } catch (error) {
        return toolError('wowsim_search_items', error);
      }
    },
  );
}
