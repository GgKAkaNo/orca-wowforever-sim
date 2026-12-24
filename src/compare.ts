/**
 * Gear comparison helpers: apply candidate variants to a base config and
 * compute the sorted DPS comparison table.
 */
import { InputValidationError, isRecord, isGearSlot, ITEM_SLOT_INDEX, type GearSlot } from './validation.js';
import { roundTo } from './result-summary.js';

export interface TextReplacement {
  find: string;
  replace: string;
  /** Replace every occurrence (default true). */
  all?: boolean;
}

export interface GearVariantInput {
  /** Display label; defaults to the item / variant index. */
  label?: string;
  /** Gear slot to change (SIML gear row, or JSON equipment item by slot index). */
  slot?: GearSlot;
  /**
   * SIML: the replacement value for the slot row, e.g. "seeping_willow + weapon_crusader".
   * JSON: the numeric item id to equip.
   */
  item?: string | number;
  /** JSON only: numeric item id (alias of numeric `item`). */
  item_id?: number;
  /** JSON only: enchant effect id to set on the item (0 clears it). */
  enchant?: number;
  /** Literal find/replace edits applied to the SIML text or JSON text. */
  replace?: TextReplacement[];
  /** Complete SIML replacement for this variant. */
  siml?: string;
  /** Complete RaidSimRequest replacement for this variant (object or JSON text). */
  json?: unknown;
}

/** Apply literal, ordered replacements. */
export function applyTextReplacements(text: string, replacements: TextReplacement[] | undefined): string {
  if (!replacements || replacements.length === 0) return text;
  let out = text;
  for (const entry of replacements) {
    if (!isRecord(entry) || typeof entry.find !== 'string' || entry.find === '') {
      throw new InputValidationError('Each `replace` entry needs a non-empty `find` string.');
    }
    if (typeof entry.replace !== 'string') {
      throw new InputValidationError('Each `replace` entry needs a string `replace` value.');
    }
    if (entry.all === false) {
      out = out.replace(entry.find, () => entry.replace);
    } else {
      out = out.split(entry.find).join(entry.replace);
    }
  }
  return out;
}

const TOP_LEVEL_SLOT_LINE = new RegExp(
  `^(${['head', 'neck', 'shoulder', 'back', 'chest', 'wrist', 'hands', 'waist', 'legs', 'feet', 'finger1', 'finger2', 'trinket1', 'trinket2', 'main_hand', 'off_hand', 'ranged'].join('|')})\\s+`,
);

/**
 * Replace a `gear:` slot row with a new item value, e.g.
 *   main_hand  destiny + weapon_crusader  ->  main_hand  seeping_willow + weapon_crusader
 *
 * If the slot row is absent it is inserted at the end of the `gear:` section.
 * A bare slot list (an x.gear.siml body) is also accepted.
 */
export function applySimlGearSlot(siml: string, slot: GearSlot, item: string): string {
  if (!isGearSlot(slot)) {
    throw new InputValidationError(`Unknown gear slot "${String(slot)}".`);
  }
  const value = typeof item === 'string' ? item.trim() : '';
  if (!value) {
    throw new InputValidationError(
      `For slot ${slot}, \`item\` must be a non-empty replacement (for example "seeping_willow + weapon_crusader").`,
    );
  }
  if (/[\r\n]/.test(value)) {
    throw new InputValidationError('`item` must be a single line; use `replace` for multi-line edits.');
  }

  const lines = siml.replace(/\r\n/g, '\n').split('\n');
  const isTopLevel = (line: string) => line.length > 0 && !/^\s/.test(line);
  const slotPattern = new RegExp(`^(\\s*)${slot}(\\s+.*)?$`);

  const header = lines.findIndex((line) => /^gear:\s*$/.test(line));
  if (header !== -1) {
    let end = lines.length;
    for (let i = header + 1; i < lines.length; i++) {
      if (isTopLevel(lines[i])) {
        end = i;
        break;
      }
    }
    for (let i = header + 1; i < end; i++) {
      const match = slotPattern.exec(lines[i]);
      if (match) {
        const indent = match[1] || '  ';
        lines[i] = `${indent}${slot} ${value}`;
        return lines.join('\n');
      }
    }
    let insertAt = end;
    while (insertAt > header + 1 && lines[insertAt - 1].trim() === '') insertAt--;
    lines.splice(insertAt, 0, `  ${slot} ${value}`);
    return lines.join('\n');
  }

  // Bare slot list (x.gear.siml style): top-level slot rows without a `gear:` header.
  const hasSlotRows = lines.some((line) => TOP_LEVEL_SLOT_LINE.test(line));
  if (hasSlotRows) {
    for (let i = 0; i < lines.length; i++) {
      if (new RegExp(`^${slot}\\s`).test(lines[i])) {
        lines[i] = `${slot} ${value}`;
        return lines.join('\n');
      }
    }
    lines.push(`${slot} ${value}`);
    return lines.join('\n');
  }

  throw new InputValidationError(
    `The SIML text has no \`gear:\` section, so slot "${slot}" cannot be changed. Add a gear section or use \`replace\`.`,
  );
}

