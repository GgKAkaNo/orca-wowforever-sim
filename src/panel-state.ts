/**
 * Shared workspace state for the wowforever-sim Orca sidebar panel and the
 * MCP tools ("双向同步").
 *
 * The state lives in `WOWSIM_STATE_FILE` or `~/.wowforever-sim/workspace-state.json`
 * and is written atomically (temp file + rename). The MCP server mutates it
 * from chat (`updatedBy: 'chat'`), the panel worker from the UI
 * (`updatedBy: 'panel'`), and the panel worker watches the file to push
 * `state.updated` events back to the sidebar.
 *
 * Dependency-free (Node builtins only) so the Orca worker can import it.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  findEnchantBySimlName,
  findItemById,
  findItemBySimlName,
  itemSlots,
  resolveCatalogEnchant,
  resolveCatalogItem,
} from './catalog.js';
import { applySimlGearSlot } from './compare.js';
import {
  GEAR_SLOTS,
  emptyGearEntries,
  isGearSlot,
  type GearEntry,
  type GearMap,
  type GearSlot,
} from './gear-slots.js';
import { DEFAULT_FIXTURE_PATH } from './paths.js';
import { roundTo, type SpellBreakdown } from './result-summary.js';
import { decodeShareLink } from './share-link.js';
import { compareGear, runSimlScript } from './sim-service.js';
import {
  applyEnvironmentToSiml,
  applySimOverrides,
  formatGearValue,
  parseGearRows,
  parseSimlFields,
  type BuffMode,
} from './siml-edit.js';
import { computeGearStats, type GearStatsSummary } from './stats-summary.js';
import { localizeRace, localizeSpec, spellDisplayName } from './zh-cn-locale.js';
import {
  InputValidationError,
  assertSimlText,
  isRecord,
  validateNonNegativeInteger,
  validatePositiveInteger,
  validateShareLink,
} from './validation.js';

export const STATE_VERSION = 1 as const;

export type UpdatedBy = 'chat' | 'panel' | 'init';

export interface SimEnvironment {
  iterations: number;
  seed: number;
  fightDuration: number;
  buffMode: BuffMode;
}

export interface Candidate {
  id: string;
  label: string;
  slot: GearSlot;
  item: string;
  itemId?: number;
  enchant?: string;
  /** Simplified Chinese display name of the candidate item / enchant. */
  nameZh?: string;
  enchantZh?: string;
  /** Item quality from the catalog (1 common .. 5 legendary), for theme colors. */
  quality?: number;
  source?: string;
  notes?: string;
  dps?: number;
  stdev?: number;
  deltaDps?: number;
  deltaPct?: number;
  error?: string;
}

export interface LastSimSpell {
  name?: string;
  /** Simplified Chinese display name (spell / action / item). */
  nameZh?: string;
  spellId?: number;
  itemId?: number;
  otherId?: string;
  tag?: number;
  rank?: number;
  dps: number;
  sharePct: number;
  critPct?: number;
  castsPerIteration?: number;
}

export interface LastSim {
  mean: number;
  stdev: number;
  duration: number;
  updatedAt: string;
  spells: LastSimSpell[];
  stats?: GearStatsSummary;
}

export interface SimProfile {
  id: string;
  name: string;
  spec: string;
  race: string;
  /** Localized display names for `spec` / `race` (hydrated from zh-cn-locale). */
  specNameZh?: string;
  raceNameZh?: string;
  talents: string;
  setupSiml: string;
  gear: GearMap;
  environment: SimEnvironment;
  candidates: Candidate[];
  lastSim?: LastSim;
}

export interface WorkspaceState {
  version: typeof STATE_VERSION;
  updatedAt: string;
  updatedBy: UpdatedBy;
  activeProfileId: string;
  profiles: SimProfile[];
}

export interface PanelSnapshot {
  state: WorkspaceState;
  activeProfile: SimProfile;
  stats: GearStatsSummary;
  stateFile: string;
}

export const DEFAULT_ENVIRONMENT: SimEnvironment = {
  iterations: 25000,
  seed: 1,
  fightDuration: 180,
  buffMode: 'raid',
};

export const DEFAULT_PROFILE_ID = 'retribution-prebis';
export const DEFAULT_PROFILE_NAME = '人类 惩戒骑·预团本';

/** Result of the seeded 25,000-iteration / seed 1 run of the default profile. */
const SEEDED_BASELINE = {
  mean: 928.99,
  stdev: 54.55,
  duration: 179.97,
};

