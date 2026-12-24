/**
 * Turn the engine's bulky result documents into concise, structured summaries.
 *
 * Two result shapes are supported:
 *  - `RaidSimResult` (protojson) from `wowsimcli sim --infile ...`
 *  - `simlSimResult` (compact JSON) from `wowsimcli siml sim` on stdin
 */
import { isRecord } from './validation.js';
import { spellDisplayName } from './zh-cn-locale.js';

export class SimRunError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SimRunError';
  }
}

export interface MetricSummary {
  mean: number;
  stdev: number;
  min?: number;
  max?: number;
}

export interface PlayerSummary {
  playerIndex: number;
  dps: MetricSummary;
  sharePct: number;
}

export interface SpellBreakdown {
  spellId?: number;
  itemId?: number;
  otherId?: string;
  tag?: number;
  rank?: number;
  name?: string;
  /** Simplified Chinese display name (spell / action / item). */
  nameZh?: string;
  pet?: string;
  dps: number;
  sharePct: number;
  castsPerIteration?: number;
  critPct?: number;
  isMelee?: boolean;
  isPassive?: boolean;
}

export interface RowSummary {
  executions: number;
  hidden?: boolean;
}

export interface TimelineEvent {
  timeMs: number;
  path: string;
  label?: string;
  via?: string;
}

export interface CharacterSummary {
  source?: string;
  race?: string;
  talents?: string;
  gear?: string;
  warnings?: string[];
}

export interface SimSummary {
  dps: MetricSummary;
  iterations: number;
  durationSeconds: number;
  players?: PlayerSummary[];
  spells?: SpellBreakdown[];
  spellsTotal?: number;
  rows?: Record<string, RowSummary>;
  timeline?: TimelineEvent[];
  character?: CharacterSummary;
  warnings?: string[];
}

export interface SummaryOptions {
  /** Include the per-spell damage breakdown (default true). */
  includeBreakdown?: boolean;
  /** Maximum number of spells in the breakdown (default 15). */
  maxSpells?: number;
  /** Include `siml sim` row execution counts. */
  includeRows?: boolean;
  /** Include the `siml sim` first-iteration timeline. */
  includeTimeline?: boolean;
}

