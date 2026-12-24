/**
 * Compact item & enchant catalog (data/items-index.json) built from
 * wowsims/forever's database by scripts/build-catalog.mjs.
 *
 * Supports search by gear slot, English name, SIML name, item id and a small
 * table of Chinese aliases for popular WoW Forever items.
 */
import fs from 'node:fs';

import { CATALOG_PATH } from './paths.js';
import { GEAR_SLOTS, type GearSlot } from './gear-slots.js';

export interface CatalogItem {
  id: number;
  name: string;
  /** Simplified Chinese name (nameZh); `name` stays the English source name. */
  nameZh: string;
  simlName: string | null;
  /** Canonical slot family: head, neck, ..., finger, trinket, main_hand, off_hand, ranged, weapon. */
  slot: string;
  /** Exact gear slots the item fits; absent when it is just `[slot]`. */
  slots?: string[];
  ilvl: number;
  quality: number;
  statsSummary: string;
  source: string;
  /** Stat enum index -> value (e.g. {"0":24,"2":17,"18":14}). */
  stats?: Record<string, number>;
}

export interface CatalogEnchant {
  id: number;
  name: string;
  /** Simplified Chinese name of the enchant (e.g. `武器 - 十字军`). */
  nameZh: string;
  simlName: string;
  slots: string[];
  statsSummary: string;
  stats?: Record<string, number>;
}

export interface CatalogData {
  version: number;
  source: string;
  counts: { items: number; enchants: number };
  items: CatalogItem[];
  enchants: CatalogEnchant[];
}

/**
 * Chinese aliases for popular WoW Forever items. Each entry maps to item ids
 * and/or an English query term (for whole sets such as 光铸 / Lightforge).
 * The first alias is the primary zhCN name; older/community names follow
 * (e.g. 横扫重锤 is the official zhCN name for Seeping Willow, while 渗柳木 /
 * 渗柳 remain accepted as legacy search aliases).
 */
export const CHINESE_ALIASES: Array<{ aliases: string[]; ids?: number[]; query?: string }> = [
  { aliases: ['横扫重锤', '渗柳木', '渗柳'], ids: [12969] },
  { aliases: ['雷霆之蹄战锤', '雷霆之蹄', '雷蹄锤'], ids: [280018] },
  { aliases: ['斩魔者'], ids: [13348] },
  { aliases: ['血色碎骨者', '碎骨者'], ids: [276403] },
  { aliases: ['木喉外套', '木喉外衣'], ids: [252484] },
  { aliases: ['黎明护甲'], ids: [252483] },
  { aliases: ['光铸'], query: 'Lightforge' },
  { aliases: ['魂铸'], query: 'Soulforge' },
  { aliases: ['正义之手'], ids: [11815] },
  { aliases: ['命运'], ids: [647] },
  { aliases: ['风剑', '雷霆之怒'], ids: [19019] },
  { aliases: ['黎明'], query: 'Dawn' },
  { aliases: ['救赎'], query: 'Redemption' },
  { aliases: ['复仇者'], query: 'Avenger' },
];

interface CacheEntry {
  path: string;
  mtimeMs: number;
  data: CatalogData;
}

let catalogCache: CacheEntry | null = null;

/** Load (and cache by file mtime) data/items-index.json. */
export function loadCatalog(catalogPath: string = CATALOG_PATH): CatalogData {
  const stat = fs.statSync(catalogPath);
  if (catalogCache && catalogCache.path === catalogPath && catalogCache.mtimeMs === stat.mtimeMs) {
    return catalogCache.data;
  }
  const data = JSON.parse(fs.readFileSync(catalogPath, 'utf8')) as CatalogData;
  catalogCache = { path: catalogPath, mtimeMs: stat.mtimeMs, data };
  return data;
}

/** Drop the in-memory cache (tests / rebuilds). */
export function clearCatalogCache(): void {
  catalogCache = null;
}

export function itemSlots(item: CatalogItem): string[] {
  return item.slots && item.slots.length > 0 ? item.slots : [item.slot];
}

/**
 * Turn a slot filter (gear slot or family) into the exact slot names to match:
 * finger1/finger2 -> both finger slots, trinket -> both, weapon -> hands.
 */
export function expandSlotFilter(slot?: string | null): string[] | null {
  const s = (slot ?? '').trim().toLowerCase();
  if (!s || s === 'all' || s === 'any') return null;
  if (s === 'finger' || s === 'ring' || s === 'finger1' || s === 'finger2') return ['finger1', 'finger2'];
  if (s === 'trinket' || s === 'trinket1' || s === 'trinket2') return ['trinket1', 'trinket2'];
  if (s === 'weapon' || s === 'weapons') return ['main_hand', 'off_hand'];
  if (s === 'mainhand') return ['main_hand'];
  if (s === 'offhand') return ['off_hand'];
  return [s];
}