const SEEDED_SPELLS: Array<Omit<LastSimSpell, 'sharePct'>> = [
  { otherId: 'OtherActionAttack', tag: 14, dps: 190.25, castsPerIteration: 50.81 },
  { spellId: 20424, name: 'Seal of Command', dps: 121.62, castsPerIteration: 0 },
  { spellId: 20968, rank: 5, name: 'Judgement of Command', dps: 116.67, castsPerIteration: 21.4 },
  { spellId: 10610, rank: 3, name: 'Windfury Totem', dps: 99.87, castsPerIteration: 0 },
  { spellId: 10333, rank: 8, name: 'Holy Strike', dps: 98.06, castsPerIteration: 17.45 },
  { spellId: 1280349, rank: 5, name: 'Consecration', dps: 91.84, castsPerIteration: 0 },
  { spellId: 20424, tag: 1311703, name: 'Seal of Command', dps: 82.83, castsPerIteration: 0 },
  { spellId: 24239, rank: 3, name: 'Hammer of Wrath', dps: 45.05, castsPerIteration: 6.04 },
  { spellId: 25713, dps: 29.42, castsPerIteration: 0 },
  { spellId: 25713, tag: 1311704, dps: 20.42, castsPerIteration: 0 },
  { spellId: 27655, name: 'Flame Lash', dps: 14.52, castsPerIteration: 0 },
  { itemId: 284868, dps: 6.22, castsPerIteration: 2 },
];

/** The four tested two-handers seeded into the default candidate pool. */
const SEEDED_CANDIDATES: Array<Omit<Candidate, 'id'>> = [
  {
    label: '斩魔者',
    slot: 'main_hand',
    item: 'demonshear',
    itemId: 13348,
    enchant: 'weapon_crusader',
    nameZh: '斩魔者',
    enchantZh: '武器 - 十字军',
    source: '预跑结果 · 25,000 次',
    notes: '双手剑·3.8s·53.9DPS·特效 Shadow Bolt',
    dps: 912.65,
    stdev: 51.37,
    deltaDps: -16.34,
    deltaPct: -1.76,
  },
  {
    label: '横扫重锤',
    slot: 'main_hand',
    item: 'seeping_willow',
    itemId: 12969,
    enchant: 'weapon_crusader',
    nameZh: '横扫重锤',
    enchantZh: '武器 - 十字军',
    source: '预跑结果 · 25,000 次',
    notes: '双手锤·3.6s·53.9DPS·特效 Seeping Willow',
    dps: 898,
    stdev: 48.49,
    deltaDps: -30.99,
    deltaPct: -3.34,
  },
  {
    label: '血色碎骨者',
    slot: 'main_hand',
    item: 'scarlet_bonebreaker',
    itemId: 276403,
    enchant: 'weapon_crusader',
    nameZh: '血色碎骨者',
    enchantZh: '武器 - 十字军',
    source: '预跑结果 · 25,000 次',
    notes: '双手锤·3.6s·51.4DPS·耐力+23 精神+15 攻强+22',
    dps: 877.1,
    stdev: 47.81,
    deltaDps: -51.89,
    deltaPct: -5.59,
  },
  {
    label: '雷霆之蹄战锤',
    slot: 'main_hand',
    item: 'hammer_of_thundering_hooves',
    itemId: 280018,
    enchant: 'weapon_crusader',
    nameZh: '雷霆之蹄战锤',
    enchantZh: '武器 - 十字军',
    source: '预跑结果 · 25,000 次',
    notes: '双手锤·3.3s·53.9DPS·力量+24 耐力+17 暴击+14',
    dps: 873.76,
    stdev: 46.1,
    deltaDps: -55.23,
    deltaPct: -5.95,
  },
];

let idCounter = 0;