/** Find all player objects of a RaidSimRequest, in party order. */
export function listPlayersOfRequest(request: Record<string, unknown>): Record<string, unknown>[] {
  const players: Record<string, unknown>[] = [];
  const raid = isRecord(request.raid) ? request.raid : undefined;
  const parties = raid && Array.isArray(raid.parties) ? raid.parties : [];
  for (const party of parties) {
    if (!isRecord(party) || !Array.isArray(party.players)) continue;
    for (const player of party.players) {
      if (isRecord(player)) players.push(player);
    }
  }
  return players;
}

/**
 * Set a gear slot of the first (or selected) player's `equipment.items` array
 * inside a RaidSimRequest protojson object. Mutates `request`.
 */
export function applyGearSlotToRequest(
  request: Record<string, unknown>,
  slot: GearSlot,
  itemId: number,
  options: { enchant?: number; playerIndex?: number } = {},
): void {
  if (!isGearSlot(slot)) {
    throw new InputValidationError(`Unknown gear slot "${String(slot)}".`);
  }
  if (typeof itemId !== 'number' || !Number.isFinite(itemId) || !Number.isInteger(itemId) || itemId <= 0) {
    throw new InputValidationError('For JSON requests, `item` must be a positive numeric item id (e.g. 12969).');
  }
  const players = listPlayersOfRequest(request);
  if (players.length === 0) {
    throw new InputValidationError('The RaidSimRequest has no players to change gear on.');
  }
  const playerIndex = options.playerIndex ?? 0;
  const player = players[playerIndex];
  if (!player) {
    throw new InputValidationError(`The RaidSimRequest has no player at index ${playerIndex}.`);
  }
  if (!isRecord(player.equipment)) player.equipment = {};
  const equipment = player.equipment as Record<string, unknown>;
  if (!Array.isArray(equipment.items)) equipment.items = [];
  const items = equipment.items as unknown[];
  const index = ITEM_SLOT_INDEX[slot];
  while (items.length <= index) items.push({});
  const current = isRecord(items[index]) ? (items[index] as Record<string, unknown>) : {};
  const next: Record<string, unknown> = { ...current, id: itemId };
  if (options.enchant !== undefined) next.enchant = options.enchant;
  items[index] = next;
}

export interface ComparisonCandidate {
  label: string;
  dps?: number;
  dpsStdev?: number;
  iterations?: number;
  error?: string;
}

export interface ComparisonRow {
  rank: number;
  label: string;
  isBase?: boolean;
  dps?: number;
  dpsStdev?: number;
  deltaDps?: number;
  deltaPct?: number;
  iterations?: number;
  error?: string;
}

export interface ComparisonBase {
  label: string;
  dps: number;
  dpsStdev?: number;
  iterations?: number;
}

/**
 * Build the sorted comparison table: all rows (base included) ordered by DPS
 * descending, with deltas relative to the base row. Failed candidates sort
 * last and keep their error message.
 */
export function buildComparison(base: ComparisonBase, candidates: ComparisonCandidate[]): ComparisonRow[] {
  const rows: Omit<ComparisonRow, 'rank'>[] = [];

  rows.push({
    label: base.label,
    isBase: true,
    dps: roundTo(base.dps),
    ...(base.dpsStdev !== undefined ? { dpsStdev: roundTo(base.dpsStdev) } : {}),
    ...(base.iterations !== undefined ? { iterations: base.iterations } : {}),
    deltaDps: 0,
    deltaPct: 0,
  });

  for (const candidate of candidates) {
    if (candidate.error !== undefined || candidate.dps === undefined) {
      rows.push({
        label: candidate.label,
        ...(candidate.iterations !== undefined ? { iterations: candidate.iterations } : {}),
        error: candidate.error ?? 'no result',
      });
      continue;
    }
    const deltaDps = candidate.dps - base.dps;
    rows.push({
      label: candidate.label,
      dps: roundTo(candidate.dps),
      ...(candidate.dpsStdev !== undefined ? { dpsStdev: roundTo(candidate.dpsStdev) } : {}),
      deltaDps: roundTo(deltaDps),
      deltaPct: base.dps !== 0 ? roundTo((deltaDps / base.dps) * 100) : 0,
      ...(candidate.iterations !== undefined ? { iterations: candidate.iterations } : {}),
    });
  }

  rows.sort((a, b) => {
    const aDps = a.dps ?? Number.NEGATIVE_INFINITY;
    const bDps = b.dps ?? Number.NEGATIVE_INFINITY;
    if (aDps !== bDps) return bDps - aDps;
    if (a.isBase && !b.isBase) return -1;
    if (b.isBase && !a.isBase) return 1;
    return a.label.localeCompare(b.label);
  });

  return rows.map((row, index) => ({ rank: index + 1, ...row }));
}
