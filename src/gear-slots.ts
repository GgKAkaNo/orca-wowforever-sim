/**
 * The 17 gear slots of a wowsims character, in EquipmentSpec.items order.
 * Dependency-free so the Orca worker (and the catalog) can share it.
 */

export const GEAR_SLOTS = [
  'head',
  'neck',
  'shoulder',
  'back',
  'chest',
  'wrist',
  'hands',
  'waist',
  'legs',
  'feet',
  'finger1',
  'finger2',
  'trinket1',
  'trinket2',
  'main_hand',
  'off_hand',
  'ranged',
] as const;

export type GearSlot = (typeof GEAR_SLOTS)[number];

/** Index of each slot in the `EquipmentSpec.items` array of the wowsims protos. */
export const ITEM_SLOT_INDEX: Record<GearSlot, number> = {
  head: 0,
  neck: 1,
  shoulder: 2,
  back: 3,
  chest: 4,
  wrist: 5,
  hands: 6,
  waist: 7,
  legs: 8,
  feet: 9,
  finger1: 10,
  finger2: 11,
  trinket1: 12,
  trinket2: 13,
  main_hand: 14,
  off_hand: 15,
  ranged: 16,
};

/** Chinese display labels for the sidebar UI and tool descriptions. */
export const GEAR_SLOT_LABELS: Record<GearSlot, string> = {
  head: '头部',
  neck: '颈部',
  shoulder: '肩部',
  back: '背部',
  chest: '胸部',
  wrist: '手腕',
  hands: '手部',
  waist: '腰部',
  legs: '腿部',
  feet: '脚部',
  finger1: '戒指 1',
  finger2: '戒指 2',
  trinket1: '饰品 1',
  trinket2: '饰品 2',
  main_hand: '主手',
  off_hand: '副手',
  ranged: '远程',
};

export function isGearSlot(value: unknown): value is GearSlot {
  return typeof value === 'string' && (GEAR_SLOTS as readonly string[]).includes(value);
}

/** One equipped slot: the SIML item name, optional catalog id / enchant / display label. */
export interface GearEntry {
  item: string;
  itemId?: number;
  enchant?: string;
  label?: string;
  /** Simplified Chinese item name (catalog nameZh). */
  nameZh?: string;
  /** Simplified Chinese enchant name (catalog enchant nameZh). */
  enchantZh?: string;
  /** Item quality from the catalog (1 common .. 5 legendary), for theme colors. */
  quality?: number;
}

export type GearMap = Record<GearSlot, GearEntry>;

/** An all-empty 17-slot gear map. */
export function emptyGearEntries(): GearMap {
  const out = {} as GearMap;
  for (const slot of GEAR_SLOTS) out[slot] = { item: '' };
  return out;
}