function nextId(prefix: string): string {
  idCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${idCounter.toString(36)}`;
}

/** Resolve the state file: WOWSIM_STATE_FILE or ~/.wowforever-sim/workspace-state.json. */
export function stateFilePath(env: NodeJS.ProcessEnv = process.env): string {
  const override = env.WOWSIM_STATE_FILE?.trim();
  if (override) return path.resolve(override);
  return path.join(os.homedir(), '.wowforever-sim', 'workspace-state.json');
}

/** Parse the slot rows of a setup SIML into the enriched 17-slot gear map. */
export function gearMapFromSiml(setupSiml: string): GearMap {
  const rows = parseGearRows(setupSiml);
  const map = emptyGearEntries();
  for (const slot of GEAR_SLOTS) {
    const row = rows[slot];
    if (!row || !row.item) continue;
    const catalogItem = findItemBySimlName(row.item);
    const entry: GearEntry = { item: row.item };
    if (catalogItem) {
      entry.itemId = catalogItem.id;
      entry.label = catalogItem.name;
      entry.nameZh = catalogItem.nameZh;
      entry.quality = catalogItem.quality;
    }
    if (row.enchant) entry.enchant = row.enchant;
    if (row.enchant) entry.enchantZh = findEnchantBySimlName(row.enchant)?.nameZh;
    map[slot] = entry;
  }
  return map;
}

function hasBuffSections(siml: string): boolean {
  return /^(?:buffs|party_buffs|raid_buffs|debuffs):/m.test(siml);
}

/** Build the default profile from tests/fixtures/retribution-paladin.siml. */
export function createDefaultProfile(): SimProfile {
  const setupSiml = fs.readFileSync(DEFAULT_FIXTURE_PATH, 'utf8');
  const fields = parseSimlFields(setupSiml);
  const gear = gearMapFromSiml(setupSiml);
  const baselineSpells: LastSimSpell[] = SEEDED_SPELLS.map((spell) => ({
    ...spell,
    sharePct: roundTo((spell.dps / SEEDED_BASELINE.mean) * 100),
  }));
  const profile: SimProfile = {
    id: DEFAULT_PROFILE_ID,
    name: DEFAULT_PROFILE_NAME,
    spec: fields.spec ?? 'retribution_paladin',
    race: fields.race ?? 'human',
    talents: fields.talents ?? '',
    setupSiml,
    gear,
    environment: {
      iterations: fields.iterations ?? DEFAULT_ENVIRONMENT.iterations,
      seed: fields.seed ?? DEFAULT_ENVIRONMENT.seed,
      fightDuration: fields.fightDuration ?? DEFAULT_ENVIRONMENT.fightDuration,
      buffMode: hasBuffSections(setupSiml) ? 'raid' : 'solo',
    },
    candidates: SEEDED_CANDIDATES.map((candidate) => ({ ...candidate, id: nextId('cand') })),
    lastSim: {
      mean: SEEDED_BASELINE.mean,
      stdev: SEEDED_BASELINE.stdev,
      duration: SEEDED_BASELINE.duration,
      updatedAt: new Date().toISOString(),
      spells: baselineSpells,
      stats: computeGearStats(gear),
    },
  };
  hydrateProfile(profile);
  return profile;
}

/** The initial state written when no state file exists yet. */
export function createInitialState(): WorkspaceState {
  const profile = createDefaultProfile();
  return {
    version: STATE_VERSION,
    updatedAt: new Date().toISOString(),
    updatedBy: 'init',
    activeProfileId: profile.id,
    profiles: [profile],
  };
}

function isWorkspaceState(value: unknown): value is WorkspaceState {
  return (
    isRecord(value) &&
    value.version === STATE_VERSION &&
    typeof value.activeProfileId === 'string' &&
    Array.isArray(value.profiles) &&
    value.profiles.length > 0
  );
}

/** Parse state JSON text (throws a descriptive error when the shape is wrong). */
export function parseStateJson(text: string): WorkspaceState {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new InputValidationError(`workspace-state.json is not valid JSON: ${(error as Error).message}`);
  }
  if (!isWorkspaceState(parsed)) {
    throw new InputValidationError(
      'workspace-state.json does not match the version 1 state shape (version, activeProfileId, profiles).',
    );
  }
  return parsed;
}

/** Atomic write: temp file in the same directory, then rename over the target. */
export function writeStateFile(filePath: string, state: WorkspaceState): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  fs.writeFileSync(tempPath, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
  fs.renameSync(tempPath, filePath);
}

// ---------------------------------------------------------------------------
// Simplified Chinese (zhCN) hydration
// ---------------------------------------------------------------------------

function hydrateGearEntry(entry: GearEntry | undefined): boolean {
  if (!entry || !entry.item) return false;
  let changed = false;
  const item =
    (entry.itemId !== undefined ? findItemById(entry.itemId) : null) ?? findItemBySimlName(entry.item);
  if (item) {
    if (entry.itemId === undefined) {
      entry.itemId = item.id;
      changed = true;
    }
    if (entry.label !== item.name) {
      entry.label = item.name;
      changed = true;
    }
    if (entry.nameZh !== item.nameZh) {
      entry.nameZh = item.nameZh;
      changed = true;
    }
    if (entry.quality !== item.quality) {
      entry.quality = item.quality;
      changed = true;
    }
  }
  if (entry.enchant) {
    const zh = findEnchantBySimlName(entry.enchant)?.nameZh;
    if (zh && entry.enchantZh !== zh) {
      entry.enchantZh = zh;
      changed = true;
    }
  } else if (entry.enchantZh !== undefined) {
    delete entry.enchantZh;
    changed = true;
  }
  return changed;
}

function hydrateCandidate(candidate: Candidate): boolean {
  let changed = false;
  const item =
    (candidate.itemId !== undefined ? findItemById(candidate.itemId) : null) ?? findItemBySimlName(candidate.item);
  if (item) {
    if (candidate.itemId === undefined) {
      candidate.itemId = item.id;
      changed = true;
    }
    if (candidate.nameZh !== item.nameZh) {
      candidate.nameZh = item.nameZh;
      changed = true;
    }
    if (candidate.quality !== item.quality) {
      candidate.quality = item.quality;
      changed = true;
    }
    // Old seeded candidates were labelled "<中文> <English>"; keep just the Chinese name.
    if (candidate.label === `${item.nameZh} ${item.name}`) {
      candidate.label = item.nameZh;
      changed = true;
    }
    // Seeping Willow (12969) used to be localized as 渗柳木; the catalog now uses
    // the official zhCN name 横扫重锤, so rename legacy seeded labels on load.
    if (
      (item.id === 12969 || candidate.itemId === 12969) &&
      (candidate.label === '渗柳木' || candidate.label === '渗柳木 Seeping Willow')
    ) {
      candidate.label = item.nameZh;
      changed = true;
    }
  }
  if (candidate.enchant) {
    const zh = findEnchantBySimlName(candidate.enchant)?.nameZh;
    if (zh && candidate.enchantZh !== zh) {
      candidate.enchantZh = zh;
      changed = true;
    }
  } else if (candidate.enchantZh !== undefined) {
    delete candidate.enchantZh;
    changed = true;
  }
  return changed;
}

function hydrateProfile(profile: SimProfile): boolean {
  let changed = false;
  const specZh = localizeSpec(profile.spec);
  if (specZh && profile.specNameZh !== specZh) {
    profile.specNameZh = specZh;
    changed = true;
  }
  const raceZh = localizeRace(profile.race);
  if (raceZh && profile.raceNameZh !== raceZh) {
    profile.raceNameZh = raceZh;
    changed = true;
  }
  // The pre-localization default profile name becomes its Chinese form.
  if (profile.name.replace(/\s+/g, '') === 'Human惩戒骑·预团本') {
    profile.name = DEFAULT_PROFILE_NAME;
    changed = true;
  }
  if (profile.gear) {
    for (const slot of GEAR_SLOTS) {
      if (hydrateGearEntry(profile.gear[slot])) changed = true;
    }
  }
  if (Array.isArray(profile.candidates)) {
    for (const candidate of profile.candidates) {
      if (hydrateCandidate(candidate)) changed = true;
    }
  }
  if (profile.lastSim && Array.isArray(profile.lastSim.spells)) {
    for (const spell of profile.lastSim.spells) {
      // Re-resolve against the current locale tables instead of trusting a
      // cached nameZh, so names saved by older builds refresh on load
      // (e.g. spellId 17196: 渗柳木 -> 横扫重锤); keep the cached value if no lookup matches.
      const zh = spellDisplayName({ ...spell, nameZh: undefined }) ?? spell.nameZh;
      if (zh && spell.nameZh !== zh) {
        spell.nameZh = zh;
        changed = true;
      }
    }
  }
  return changed;
}

/**
 * Fill the Chinese display names (nameZh / enchantZh / specNameZh / raceNameZh)
 * on a state that was saved before zhCN localization existed. Returns true when
 * something changed, so callers can persist the hydrated state.
 */
export function hydrateState(state: WorkspaceState): boolean {
  let changed = false;
  for (const profile of state.profiles) {
    if (hydrateProfile(profile)) changed = true;
  }
  return changed;
}

/**
 * Read the workspace state; when the file does not exist, create and persist
 * the seeded default state (updatedBy: 'init').
 */
export function loadState(env: NodeJS.ProcessEnv = process.env): WorkspaceState {
  const file = stateFilePath(env);
  if (!fs.existsSync(file)) {
    const initial = createInitialState();
    writeStateFile(file, initial);
    return initial;
  }
  const state = parseStateJson(fs.readFileSync(file, 'utf8'));
  // Backfill Chinese display names on state files written before zhCN localization.
  if (hydrateState(state)) writeStateFile(file, state);
  return state;
}

/** Stamp updatedAt/updatedBy and write the state atomically. */
export function saveState(
  state: WorkspaceState,
  updatedBy: UpdatedBy = 'panel',
  env: NodeJS.ProcessEnv = process.env,
): WorkspaceState {
  state.updatedAt = new Date().toISOString();
  state.updatedBy = updatedBy;
  writeStateFile(stateFilePath(env), state);
  return state;
}

/** Load, mutate, stamp and save in one step. */
export function mutateState(
  updatedBy: UpdatedBy,
  mutator: (state: WorkspaceState) => void,
  env: NodeJS.ProcessEnv = process.env,
): WorkspaceState {
  const state = loadState(env);
  mutator(state);
  return saveState(state, updatedBy, env);
}

export function activeProfile(state: WorkspaceState): SimProfile {
  const profile = state.profiles.find((item) => item.id === state.activeProfileId) ?? state.profiles[0];
  if (!profile) throw new Error('workspace state holds no profiles');
  return profile;
}

export function findProfile(state: WorkspaceState, profileId?: string): SimProfile {
  const id = profileId ?? state.activeProfileId;
  const profile = state.profiles.find((item) => item.id === id);
  if (!profile) throw new InputValidationError(`找不到配置 ${id}。`);
  return profile;
}

/** The setup SIML with the profile's environment (iterations, seed, fight, buffs) applied. */
export function profileSiml(profile: SimProfile): string {
  return applyEnvironmentToSiml(profile.setupSiml, {
    iterations: profile.environment.iterations,
    seed: profile.environment.seed,
    fightDuration: profile.environment.fightDuration,
    buffMode: profile.environment.buffMode,
  });
}

export function getPanelSnapshot(env: NodeJS.ProcessEnv = process.env): PanelSnapshot {
  const state = loadState(env);
  const profile = activeProfile(state);
  return {
    state,
    activeProfile: profile,
    stats: computeGearStats(profile.gear, { spec: profile.spec, talents: profile.talents }),
    stateFile: stateFilePath(env),
  };
}

// ---------------------------------------------------------------------------
// Gear editing
// ---------------------------------------------------------------------------

export interface EquipGearInput {
  slot: GearSlot | string;
  item: string | number;
  itemId?: number;
  enchant?: string | number | null;
  label?: string;
}

function buildEquippedEntry(input: EquipGearInput): GearEntry {
  if (!isGearSlot(input.slot)) {
    throw new InputValidationError(`未知装备部位：${String(input.slot)}。可用部位：${GEAR_SLOTS.join(', ')}`);
  }
  const catalogItem = resolveCatalogItem({ item: input.item, itemId: input.itemId });
  if (!catalogItem) {
    throw new InputValidationError(`物品目录中找不到 "${String(input.item ?? input.itemId)}"。先用 wowsim_search_items 搜索。`);
  }
  if (!catalogItem.simlName) {
    throw new InputValidationError(`物品 ${catalogItem.name} 没有 SIML 名称，无法写入 setupSiml。`);
  }
  const fits = itemSlots(catalogItem);
  if (!fits.includes(input.slot)) {
    throw new InputValidationError(
      `${catalogItem.name} 不能装备到 ${input.slot}（可装备部位：${fits.join(', ') || '无'}）。`,
    );
  }
  const entry: GearEntry = {
    item: catalogItem.simlName,
    itemId: catalogItem.id,
    label: catalogItem.name,
    quality: catalogItem.quality,
  };
  if (input.enchant !== undefined && input.enchant !== null) {
    const raw = typeof input.enchant === 'number' ? input.enchant : String(input.enchant).trim();
    if (raw !== '' && raw !== 'none') {
      const enchant = resolveCatalogEnchant(raw);
      const enchantName = enchant?.simlName ?? String(raw);
      if (!/^[a-z0-9_]+$/i.test(enchantName)) {
        throw new InputValidationError(`附魔名称无效：${String(input.enchant)}`);
      }
      entry.enchant = enchantName;
      if (enchant?.nameZh) entry.enchantZh = enchant.nameZh;
    }
  }
  if (catalogItem.nameZh) entry.nameZh = catalogItem.nameZh;
  return entry;
}

function equipEntryOnProfile(profile: SimProfile, input: EquipGearInput): void {
  const entry = buildEquippedEntry(input);
  const slot = input.slot as GearSlot;
  profile.gear[slot] = entry;
  profile.setupSiml = applySimlGearSlot(profile.setupSiml, slot, formatGearValue(entry));
}

/** Equip one or more items (slot + item name / id + optional enchant) on the active profile. */
export function equipItems(
  inputs: EquipGearInput[],
  updatedBy: UpdatedBy = 'panel',
  env: NodeJS.ProcessEnv = process.env,
): WorkspaceState {
  if (!Array.isArray(inputs) || inputs.length === 0) {
    throw new InputValidationError('equip 需要至少一个 { slot, item } 输入。');
  }
  return mutateState(
    updatedBy,
    (state) => {
      const profile = activeProfile(state);
      for (const input of inputs) equipEntryOnProfile(profile, input);
    },
    env,
  );
}

// ---------------------------------------------------------------------------
// Environment
// ---------------------------------------------------------------------------

export interface EnvironmentInput {
  iterations?: number;
  seed?: number;
  fightDuration?: number;
  buffMode?: BuffMode;
}

export function updateEnvironment(
  patch: EnvironmentInput,
  updatedBy: UpdatedBy = 'panel',
  env: NodeJS.ProcessEnv = process.env,
): WorkspaceState {
  const next: Partial<SimEnvironment> = {};
  if (patch.iterations !== undefined) next.iterations = validatePositiveInteger(patch.iterations, 'iterations');
  if (patch.seed !== undefined) next.seed = validateNonNegativeInteger(patch.seed, 'seed');
  if (patch.fightDuration !== undefined) next.fightDuration = validatePositiveInteger(patch.fightDuration, 'fightDuration');
  if (patch.buffMode !== undefined) {
    if (patch.buffMode !== 'solo' && patch.buffMode !== 'raid') {
      throw new InputValidationError('buffMode 只能是 "solo" 或 "raid"。');
    }
    next.buffMode = patch.buffMode;
  }
  if (Object.keys(next).length === 0) {
    throw new InputValidationError('没有可更新的环境参数（iterations / seed / fightDuration / buffMode）。');
  }
  return mutateState(
    updatedBy,
    (state) => {
      Object.assign(activeProfile(state).environment, next);
    },
    env,
  );
}

// ---------------------------------------------------------------------------
// Candidates
// ---------------------------------------------------------------------------

export interface CandidateInput {
  label?: string;
  slot: GearSlot | string;
  item: string | number;
  itemId?: number;
  enchant?: string | number | null;
  source?: string;
  notes?: string;
}

function uniqueLabel(existing: Candidate[], label: string, slot: GearSlot): string {
  if (!existing.some((candidate) => candidate.label === label)) return label;
  const withSlot = `${label} · ${slot}`;
  if (!existing.some((candidate) => candidate.label === withSlot)) return withSlot;
  return `${withSlot} #${existing.length + 1}`;
}

