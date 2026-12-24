import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import { GEAR_SLOTS } from '../gear-slots.js';
import {
  addCandidates,
  clearCandidates,
  createProfile,
  deleteProfile,
  equipItems,
  getPanelSnapshot,
  importShareLink,
  importSiml,
  removeCandidate,
  renameProfile,
  replaceCandidates,
  runActiveSim,
  runCandidateCompare,
  switchProfile,
  updateEnvironment,
  type WorkspaceState,
} from '../panel-state.js';
import { InputValidationError } from '../validation.js';
import { equippedRows } from './get-panel-state.js';
import { jsonResult, toolError } from './response.js';

const gearSlotSchema = z.enum(GEAR_SLOTS);

const equipSchema = z.object({
  slot: gearSlotSchema.describe('Gear slot, e.g. main_hand.'),
  item: z.union([z.string(), z.number()]).describe('Item name, SIML name (seeping_willow), item id or Chinese alias (横扫重锤).'),
  item_id: z.number().optional().describe('Item id (when known).'),
  enchant: z.union([z.string(), z.number(), z.null()]).optional().describe('Enchant SIML name (weapon_crusader), effect id, or null to clear.'),
});

const candidateSchema = z.object({
  label: z.string().optional().describe('Display label in the comparison pool.'),
  slot: gearSlotSchema.describe('Slot the candidate replaces, e.g. main_hand.'),
  item: z.union([z.string(), z.number()]).describe('Item name, SIML name, item id or Chinese alias.'),
  item_id: z.number().optional().describe('Item id (when known).'),
  enchant: z.union([z.string(), z.number(), z.null()]).optional().describe('Enchant SIML name or effect id (null = none).'),
  source: z.string().optional().describe('Where the suggestion came from (default "AI 候选").'),
  notes: z.string().optional().describe('Short note shown under the candidate.'),
});

const environmentSchema = z.object({
  iterations: z.number().int().positive().optional(),
  seed: z.number().int().nonnegative().optional(),
  fight_duration: z.number().int().positive().optional(),
  buff_mode: z.enum(['solo', 'raid']).optional(),
});

const ACTIONS = [
  'equip',
  'import_siml',
  'import_share_link',
  'switch_profile',
  'save_profile',
  'delete_profile',
  'add_candidates',
  'replace_candidates',
  'clear_candidates',
  'remove_candidate',
  'set_environment',
] as const;

type SetPanelArgs = {
  action: (typeof ACTIONS)[number];
  slot?: z.infer<typeof gearSlotSchema>;
  item?: string | number;
  item_id?: number;
  enchant?: string | number | null;
  slots?: Array<z.infer<typeof equipSchema>>;
  siml?: string;
  link?: string;
  name?: string;
  profile_id?: string;
  copy_from_active?: boolean;
  candidates?: Array<z.infer<typeof candidateSchema>>;
  candidate_id?: string;
  environment?: z.infer<typeof environmentSchema>;
  run_sim?: boolean;
  run_compare?: boolean;
  iterations?: number;
  seed?: number;
  timeout_ms?: number;
};

function requireString(value: string | undefined, name: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new InputValidationError(`缺少 \`${name}\` 参数。`);
  }
  return value;
}

async function applyAction(args: SetPanelArgs): Promise<WorkspaceState> {
  switch (args.action) {
    case 'equip': {
      const inputs = [];
      if (Array.isArray(args.slots)) {
        for (const entry of args.slots) {
          inputs.push({
            slot: entry.slot,
            item: entry.item,
            itemId: entry.item_id,
            enchant: entry.enchant,
          });
        }
      }
      if (args.slot !== undefined) {
        if (args.item === undefined) throw new InputValidationError('equip 需要 `item`（物品名 / SIML 名 / id / 中文别名）。');
        inputs.push({ slot: args.slot, item: args.item, itemId: args.item_id, enchant: args.enchant });
      }
      if (inputs.length === 0) throw new InputValidationError('equip 需要 `slot` + `item`，或 `slots: [{slot, item}]` 数组。');
      return equipItems(inputs, 'chat');
    }
    case 'import_siml':
      return importSiml(requireString(args.siml, 'siml'), { name: args.name, updatedBy: 'chat' });
    case 'import_share_link':
      return await importShareLink(requireString(args.link, 'link'), { name: args.name, updatedBy: 'chat' });
    case 'switch_profile':
      return switchProfile(requireString(args.profile_id, 'profile_id'), 'chat');
    case 'save_profile': {
      if (args.profile_id) return renameProfile(args.profile_id, requireString(args.name, 'name'), 'chat');
      return createProfile({ name: args.name, copyFromActive: args.copy_from_active }, 'chat');
    }
    case 'delete_profile':
      return deleteProfile(requireString(args.profile_id, 'profile_id'), 'chat');
    case 'add_candidates': {
      if (!Array.isArray(args.candidates) || args.candidates.length === 0) {
        throw new InputValidationError('add_candidates 需要非空 `candidates` 数组。');
      }
      return addCandidates(
        args.candidates.map((candidate) => ({
          label: candidate.label,
          slot: candidate.slot,
          item: candidate.item,
          itemId: candidate.item_id,
          enchant: candidate.enchant,
          source: candidate.source,
          notes: candidate.notes,
        })),
        'chat',
      );
    }
    case 'replace_candidates':
      if (!Array.isArray(args.candidates)) throw new InputValidationError('replace_candidates 需要 `candidates` 数组（可为空数组）。');
      return replaceCandidates(
        args.candidates.map((candidate) => ({
          label: candidate.label,
          slot: candidate.slot,
          item: candidate.item,
          itemId: candidate.item_id,
          enchant: candidate.enchant,
          source: candidate.source,
          notes: candidate.notes,
        })),
        'chat',
      );
    case 'clear_candidates':
      return clearCandidates('chat');
    case 'remove_candidate':
      return removeCandidate(requireString(args.candidate_id, 'candidate_id'), 'chat');
    case 'set_environment': {
      if (!args.environment) throw new InputValidationError('set_environment 需要 `environment` 对象。');
      return updateEnvironment(
        {
          iterations: args.environment.iterations,
          seed: args.environment.seed,
          fightDuration: args.environment.fight_duration,
          buffMode: args.environment.buff_mode,
        },
        'chat',
      );
    }
    default:
      throw new InputValidationError(`未知 action：${String((args as { action?: unknown }).action)}`);
  }
}