export function roundTo(value: number, digits = 2): number {
  if (!Number.isFinite(value)) return value;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function toNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function pickString(node: Record<string, unknown>, key: string): string | undefined {
  const value = node[key];
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function metricFrom(raw: unknown): MetricSummary {
  const node = isRecord(raw) ? raw : {};
  const mean = toNumber(node.avg) ?? toNumber(node.mean) ?? 0;
  const stdev = toNumber(node.stdev) ?? 0;
  const summary: MetricSummary = { mean: roundTo(mean), stdev: roundTo(stdev) };
  const min = toNumber(node.min);
  const max = toNumber(node.max);
  if (min !== undefined) summary.min = roundTo(min);
  if (max !== undefined) summary.max = roundTo(max);
  return summary;
}

interface ActionId {
  spellId?: number;
  itemId?: number;
  otherId?: string;
  tag?: number;
  rank?: number;
}

function readActionId(raw: unknown): ActionId {
  const node = isRecord(raw) ? raw : {};
  const id: ActionId = {};
  const spellId = toNumber(node.spellId);
  const itemId = toNumber(node.itemId);
  const tag = toNumber(node.tag);
  const rank = toNumber(node.rank);
  if (spellId !== undefined) id.spellId = spellId;
  if (itemId !== undefined) id.itemId = itemId;
  if (tag !== undefined) id.tag = tag;
  if (rank !== undefined) id.rank = rank;
  const otherId = pickString(node, 'otherId');
  if (otherId) id.otherId = otherId;
  return id;
}

function actionKey(id: ActionId): string {
  return JSON.stringify([id.spellId ?? null, id.itemId ?? null, id.otherId ?? null, id.tag ?? null, id.rank ?? null]);
}

interface Accumulator {
  id: ActionId;
  pet?: string;
  damage: number;
  casts: number;
  hits: number;
  crits: number;
  ticks: number;
  critTicks: number;
  isMelee: boolean;
  isPassive: boolean;
}

function accumulateUnit(actions: unknown, accum: Map<string, Accumulator>, pet?: string): void {
  if (!Array.isArray(actions)) return;
  for (const action of actions) {
    if (!isRecord(action)) continue;
    const id = readActionId(action.id);
    const key = actionKey(id) + (pet ? `|${pet}` : '');
    let entry = accum.get(key);
    if (!entry) {
      entry = {
        id,
        pet,
        damage: 0,
        casts: 0,
        hits: 0,
        crits: 0,
        ticks: 0,
        critTicks: 0,
        isMelee: action.isMelee === true,
        isPassive: action.isPassive === true,
      };
      accum.set(key, entry);
    }
    const targets = Array.isArray(action.targets) ? action.targets : [];
    for (const target of targets) {
      if (!isRecord(target)) continue;
      entry.damage += toNumber(target.damage) ?? 0;
      entry.casts += toNumber(target.casts) ?? 0;
      entry.hits += toNumber(target.hits) ?? 0;
      entry.crits += toNumber(target.crits) ?? 0;
      entry.ticks += toNumber(target.ticks) ?? 0;
      entry.critTicks += toNumber(target.critTicks) ?? 0;
    }
  }
}

function actionIdFields(id: ActionId): Partial<SpellBreakdown> {
  const out: Partial<SpellBreakdown> = {};
  if (id.spellId !== undefined) out.spellId = id.spellId;
  if (id.itemId !== undefined) out.itemId = id.itemId;
  if (id.otherId !== undefined) out.otherId = id.otherId;
  if (id.tag !== undefined) out.tag = id.tag;
  if (id.rank !== undefined) out.rank = id.rank;
  return out;
}

function buildBreakdownFromRaidResult(
  parties: unknown[],
  iterations: number,
  raidDpsMean: number,
): SpellBreakdown[] {
  const accum = new Map<string, Accumulator>();
  for (const party of parties) {
    if (!isRecord(party) || !Array.isArray(party.players)) continue;
    for (const player of party.players) {
      if (!isRecord(player)) continue;
      accumulateUnit(player.actions, accum);
      if (Array.isArray(player.pets)) {
        for (const pet of player.pets) {
          if (!isRecord(pet)) continue;
          accumulateUnit(pet.actions, accum, pickString(pet, 'name'));
        }
      }
    }
  }

  let totalDamage = 0;
  for (const entry of accum.values()) totalDamage += entry.damage;
  if (totalDamage <= 0) return [];

  const rows: SpellBreakdown[] = [];
  for (const entry of accum.values()) {
    if (entry.damage <= 0 && entry.casts <= 0) continue;
    const share = entry.damage / totalDamage;
    const row: SpellBreakdown = {
      ...actionIdFields(entry.id),
      ...(entry.pet ? { pet: entry.pet } : {}),
      dps: roundTo(share * raidDpsMean),
      sharePct: roundTo(share * 100),
    };
    if (iterations > 0) row.castsPerIteration = roundTo(entry.casts / iterations);
    const critDenominator = entry.hits + entry.crits + entry.ticks + entry.critTicks;
    if (critDenominator > 0) {
      row.critPct = roundTo(((entry.crits + entry.critTicks) / critDenominator) * 100);
    }
    if (entry.isMelee) row.isMelee = true;
    if (entry.isPassive) row.isPassive = true;
    const nameZh = spellDisplayName(row);
    if (nameZh) row.nameZh = nameZh;
    rows.push(row);
  }
  rows.sort((a, b) => b.dps - a.dps || b.sharePct - a.sharePct);
  return rows;
}

function capBreakdown(rows: SpellBreakdown[], options: SummaryOptions): { spells?: SpellBreakdown[]; spellsTotal?: number } {
  if (options.includeBreakdown === false) return {};
  const max = options.maxSpells && options.maxSpells > 0 ? options.maxSpells : 15;
  return {
    spells: rows.slice(0, max),
    spellsTotal: rows.length,
  };
}

/**
 * Summarize a `RaidSimResult` (protojson) produced by `wowsimcli sim`.
 */
export function summarizeRaidSimResult(raw: unknown, options: SummaryOptions = {}): SimSummary {
  if (!isRecord(raw)) {
    throw new SimRunError('wowsimcli sim returned an unexpected result (expected a RaidSimResult JSON object).');
  }
  if (isRecord(raw.error)) {
    const message = pickString(raw.error, 'message') ?? 'unknown sim error';
    throw new SimRunError(`Sim failed: ${message.split('\nStack Trace:')[0]}`);
  }
  if (typeof raw.error === 'string' && raw.error) {
    throw new SimRunError(`Sim failed: ${raw.error.split('\nStack Trace:')[0]}`);
  }

  const raidMetrics = isRecord(raw.raidMetrics) ? raw.raidMetrics : {};
  const dps = metricFrom(raidMetrics.dps);
  const iterations = toNumber(raw.iterationsDone) ?? 0;
  const durationSeconds = roundTo(toNumber(raw.avgIterationDuration) ?? 0);
  const parties = Array.isArray(raidMetrics.parties) ? raidMetrics.parties : [];

  const players: PlayerSummary[] = [];
  for (const party of parties) {
    if (!isRecord(party) || !Array.isArray(party.players)) continue;
    for (const player of party.players) {
      if (!isRecord(player)) continue;
      const playerDps = metricFrom(player.dps);
      players.push({
        playerIndex: players.length,
        dps: playerDps,
        sharePct: dps.mean > 0 ? roundTo((playerDps.mean / dps.mean) * 100) : 0,
      });
    }
  }

  const summary: SimSummary = {
    dps,
    iterations,
    durationSeconds,
  };
  if (players.length > 0) summary.players = players;

  const breakdown = buildBreakdownFromRaidResult(parties, iterations, dps.mean);
  const capped = capBreakdown(breakdown, options);
  if (capped.spells) summary.spells = capped.spells;
  if (capped.spellsTotal !== undefined) summary.spellsTotal = capped.spellsTotal;

  return summary;
}

/**
 * Summarize a `simlSimResult` produced by `wowsimcli siml sim` (stdin JSON).
 */
export function summarizeSimlSimResult(raw: unknown, options: SummaryOptions = {}): SimSummary {
  if (!isRecord(raw)) {
    throw new SimRunError('wowsimcli siml sim returned an unexpected result (expected a JSON object).');
  }
  if (typeof raw.error === 'string' && raw.error.trim()) {
    throw new SimRunError(`SIML sim failed: ${raw.error.trim()}`);
  }

  const dps = metricFrom(raw.dps);
  const iterations = toNumber(raw.iterations) ?? 0;
  const durationSeconds = roundTo(toNumber(raw.duration) ?? 0);

  const summary: SimSummary = { dps, iterations, durationSeconds };

  const characterRaw = isRecord(raw.character) ? raw.character : undefined;
  if (characterRaw) {
    const character: CharacterSummary = {};
    const source = pickString(characterRaw, 'source');
    const race = pickString(characterRaw, 'race');
    const talents = pickString(characterRaw, 'talents');
    const gear = pickString(characterRaw, 'gear');
    if (source) character.source = source;
    if (race) character.race = race;
    if (talents) character.talents = talents;
    if (gear) character.gear = gear;
    if (Array.isArray(characterRaw.warnings) && characterRaw.warnings.length > 0) {
      character.warnings = characterRaw.warnings.filter((w): w is string => typeof w === 'string');
    }
    summary.character = character;
    if (character.warnings && character.warnings.length > 0) summary.warnings = character.warnings;
  }

  if (options.includeBreakdown !== false && Array.isArray(raw.spells)) {
    const rows: SpellBreakdown[] = [];
    for (const spell of raw.spells) {
      if (!isRecord(spell)) continue;
      const spellDps = toNumber(spell.dps) ?? 0;
      const row: SpellBreakdown = {
        ...actionIdFields(readActionId(spell.id)),
        dps: roundTo(spellDps),
        sharePct: dps.mean > 0 ? roundTo((spellDps / dps.mean) * 100) : 0,
      };
      const name = pickString(spell, 'name');
      const pet = pickString(spell, 'pet');
      if (name) row.name = name;
      const nameZh = spellDisplayName(row);
      if (nameZh) row.nameZh = nameZh;
      if (pet) row.pet = pet;
      const casts = toNumber(spell.casts);
      if (casts !== undefined) row.castsPerIteration = roundTo(casts);
      rows.push(row);
    }
    rows.sort((a, b) => b.dps - a.dps);
    const max = options.maxSpells && options.maxSpells > 0 ? options.maxSpells : 15;
    summary.spells = rows.slice(0, max);
    summary.spellsTotal = rows.length;
  }

  if (options.includeRows && isRecord(raw.rows)) {
    const rows: Record<string, RowSummary> = {};
    for (const [key, value] of Object.entries(raw.rows)) {
      if (!isRecord(value)) continue;
      const row: RowSummary = { executions: roundTo(toNumber(value.executions) ?? 0) };
      if (value.hidden === true) row.hidden = true;
      rows[key] = row;
    }
    summary.rows = rows;
  }

  if (options.includeTimeline && Array.isArray(raw.timeline)) {
    summary.timeline = raw.timeline
      .filter(isRecord)
      .map((event) => {
        const item: TimelineEvent = {
          timeMs: toNumber(event.timeMs) ?? 0,
          path: String(event.path ?? ''),
        };
        const label = pickString(event, 'label');
        const via = pickString(event, 'via');
        if (label) item.label = label;
        if (via) item.via = via;
        return item;
      });
  }

  return summary;
}