function buildCandidate(input: CandidateInput, existing: Candidate[]): Candidate {
  if (!isGearSlot(input.slot)) {
    throw new InputValidationError(`候选装备部位无效：${String(input.slot)}。`);
  }
  const catalogItem = resolveCatalogItem({ item: input.item, itemId: input.itemId });
  if (!catalogItem || !catalogItem.simlName) {
    throw new InputValidationError(`候选物品在目录中找不到："${String(input.item ?? input.itemId)}"。`);
  }
  const fits = itemSlots(catalogItem);
  if (!fits.includes(input.slot)) {
    throw new InputValidationError(`${catalogItem.name} 不能装备到 ${input.slot}（可装备部位：${fits.join(', ')}）。`);
  }
  const candidate: Candidate = {
    id: nextId('cand'),
    label: uniqueLabel(existing, input.label?.trim() || catalogItem.name, input.slot),
    slot: input.slot,
    item: catalogItem.simlName,
    itemId: catalogItem.id,
    nameZh: catalogItem.nameZh,
    quality: catalogItem.quality,
    source: input.source?.trim() || 'AI 候选',
    notes: input.notes?.trim() || catalogItem.statsSummary || undefined,
  };
  if (input.enchant !== undefined && input.enchant !== null) {
    const raw = typeof input.enchant === 'number' ? input.enchant : String(input.enchant).trim();
    if (raw !== '' && raw !== 'none') {
      const enchant = resolveCatalogEnchant(raw);
      const enchantName = enchant?.simlName ?? String(raw);
      if (!/^[a-z0-9_]+$/i.test(enchantName)) {
        throw new InputValidationError(`候选附魔无效：${String(input.enchant)}`);
      }
      candidate.enchant = enchantName;
      if (enchant?.nameZh) candidate.enchantZh = enchant.nameZh;
    }
  }
  return candidate;
}

