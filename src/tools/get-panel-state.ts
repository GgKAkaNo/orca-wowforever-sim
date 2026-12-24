import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import { GEAR_SLOTS, GEAR_SLOT_LABELS } from '../gear-slots.js';
import { activeProfile, getPanelSnapshot, type WorkspaceState } from '../panel-state.js';
import { jsonResult, toolError } from './response.js';

export interface EquippedRow {
  slot: string;
  slotLabel: string;
  item: string;
  itemId?: number;
  enchant?: string;
  label?: string;
  empty: boolean;
}

export function equippedRows(state: WorkspaceState): EquippedRow[] {
  const profile = activeProfile(state);
  return GEAR_SLOTS.map((slot) => {
    const entry = profile.gear[slot];
    const row: EquippedRow = {
      slot,
      slotLabel: GEAR_SLOT_LABELS[slot],
      item: entry?.item ?? '',
      empty: !entry || !entry.item,
    };
    if (entry?.itemId !== undefined) row.itemId = entry.itemId;
    if (entry?.enchant) row.enchant = entry.enchant;
    if (entry?.label) row.label = entry.label;
    return row;
  });
}

export function registerGetPanelStateTool(server: McpServer): void {
  server.registerTool(
    'wowsim_get_panel_state',
    {
      title: 'Read the shared WoW Forever sidebar state',
      description:
        'Read the shared workspace state used by the Orca sidebar panel (无限服模拟): active profile, all 17 equipped slots ' +
        '(gear + enchant), the comparison candidate pool (with latest dps / deltaDps / deltaPct), the simulation environment ' +
        '(iterations, seed, fightDuration, buffMode), lastSim (mean/stdev/duration/spells/stats) and gear-derived stats. ' +
        'Call this before recommending gear so suggestions match what the user currently has in the sidebar.',
      inputSchema: {
        include_siml: z
          .boolean()
          .optional()
          .describe('Also return each profile\'s full setupSiml text (default false; it is long).'),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const snapshot = getPanelSnapshot();
        const payload: Record<string, unknown> = {
          ok: true,
          stateFile: snapshot.stateFile,
          updatedAt: snapshot.state.updatedAt,
          updatedBy: snapshot.state.updatedBy,
          activeProfileId: snapshot.state.activeProfileId,
          activeProfile: args.include_siml === true
            ? snapshot.activeProfile
            : { ...snapshot.activeProfile, setupSiml: undefined },
          equipped: equippedRows(snapshot.state),
          stats: snapshot.stats,
          profiles: snapshot.state.profiles.map((profile) => ({
            id: profile.id,
            name: profile.name,
            spec: profile.spec,
            race: profile.race,
            talents: profile.talents,
            candidates: profile.candidates.length,
            hasLastSim: profile.lastSim !== undefined,
          })),
        };
        return jsonResult(payload);
      } catch (error) {
        return toolError('wowsim_get_panel_state', error);
      }
    },
  );
}