export function registerSetPanelStateTool(server: McpServer): void {
  server.registerTool(
    'wowsim_set_panel_state',
    {
      title: 'Update the shared WoW Forever sidebar state from chat',
      description:
        'Modify the shared sidebar state (same file the Orca panel reads and watches; updatedBy="chat"). ' +
        'action one of: equip (slot+item[,enchant] or slots:[...]); import_siml (full setup SIML); import_share_link (wowsims.com/forever link, converted via SIML); ' +
        'switch_profile (profile_id); save_profile (with profile_id = rename, without = create new profile from active, name required); delete_profile; ' +
        'add_candidates / replace_candidates / clear_candidates / remove_candidate (comparison pool); set_environment (iterations, seed, fight_duration, buff_mode). ' +
        'Optionally run_sim=true (simulate active profile) and/or run_compare=true (simulate base + all candidates) to populate DPS numbers right away in the UI; ' +
        '`iterations` / `seed` given with run flags are persisted to the environment first. Returns the updated snapshot (state, equipped 17 slots, stats).',
      inputSchema: {
        action: z.enum(ACTIONS).describe('What to change in the shared panel state.'),
        slot: gearSlotSchema.optional().describe('equip: gear slot (e.g. main_hand).'),
        item: z.union([z.string(), z.number()]).optional().describe('equip: item name, SIML name, item id or Chinese alias.'),
        item_id: z.number().optional().describe('equip: item id.'),
        enchant: z.union([z.string(), z.number(), z.null()]).optional().describe('equip: enchant SIML name / effect id, or null to clear.'),
        slots: z.array(equipSchema).optional().describe('equip: multiple slot changes at once.'),
        siml: z.string().optional().describe('import_siml: full-setup SIML text.'),
        link: z.string().optional().describe('import_share_link: full wowsims.com/forever share URL (with #...).'),
        name: z.string().optional().describe('Profile name (save_profile / import / create).'),
        profile_id: z.string().optional().describe('Target profile id (switch_profile / save_profile rename / delete_profile).'),
        copy_from_active: z.boolean().optional().describe('save_profile: copy the active profile (default true).'),
        candidates: z.array(candidateSchema).optional().describe('add_candidates / replace_candidates payload.'),
        candidate_id: z.string().optional().describe('remove_candidate: candidate id.'),
        environment: environmentSchema.optional().describe('set_environment payload.'),
        run_sim: z.boolean().optional().describe('After the action, run wowsimcli on the active profile and store lastSim.'),
        run_compare: z.boolean().optional().describe('After the action, run wowsimcli across base + all candidates and store dps/deltaDps/deltaPct.'),
        iterations: z.number().int().positive().optional().describe('With run_sim/run_compare: persist this iteration count and use it.'),
        seed: z.number().int().nonnegative().optional().describe('With run_sim/run_compare: persist this RNG seed and use it.'),
        timeout_ms: z.number().int().positive().optional().describe('Engine timeout in ms for run_sim / run_compare.'),
      },
      annotations: { readOnlyHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const typed = args as unknown as SetPanelArgs;
        let state = await applyAction(typed);
        if (typed.iterations !== undefined || typed.seed !== undefined) {
          state = updateEnvironment({ iterations: typed.iterations, seed: typed.seed }, 'chat');
        }
        if (typed.run_sim === true) {
          state = await runActiveSim({ updatedBy: 'chat', timeoutMs: typed.timeout_ms });
        }
        if (typed.run_compare === true) {
          state = await runCandidateCompare({ updatedBy: 'chat', timeoutMs: typed.timeout_ms });
        }
        const snapshot = getPanelSnapshot();
        const payload: Record<string, unknown> = {
          ok: true,
          state,
          snapshot: {
            activeProfileId: snapshot.state.activeProfileId,
            activeProfile: { ...snapshot.activeProfile, setupSiml: undefined },
            equipped: equippedRows(snapshot.state),
            stats: snapshot.stats,
            stateFile: snapshot.stateFile,
          },
        };
        return jsonResult(payload);
      } catch (error) {
        return toolError('wowsim_set_panel_state', error);
      }
    },
  );
}