function sameCandidateSlot(candidate: Candidate, input: Candidate): boolean {
  return candidate.slot === input.slot && candidate.item === input.item && (candidate.enchant ?? '') === (input.enchant ?? '');
}

/** Append candidates to the active profile's comparison pool (merging identical slot/item/enchant entries). */
export function addCandidates(
  inputs: CandidateInput[],
  updatedBy: UpdatedBy = 'panel',
  env: NodeJS.ProcessEnv = process.env,
): WorkspaceState {
  if (!Array.isArray(inputs) || inputs.length === 0) {
    throw new InputValidationError('candidates 需要至少一个候选装备。');
  }
  return mutateState(
    updatedBy,
    (state) => {
      const profile = activeProfile(state);
      for (const input of inputs) {
        const candidate = buildCandidate(input, profile.candidates);
        const existing = profile.candidates.find((item) => sameCandidateSlot(item, candidate));
        if (existing) {
          if (input.label?.trim()) existing.label = uniqueLabel(profile.candidates.filter((c) => c.id !== existing.id), input.label.trim(), existing.slot);
          if (input.source?.trim()) existing.source = input.source.trim();
          if (input.notes?.trim()) existing.notes = input.notes.trim();
          continue;
        }
        profile.candidates.push(candidate);
      }
    },
    env,
  );
}

