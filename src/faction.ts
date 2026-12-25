/**
 * Faction helpers shared by the sidebar slot recommendations and the
 * terrain / enemy-race special gear filter.
 */

export type Faction = 'horde' | 'alliance' | 'any';
export type FactionTag = '联盟' | '部落';

export interface FactionItem {
  simlName?: string | null;
  name: string;
}

const HORDE_RACES = new Set(['orc', 'undead', 'tauren', 'troll', 'blood_elf']);
const ALLIANCE_RACES = new Set(['human', 'dwarf', 'night_elf', 'gnome']);

const ALLIANCE_ONLY_RE =
  /\b(grand_marshal|field_marshal|marshal|commander|lieutenant_commander|knight_captain|knight_lieutenant|sergeant_major|master_sergeant|alliance|stormwind|ironforge|darnassus)\b/i;
const HORDE_ONLY_RE =
  /\b(high_warlord|warlord|general|lieutenant_general|champion|centurion|legionnaire|blood_guard|stone_guard|first_sergeant|horde|orgrimmar|undercity|thunder_bluff)\b/i;

export function factionOf(race?: string): Faction {
  const key = (race ?? '').trim().toLowerCase();
  if (HORDE_RACES.has(key)) return 'horde';
  if (ALLIANCE_RACES.has(key)) return 'alliance';
  return 'any';
}

function factionHaystack(item: FactionItem): string {
  return `${item.simlName ?? ''} ${item.name}`;
}

/**
 * Whether an item is unobtainable for a player of `faction`.
 * `metaFaction` (Faction enum 1 = Alliance, 2 = Horde, from the tooltip
 * metadata) wins when known; otherwise PvP-rank / city-name patterns on the
 * item name are used.
 */
export function isWrongFaction(item: FactionItem, faction: Faction, metaFaction?: number): boolean {
  if (faction === 'any') return false;
  if (metaFaction === 1) return faction === 'horde';
  if (metaFaction === 2) return faction === 'alliance';
  const hay = factionHaystack(item);
  if (faction === 'horde') return ALLIANCE_ONLY_RE.test(hay);
  return HORDE_ONLY_RE.test(hay);
}

/** 联盟 / 部落 when the item is known to belong to one faction, else undefined. */
export function factionTagForItem(item: FactionItem, metaFaction?: number): FactionTag | undefined {
  if (metaFaction === 1) return '联盟';
  if (metaFaction === 2) return '部落';
  const hay = factionHaystack(item);
  if (ALLIANCE_ONLY_RE.test(hay)) return '联盟';
  if (HORDE_ONLY_RE.test(hay)) return '部落';
  return undefined;
}