export interface CatalogSearchOptions {
  query?: string;
  slot?: string;
  limit?: number;
  kind?: 'items' | 'enchants' | 'all';
}

export interface CatalogSearchResult {
  query: string;
  slot?: string;
  items: CatalogItem[];
  enchants: CatalogEnchant[];
  total: { items: number; enchants: number };
}

interface QueryPlan {
  text: string;
  ids: Set<number>;
  terms: string[];
}

function planQuery(rawQuery: string | undefined): QueryPlan {
  const text = (rawQuery ?? '').trim().toLowerCase();
  const ids = new Set<number>();
  const terms: string[] = [];
  if (text) {
    terms.push(text);
    for (const alias of CHINESE_ALIASES) {
      for (const aliasText of alias.aliases) {
        const a = aliasText.toLowerCase();
        const matched = text.includes(a) || (text.length >= 2 && a.includes(text));
        if (!matched) continue;
        if (alias.ids) for (const id of alias.ids) ids.add(id);
        if (alias.query) terms.push(alias.query.toLowerCase());
      }
    }
  }
  return { text, ids, terms };
}

function scoreText(fields: Array<string | null | undefined>, terms: string[]): number {
  let best = 0;
  for (const field of fields) {
    if (!field) continue;
    const value = field.toLowerCase();
    for (const term of terms) {
      if (!term) continue;
      if (value === term) best = Math.max(best, 900);
      else if (value.startsWith(term)) best = Math.max(best, 600);
      else if (value.includes(term)) best = Math.max(best, 400);
    }
  }
  return best;
}

function scoreItem(item: CatalogItem, plan: QueryPlan): number {
  let score = plan.ids.has(item.id) ? 1000 : 0;
  if (plan.text && /^\d+$/.test(plan.text) && Number(plan.text) === item.id) score = Math.max(score, 1200);
  score = Math.max(score, scoreText([item.name, item.nameZh, item.simlName], plan.terms));
  return score;
}

function scoreEnchant(enchant: CatalogEnchant, plan: QueryPlan): number {
  let score = plan.ids.has(enchant.id) ? 1000 : 0;
  if (plan.text && /^\d+$/.test(plan.text) && Number(plan.text) === enchant.id) score = Math.max(score, 1200);
  score = Math.max(score, scoreText([enchant.name, enchant.nameZh, enchant.simlName], plan.terms));
  return score;
}

function compareScored<T extends { quality?: number; ilvl?: number; name: string }>(
  a: { item: T; score: number },
  b: { item: T; score: number },
): number {
  if (b.score !== a.score) return b.score - a.score;
  const q = (b.item.quality ?? 0) - (a.item.quality ?? 0);
  if (q !== 0) return q;
  const il = (b.item.ilvl ?? 0) - (a.item.ilvl ?? 0);
  if (il !== 0) return il;
  return a.item.name.localeCompare(b.item.name);
}

function clampLimit(limit: number | undefined): number {
  if (limit === undefined || !Number.isFinite(limit)) return 20;
  return Math.min(100, Math.max(1, Math.floor(limit)));
}

/** Search items and enchants by query text and/or gear slot. */
export function searchCatalog(options: CatalogSearchOptions = {}): CatalogSearchResult {
  const catalog = loadCatalog();
  const kind = options.kind ?? 'all';
  const plan = planQuery(options.query);
  const filterSlots = expandSlotFilter(options.slot);
  const limit = clampLimit(options.limit);
  const hasQuery = plan.text !== '' || plan.ids.size > 0;

  let matchedItems: Array<{ item: CatalogItem; score: number }> = [];
  if (kind !== 'enchants') {
    matchedItems = catalog.items
      .filter((item) => {
        if (!filterSlots) return true;
        const slots = itemSlots(item);
        return slots.some((s) => filterSlots.includes(s));
      })
      .map((item) => ({ item, score: hasQuery ? scoreItem(item, plan) : 0 }))
      .filter((entry) => !hasQuery || entry.score > 0)
      .sort(compareScored);
  }

  let matchedEnchants: Array<{ item: CatalogEnchant; score: number }> = [];
  if (kind !== 'items') {
    matchedEnchants = catalog.enchants
      .filter((enchant) => {
        if (!filterSlots) return true;
        return enchant.slots.some((s) => filterSlots.includes(s));
      })
      .map((enchant) => ({ item: enchant, score: hasQuery ? scoreEnchant(enchant, plan) : 0 }))
      .filter((entry) => !hasQuery || entry.score > 0)
      .sort(compareScored);
  }

  return {
    query: options.query ?? '',
    ...(options.slot !== undefined ? { slot: options.slot } : {}),
    items: matchedItems.slice(0, limit).map((entry) => entry.item),
    enchants: matchedEnchants.slice(0, limit).map((entry) => entry.item),
    total: { items: matchedItems.length, enchants: matchedEnchants.length },
  };
}