/** Replace the whole candidate pool of the active profile. */
export function replaceCandidates(
  inputs: CandidateInput[],
  updatedBy: UpdatedBy = 'panel',
  env: NodeJS.ProcessEnv = process.env,
): WorkspaceState {
  if (!Array.isArray(inputs)) throw new InputValidationError('candidates 必须是数组。');
  return mutateState(
    updatedBy,
    (state) => {
      const profile = activeProfile(state);
      const next: Candidate[] = [];
      for (const input of inputs) next.push(buildCandidate(input, next));
      profile.candidates = next;
    },
    env,
  );
}

export function clearCandidates(updatedBy: UpdatedBy = 'panel', env: NodeJS.ProcessEnv = process.env): WorkspaceState {
  return mutateState(
    updatedBy,
    (state) => {
      activeProfile(state).candidates = [];
    },
    env,
  );
}

export function removeCandidate(id: string, updatedBy: UpdatedBy = 'panel', env: NodeJS.ProcessEnv = process.env): WorkspaceState {
  return mutateState(
    updatedBy,
    (state) => {
      const profile = activeProfile(state);
      const before = profile.candidates.length;
      profile.candidates = profile.candidates.filter((candidate) => candidate.id !== id);
      if (profile.candidates.length === before) throw new InputValidationError(`找不到候选 ${id}。`);
    },
    env,
  );
}

/** Apply ("试穿") a candidate's gear onto the active profile. */
export function applyCandidate(id: string, updatedBy: UpdatedBy = 'panel', env: NodeJS.ProcessEnv = process.env): WorkspaceState {
  return mutateState(
    updatedBy,
    (state) => {
      const profile = activeProfile(state);
      const candidate = profile.candidates.find((item) => item.id === id);
      if (!candidate) throw new InputValidationError(`找不到候选 ${id}。`);
      equipEntryOnProfile(profile, {
        slot: candidate.slot,
        item: candidate.itemId ?? candidate.item,
        enchant: candidate.enchant ?? null,
      });
    },
    env,
  );
}

// ---------------------------------------------------------------------------
// Profiles
// ---------------------------------------------------------------------------

export function switchProfile(profileId: string, updatedBy: UpdatedBy = 'panel', env: NodeJS.ProcessEnv = process.env): WorkspaceState {
  return mutateState(
    updatedBy,
    (state) => {
      if (!state.profiles.some((profile) => profile.id === profileId)) {
        throw new InputValidationError(`找不到配置 ${profileId}。`);
      }
      state.activeProfileId = profileId;
    },
    env,
  );
}

function cloneProfile(source: SimProfile, name: string): SimProfile {
  const copy = JSON.parse(JSON.stringify(source)) as SimProfile;
  copy.id = nextId('profile');
  copy.name = name;
  delete copy.lastSim;
  return copy;
}

export function createProfile(
  options: { name?: string; copyFromActive?: boolean } = {},
  updatedBy: UpdatedBy = 'panel',
  env: NodeJS.ProcessEnv = process.env,
): WorkspaceState {
  return mutateState(
    updatedBy,
    (state) => {
      const name = options.name?.trim() || `新配置 ${state.profiles.length + 1}`;
      let profile: SimProfile;
      if (state.profiles.length > 0 && options.copyFromActive !== false) {
        profile = cloneProfile(activeProfile(state), name);
      } else {
        profile = createDefaultProfile();
        profile.id = nextId('profile');
        profile.name = name;
      }
      state.profiles.push(profile);
      state.activeProfileId = profile.id;
    },
    env,
  );
}

export function renameProfile(
  profileId: string | undefined,
  name: string,
  updatedBy: UpdatedBy = 'panel',
  env: NodeJS.ProcessEnv = process.env,
): WorkspaceState {
  const nextName = name.trim();
  if (!nextName) throw new InputValidationError('配置名称不能为空。');
  return mutateState(
    updatedBy,
    (state) => {
      findProfile(state, profileId).name = nextName;
    },
    env,
  );
}

export function deleteProfile(profileId: string, updatedBy: UpdatedBy = 'panel', env: NodeJS.ProcessEnv = process.env): WorkspaceState {
  return mutateState(
    updatedBy,
    (state) => {
      if (state.profiles.length <= 1) throw new InputValidationError('至少保留一个配置，无法删除最后一个。');
      if (!state.profiles.some((profile) => profile.id === profileId)) {
        throw new InputValidationError(`找不到配置 ${profileId}。`);
      }
      state.profiles = state.profiles.filter((profile) => profile.id !== profileId);
      if (state.activeProfileId === profileId) state.activeProfileId = state.profiles[0].id;
    },
    env,
  );
}

// ---------------------------------------------------------------------------
// Import (SIML / share link)
// ---------------------------------------------------------------------------

export interface ImportSimlOptions {
  name?: string;
  createNew?: boolean;
  updatedBy?: UpdatedBy;
  env?: NodeJS.ProcessEnv;
}

/** Import a full-setup SIML script into the active profile (or a new profile). */
export function importSiml(siml: string, options: ImportSimlOptions = {}): WorkspaceState {
  const text = assertSimlText(siml);
  const fields = parseSimlFields(text);
  const gear = gearMapFromSiml(text);
  const env = options.env ?? process.env;
  return mutateState(
    options.updatedBy ?? 'chat',
    (state) => {
      let profile: SimProfile;
      if (options.createNew) {
        profile = createDefaultProfile();
        profile.id = nextId('profile');
        profile.name = options.name?.trim() || `导入配置 ${state.profiles.length + 1}`;
        profile.candidates = [];
        state.profiles.push(profile);
        state.activeProfileId = profile.id;
      } else {
        profile = activeProfile(state);
      }
      profile.setupSiml = text;
      profile.gear = gear;
      if (fields.spec) profile.spec = fields.spec;
      if (fields.race) profile.race = fields.race;
      if (fields.talents !== undefined) profile.talents = fields.talents;
      profile.environment = {
        ...profile.environment,
        iterations: fields.iterations ?? DEFAULT_ENVIRONMENT.iterations,
        seed: fields.seed ?? DEFAULT_ENVIRONMENT.seed,
        fightDuration: fields.fightDuration ?? DEFAULT_ENVIRONMENT.fightDuration,
        buffMode: hasBuffSections(text) ? 'raid' : 'solo',
      };
      if (options.name?.trim()) profile.name = options.name.trim();
      delete profile.lastSim;
    },
    env,
  );
}

export interface ImportLinkOptions {
  name?: string;
  spec?: string;
  updatedBy?: UpdatedBy;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
}

/** Decode a wowsims.com/forever individual share link and import its SIML. */
export async function importShareLink(link: string, options: ImportLinkOptions = {}): Promise<WorkspaceState> {
  const validated = validateShareLink(link);
  const decoded = await decodeShareLink(validated, {
    includeSiml: true,
    spec: options.spec,
    timeoutMs: options.timeoutMs,
  });
  if (decoded.kind !== 'individual') {
    throw new InputValidationError('仅支持个人角色分享链接（IndividualSimSettings）；/raid/ 链接暂不支持导入。');
  }
  if (!decoded.siml) {
    throw new InputValidationError(
      `分享链接已解码，但无法转换为 SIML：${decoded.simlError ?? decoded.notes?.join(' ') ?? '未提供专精'}`,
    );
  }
  return importSiml(decoded.siml, {
    name: options.name,
    updatedBy: options.updatedBy ?? 'chat',
    env: options.env,
  });
}