export function findItemById(id: number): CatalogItem | null {
  if (!Number.isFinite(id)) return null;
  return loadCatalog().items.find((item) => item.id === id) ?? null;
}

export function findItemBySimlName(simlName: string): CatalogItem | null {
  const wanted = simlName.trim().toLowerCase();
  if (!wanted) return null;
  return loadCatalog().items.find((item) => (item.simlName ?? '').toLowerCase() === wanted) ?? null;
}

export function findEnchantBySimlName(simlName: string): CatalogEnchant | null {
  const wanted = simlName.trim().toLowerCase();
  if (!wanted) return null;
  return loadCatalog().enchants.find((enchant) => enchant.simlName.toLowerCase() === wanted) ?? null;
}

export interface CatalogItemInput {
  item?: string | number;
  itemId?: number;
}

/**
 * Resolve a user/agent supplied item reference: numeric id, SIML name, English
 * name, Chinese alias, or the best catalog search hit.
 */
export function resolveCatalogItem(input: CatalogItemInput): CatalogItem | null {
  if (typeof input.itemId === 'number' && Number.isFinite(input.itemId)) {
    return findItemById(input.itemId);
  }
  const raw = input.item;
  if (typeof raw === 'number' && Number.isFinite(raw)) return findItemById(raw);
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  if (!text) return null;

  if (/^\d+$/.test(text)) return findItemById(Number(text));

  const asSiml = findItemBySimlName(text.replace(/\s+/g, '_'));
  if (asSiml) return asSiml;

  const lower = text.toLowerCase();
  const byNameZh = loadCatalog().items.find((item) => item.nameZh.toLowerCase() === lower);
  if (byNameZh) return byNameZh;
  const byName = loadCatalog().items.find((item) => item.name.toLowerCase() === lower);
  if (byName) return byName;

  for (const alias of CHINESE_ALIASES) {
    if (alias.aliases.some((a) => a.toLowerCase() === lower)) {
      if (alias.ids && alias.ids.length > 0) {
        const hit = findItemById(alias.ids[0]);
        if (hit) return hit;
      }
      if (alias.query) {
        const hit = searchCatalog({ query: alias.query, limit: 1, kind: 'items' }).items[0];
        if (hit) return hit;
      }
    }
  }

  const searched = searchCatalog({ query: text, limit: 1, kind: 'items' });
  return searched.items[0] ?? null;
}

/** Resolve an enchant by SIML name, effect id or English name (best search hit last). */
export function resolveCatalogEnchant(input: string | number | undefined): CatalogEnchant | null {
  if (input === undefined) return null;
  if (typeof input === 'number' && Number.isFinite(input)) {
    return loadCatalog().enchants.find((enchant) => enchant.id === input) ?? null;
  }
  const text = String(input).trim();
  if (!text || text === 'none') return null;
  if (/^\d+$/.test(text)) {
    const byId = loadCatalog().enchants.find((enchant) => enchant.id === Number(text));
    if (byId) return byId;
  }
  const bySiml = findEnchantBySimlName(text.replace(/\s+/g, '_'));
  if (bySiml) return bySiml;
  const lower = text.toLowerCase();
  const byNameZh = loadCatalog().enchants.find((enchant) => enchant.nameZh.toLowerCase() === lower);
  if (byNameZh) return byNameZh;
  const byName = loadCatalog().enchants.find((enchant) => enchant.name.toLowerCase() === lower);
  if (byName) return byName;
  return searchCatalog({ query: text, limit: 1, kind: 'enchants' }).enchants[0] ?? null;
}

/** Slot filter helper for the panel picker (items that fit a gear slot). */
export function slotFilterFor(slot: GearSlot | string): string {
  const s = String(slot);
  if (s === 'finger1' || s === 'finger2') return 'finger';
  if (s === 'trinket1' || s === 'trinket2') return 'trinket';
  return s;
}

export { GEAR_SLOTS };
export type { GearSlot };