// ---------------------------------------------------------------------------
// Simulation runs
// ---------------------------------------------------------------------------

export interface RunSimOptions {
  iterations?: number;
  seed?: number;
  timeoutMs?: number;
  updatedBy?: UpdatedBy;
  env?: NodeJS.ProcessEnv;
}

function toLastSimSpell(spell: SpellBreakdown): LastSimSpell {
  const out: LastSimSpell = { dps: spell.dps, sharePct: spell.sharePct };
  if (spell.name) out.name = spell.name;
  if (spell.nameZh) out.nameZh = spell.nameZh;
  if (spell.spellId !== undefined) out.spellId = spell.spellId;
  if (spell.itemId !== undefined) out.itemId = spell.itemId;
  if (spell.otherId !== undefined) out.otherId = spell.otherId;
  if (spell.tag !== undefined) out.tag = spell.tag;
  if (spell.rank !== undefined) out.rank = spell.rank;
  if (spell.critPct !== undefined) out.critPct = spell.critPct;
  if (spell.castsPerIteration !== undefined) out.castsPerIteration = spell.castsPerIteration;
  return out;
}

/** Run wowsimcli on the active profile and store the DPS summary in `lastSim`. */
export async function runActiveSim(options: RunSimOptions = {}): Promise<WorkspaceState> {
  const env = options.env ?? process.env;
  const updatedBy = options.updatedBy ?? 'panel';
  const snapshotState = loadState(env);
  const snapshotProfile = activeProfile(snapshotState);

  let siml = profileSiml(snapshotProfile);
  if (options.iterations !== undefined || options.seed !== undefined) {
    siml = applySimOverrides(siml, { iterations: options.iterations, seed: options.seed });
  }
  const summary = await runSimlScript({
    siml,
    mode: 'setup',
    includeBreakdown: true,
    maxSpells: 20,
    timeoutMs: options.timeoutMs,
  });

  return mutateState(
    updatedBy,
    (state) => {
      const profile = state.profiles.find((item) => item.id === snapshotProfile.id) ?? activeProfile(state);
      profile.lastSim = {
        mean: summary.dps.mean,
        stdev: summary.dps.stdev,
        duration: summary.durationSeconds,
        updatedAt: new Date().toISOString(),
        spells: (summary.spells ?? []).map(toLastSimSpell),
        stats: computeGearStats(profile.gear, { spec: profile.spec, talents: profile.talents }),
      };
    },
    env,
  );
}

/**
 * Run wowsimcli across the base profile + every candidate in the pool and
 * write the ranked dps / deltaDps / deltaPct back into the candidates.
 */
export async function runCandidateCompare(options: RunSimOptions = {}): Promise<WorkspaceState> {
  const env = options.env ?? process.env;
  const updatedBy = options.updatedBy ?? 'panel';
  const snapshotState = loadState(env);
  const snapshotProfile = activeProfile(snapshotState);
  if (snapshotProfile.candidates.length === 0) {
    throw new InputValidationError('候选池为空：请先添加候选装备再跑对比。');
  }

  const baseSiml = profileSiml(snapshotProfile);
  const iterations = options.iterations ?? snapshotProfile.environment.iterations;
  const seed = options.seed ?? snapshotProfile.environment.seed;
  const variants = snapshotProfile.candidates.map((candidate) => ({
    label: candidate.label,
    slot: candidate.slot,
    item: formatGearValue(candidate),
  }));

  const result = await compareGear({
    base: baseSiml,
    baseLabel: snapshotProfile.name,
    variants,
    iterations,
    seed,
    includeBreakdown: true,
    maxSpells: 20,
    timeoutMs: options.timeoutMs,
  });

  return mutateState(
    updatedBy,
    (state) => {
      const profile = state.profiles.find((item) => item.id === snapshotProfile.id) ?? activeProfile(state);
      for (const candidate of profile.candidates) {
        const row = result.rows.find((entry) => !entry.isBase && entry.label === candidate.label);
        if (!row) continue;
        if (row.error !== undefined || row.dps === undefined) {
          candidate.error = row.error ?? '模拟失败';
          delete candidate.dps;
          delete candidate.stdev;
          delete candidate.deltaDps;
          delete candidate.deltaPct;
          continue;
        }
        delete candidate.error;
        candidate.dps = row.dps;
        if (row.dpsStdev !== undefined) candidate.stdev = row.dpsStdev;
        if (row.deltaDps !== undefined) candidate.deltaDps = row.deltaDps;
        if (row.deltaPct !== undefined) candidate.deltaPct = row.deltaPct;
      }

      const baseSpells = result.base.spells;
      if (baseSpells && baseSpells.length > 0) {
        profile.lastSim = {
          mean: result.base.dps,
          stdev: result.base.dpsStdev,
          duration: result.base.durationSeconds,
          updatedAt: new Date().toISOString(),
          spells: baseSpells.map(toLastSimSpell),
          stats: computeGearStats(profile.gear, { spec: profile.spec, talents: profile.talents }),
        };
      }
    },
    env,
  );
}
