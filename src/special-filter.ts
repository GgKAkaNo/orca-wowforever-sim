/**
 * Terrain / enemy-race "special gear" filter for the Orca sidebar.
 *
 * Filters the committed catalog + tooltip metadata by terrain / biome
 * (`areaTypes` / `areaStats`) or enemy creature type (`mobTypeStats`), with
 * optional effect-description matching (`effects[].desc` / `effectDescs`),
 * slot-group narrowing, faction filtering and text search.
 */
import { itemSlots, loadCatalog, type CatalogItem } from './catalog.js';
import { factionOf, factionTagForItem, isWrongFaction, type FactionTag } from './faction.js';
import {
  AREA_TYPE_ZH,
  CATALOG_SLOT_ZH,
  MOB_TYPE_ZH,
  areaLinesFor,
  effectDetailsFor,
  loadItemTooltipData,
  translateEffectDescription,
  type ItemTooltipMeta,
} from './item-tooltip.js';
import { InputValidationError } from './validation.js';

export type SpecialFilterMode = 'area' | 'mob';

export interface FilterSpecialItemsInput {
  mode: SpecialFilterMode;
  /** AreaType enum 1..17; omit or 0 = all terrain items. */
  areaType?: number;
  /** MobType enum 1..8; omit or 0 = all mob-type items. */
  mobType?: number;
  /** 'all' (default) | 'weapon' | 'trinket' | 'armor' | an exact slot name. */
  slotGroup?: string;
  /** Include items whose effect descriptions mention the terrain / creature type (default true). */
  includeEffectMatches?: boolean;
  /** Drop items that belong to the opposite faction (default false). */
  hideWrongFaction?: boolean;
  /** Active character race, used when hideWrongFaction is true. */
  race?: string;
  /** Optional text filter (nameZh / name / SIML name / id / bonus text). */
  query?: string;
  /** Max items returned (default 80, clamped 1..200). */
  limit?: number;
}

export interface SpecialFilterOption {
  id: number;
  labelZh: string;
  count: number;
}

export interface SpecialFilteredItem {
  id: number;
  /** SIML item name. */
  item: string;
  name: string;
  nameZh: string;
  slot: string;
  slotLabelZh: string;
  ilvl: number;
  quality: number;
  matchKind: 'stat' | 'effect';
  badges: string[];
  summary: string;
  sourceDetail?: string;
  factionTag?: FactionTag;
}

export interface SpecialFilterResult {
  mode: SpecialFilterMode;
  total: number;
  areaOptions: SpecialFilterOption[];
  mobOptions: SpecialFilterOption[];
  items: SpecialFilteredItem[];
}

const AREA_IDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17];
const MOB_IDS = [1, 2, 3, 4, 5, 6, 7, 8];

const WEAPON_FAMILIES = new Set(['main_hand', 'off_hand', 'ranged', 'weapon']);
const WEAPON_SLOTS = new Set(['main_hand', 'off_hand', 'ranged']);
const ARMOR_FAMILIES = new Set([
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
  'finger',
]);
const ARMOR_SLOTS = new Set([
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
  'finger',
]);

/**
 * Effect-description matchers per AreaType. Phrases are chosen to avoid
 * zone names ("Silverpine Forest") and unrelated words ("holy spring",
 * "water breathing"): only actual terrain/biome wording matches.
 */
export const AREA_EFFECT_PATTERNS: Record<number, RegExp> = {
  1: /\bforest and grassland\b|森林与草地/i,
  2: /\bmountainous\b|山地/i,
  3: /\bsnowy\b|雪地/i,
  4: /\bdesert\b|沙漠/i,
  5: /\bmarsh and swamp\b|\bswamp\b|\bmarsh\b|沼泽/i,
  6: /\bwasteland\b|荒地/i,
  7: /\bhaunted\b|闹鬼之地/i,
  8: /\bcavernous\b|\bunderground\b|洞穴/i,
  9: /\bvolcanic\b|火山/i,
  10: /\bstrongholds? and cities\b|要塞与主城/i,
  11: /\b(?:during|in) the day\b|\bdaytime\b|白昼/i,
  12: /\b(?:at|during the) night\b|\bnighttime\b|夜晚/i,
  13: /\bin or on water\b|\bin water\b|\bwater areas?\b|水域/i,
  14: /\bspring (?:areas?|season)\b|春季/i,
  15: /\bsummer (?:areas?|season)\b|夏季/i,
  16: /\bautumn (?:areas?|season)\b|秋季/i,
  17: /\bwinter (?:areas?|season)\b|冬季/i,
};

/** Effect-description matchers per MobType (creature type). */
export const MOB_EFFECT_PATTERNS: Record<number, RegExp> = {
  1: /\bbeasts?\b|野兽/i,
  2: /\bdemons?\b|恶魔/i,
  3: /\bdragonkin\b|\bdragons?\b|龙类/i,
  4: /\belementals?\b|元素/i,
  5: /\bgiants?\b|巨人/i,
  6: /\bhumanoids?\b|\borcs?\b|\bogres?\b|人形|兽人|食人魔/i,
  7: /\bmechanicals?\b|机械/i,
  8: /\bundead\b|亡灵/i,
};

const NEGATION_BEFORE_RE = /\b(?:not|no|never|non|except|excluding|without)\b[\s-]+(?:[\w'-]+[\s-]+){0,2}$/i;

/** True when `text` matches `re` outside a negated clause ("not undead", "except demons", …). */
function hasUnnegatedMatch(text: string, re: RegExp): boolean {
  const flags = re.flags.includes('g') ? re.flags : `${re.flags}g`;
  const global = new RegExp(re.source, flags);
  let match: RegExpExecArray | null;
  while ((match = global.exec(text))) {
    const prefix = text.slice(Math.max(0, match.index - 32), match.index);
    if (!NEGATION_BEFORE_RE.test(prefix)) return true;
    if (match[0].length === 0) global.lastIndex += 1;
  }
  return false;
}

/** Public wrapper used by tests: does `text` mention the pattern without a negation? */
export function matchesEffectText(text: string, re: RegExp): boolean {
  return hasUnnegatedMatch(text, re);
}

function effectTexts(meta: ItemTooltipMeta): string[] {
  const texts: string[] = [];
  for (const effect of meta.effects ?? []) if (effect.desc) texts.push(effect.desc);
  for (const desc of meta.effectDescs ?? []) texts.push(desc);
  return texts;
}

function areaStatIds(meta: ItemTooltipMeta): number[] {
  const ids = new Set<number>();
  for (const type of meta.areaTypes ?? []) if (AREA_TYPE_ZH[type]) ids.add(type);
  for (const entry of meta.areaStats ?? []) if (AREA_TYPE_ZH[entry.areaType]) ids.add(entry.areaType);
  return [...ids].sort((a, b) => a - b);
}

function mobStatIds(meta: ItemTooltipMeta): number[] {
  const ids = new Set<number>();
  for (const entry of meta.mobTypeStats ?? []) {
    for (const type of entry.mobTypes ?? []) if (MOB_TYPE_ZH[type]) ids.add(type);
  }
  return [...ids].sort((a, b) => a - b);
}

function effectIds(meta: ItemTooltipMeta, patterns: Record<number, RegExp>, allIds: number[]): number[] {
  const texts = effectTexts(meta);
  if (texts.length === 0) return [];
  return allIds.filter((id) => {
    const re = patterns[id];
    return Boolean(re) && texts.some((text) => hasUnnegatedMatch(text, re));
  });
}

function num(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function fmt(value: number): string {
  return String(Number(value.toFixed(2)));
}

const MOB_STAT_LABELS: Record<string, string> = {
  '0': '力量',
  '1': '敏捷',
  '2': '耐力',
  '3': '智力',
  '4': '治疗',
  '5': '法术伤害',
  '6': '奥术伤害',
  '7': '火焰伤害',
  '8': '冰霜伤害',
  '9': '神圣伤害',
  '10': '自然伤害',
  '11': '暗影伤害',
  '12': '法术穿透',
  '13': '精神',
  '14': '攻击强度',
  '15': '远程攻击强度',
  '17': '命中等级',
  '18': '暴击等级',
  '19': '急速等级',
  '21': '精准等级',
  '22': '防御等级',
  '23': '格挡等级',
  '24': '格挡值',
  '27': '护甲',
  '28': '额外护甲',
  '31': '每5秒法力回复',
  '32': '奥术抗性',
  '33': '火焰抗性',
  '34': '冰霜抗性',
  '35': '自然抗性',
  '36': '暗影抗性',
  '37': '武器伤害',
  '39': '每5秒生命回复',
};

function mobStatParts(stats: Record<string, number>): string[] {
  const parts: string[] = [];
  const handled = new Set<string>();
  const attackPower = num(stats['14']);
  const ranged = num(stats['15']);
  const spellDamage = num(stats['5']);
  if (attackPower > 0) {
    parts.push(`攻击强度 +${fmt(attackPower)}`);
    handled.add('14');
  }
  if (ranged > attackPower) {
    parts.push(`远程攻击强度 +${fmt(ranged - attackPower)}`);
  }
  if (ranged > 0) handled.add('15');
  if (spellDamage > 0) {
    parts.push(`法术伤害 +${fmt(spellDamage)}`);
    handled.add('5');
  }
  for (const [index, value] of Object.entries(stats)) {
    if (handled.has(index) || !num(value)) continue;
    parts.push(`${MOB_STAT_LABELS[index] ?? `属性 ${index}`} +${fmt(num(value))}`);
  }
  return parts;
}

function mobStatSummary(meta: ItemTooltipMeta, wanted: number): string {
  const parts: string[] = [];
  for (const entry of meta.mobTypeStats ?? []) {
    const types = (entry.mobTypes ?? []).filter((type) => MOB_TYPE_ZH[type]);
    if (types.length === 0) continue;
    if (wanted > 0 && !types.includes(wanted)) continue;
    const targets = types.map((type) => MOB_TYPE_ZH[type]).join('、');
    const stats = mobStatParts(entry.stats || {});
    if (stats.length > 0) parts.push(`对${targets}：${stats.join('、')}`);
  }
  if (parts.length > 0) return parts.join('；');
  return effectDetailsFor(meta)[0] ?? '';
}

function areaStatSummary(meta: ItemTooltipMeta, wanted: number): string {
  const lines = areaLinesFor(meta);
  const details = effectDetailsFor(meta);
  let picked = lines;
  if (wanted > 0) {
    const label = AREA_TYPE_ZH[wanted];
    const matched = label ? lines.filter((line) => line.includes(label)) : [];
    if (matched.length > 0) picked = matched;
  }
  const onlyCondition = picked.length > 0 && picked.every((line) => line.startsWith('地形限定：'));
  if (onlyCondition && details.length > 0) return `${picked.join('；')} · ${details[0]}`;
  if (picked.length > 0) return picked.join('；');
  return details[0] ?? '';
}

function matchedEffectSummary(meta: ItemTooltipMeta, ids: number[], mode: SpecialFilterMode): string {
  const texts = effectTexts(meta);
  const patterns = mode === 'area' ? AREA_EFFECT_PATTERNS : MOB_EFFECT_PATTERNS;
  for (const text of texts) {
    for (const id of ids) {
      const re = patterns[id];
      if (re && hasUnnegatedMatch(text, re)) return translateEffectDescription(text);
    }
  }
  return translateEffectDescription(texts[0] ?? '');
}

function slotGroupMatches(item: CatalogItem, slotGroup: string): boolean {
  const group = slotGroup.trim().toLowerCase();
  if (!group || group === 'all') return true;
  const slots = itemSlots(item);
  const family = item.slot;
  if (group === 'weapon') {
    return WEAPON_FAMILIES.has(family) || slots.some((slot) => WEAPON_SLOTS.has(slot));
  }
  if (group === 'trinket') {
    return family === 'trinket' || slots.some((slot) => slot === 'trinket' || slot === 'trinket1' || slot === 'trinket2');
  }
  if (group === 'armor') {
    return ARMOR_FAMILIES.has(family) || slots.some((slot) => ARMOR_SLOTS.has(slot));
  }
  // Exact slot name (gear slot or catalog slot family, e.g. head / finger / trinket1).
  const wanted =
    group === 'finger1' || group === 'finger2' ? 'finger' : group === 'trinket1' || group === 'trinket2' ? 'trinket' : group;
  return family === wanted || slots.includes(group) || slots.includes(wanted);
}

function normalizeTypeId(value: unknown, max: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  const id = Math.floor(n);
  return id >= 1 && id <= max ? id : 0;
}

function clampLimit(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 80;
  return Math.min(200, Math.max(1, Math.floor(n)));
}

interface PreparedItem {
  item: CatalogItem;
  meta: ItemTooltipMeta;
  areaStatIds: number[];
  mobStatIds: number[];
  areaEffectIds: number[];
  mobEffectIds: number[];
}

/**
 * Filter the catalog for terrain/biome or enemy creature-type bonuses.
 *
 * Structured metadata (`areaTypes` / `areaStats` / `mobTypeStats`) yields
 * `matchKind: 'stat'`; items that only match via effect text yield
 * `matchKind: 'effect'`. Stat matches sort before effect matches, then by
 * ilvl desc, quality desc and id asc.
 */
export function filterSpecialItems(input: FilterSpecialItemsInput): SpecialFilterResult {
  if (!input || (input.mode !== 'area' && input.mode !== 'mob')) {
    throw new InputValidationError(`mode 必须是 "area" 或 "mob"（收到：${String(input?.mode ?? '')}）。`);
  }
  const mode = input.mode;
  const includeEffectMatches = input.includeEffectMatches !== false;
  const hideWrongFaction = input.hideWrongFaction === true;
  const faction = hideWrongFaction ? factionOf(input.race) : 'any';
  const slotGroup = String(input.slotGroup ?? 'all').trim() || 'all';
  const selectedArea = mode === 'area' ? normalizeTypeId(input.areaType, 17) : 0;
  const selectedMob = mode === 'mob' ? normalizeTypeId(input.mobType, 8) : 0;
  const queryTokens = String(input.query ?? '')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  const limit = clampLimit(input.limit);

  const catalog = loadCatalog();
  const tooltips = loadItemTooltipData().items;

  // Base set: equippable (SIML-named) items passing slot-group and faction filters.
  const prepared: PreparedItem[] = [];
  for (const item of catalog.items) {
    if (!item.simlName) continue;
    if (!slotGroupMatches(item, slotGroup)) continue;
    const meta = tooltips[String(item.id)] ?? {};
    if (hideWrongFaction && isWrongFaction(item, faction, meta.faction)) continue;
    prepared.push({
      item,
      meta,
      areaStatIds: areaStatIds(meta),
      mobStatIds: mobStatIds(meta),
      areaEffectIds: includeEffectMatches ? effectIds(meta, AREA_EFFECT_PATTERNS, AREA_IDS) : [],
      mobEffectIds: includeEffectMatches ? effectIds(meta, MOB_EFFECT_PATTERNS, MOB_IDS) : [],
    });
  }

  // Option counts honor includeEffectMatches, slot group, faction and query-independent base.
  const areaCounts = new Map<number, number>();
  const mobCounts = new Map<number, number>();
  for (const entry of prepared) {
    for (const id of new Set([...entry.areaStatIds, ...entry.areaEffectIds])) {
      areaCounts.set(id, (areaCounts.get(id) ?? 0) + 1);
    }
    for (const id of new Set([...entry.mobStatIds, ...entry.mobEffectIds])) {
      mobCounts.set(id, (mobCounts.get(id) ?? 0) + 1);
    }
  }

  interface Match {
    entry: PreparedItem;
    matchKind: 'stat' | 'effect';
    matchedIds: number[];
  }
  const matches: Match[] = [];
  for (const entry of prepared) {
    if (mode === 'area') {
      if (selectedArea > 0) {
        if (entry.areaStatIds.includes(selectedArea)) {
          matches.push({ entry, matchKind: 'stat', matchedIds: [selectedArea] });
        } else if (entry.areaEffectIds.includes(selectedArea)) {
          matches.push({ entry, matchKind: 'effect', matchedIds: [selectedArea] });
        }
      } else if (entry.areaStatIds.length > 0) {
        matches.push({ entry, matchKind: 'stat', matchedIds: entry.areaStatIds });
      } else if (entry.areaEffectIds.length > 0) {
        matches.push({ entry, matchKind: 'effect', matchedIds: entry.areaEffectIds });
      }
    } else {
      if (selectedMob > 0) {
        if (entry.mobStatIds.includes(selectedMob)) {
          matches.push({ entry, matchKind: 'stat', matchedIds: [selectedMob] });
        } else if (entry.mobEffectIds.includes(selectedMob)) {
          matches.push({ entry, matchKind: 'effect', matchedIds: [selectedMob] });
        }
      } else if (entry.mobStatIds.length > 0) {
        matches.push({ entry, matchKind: 'stat', matchedIds: entry.mobStatIds });
      } else if (entry.mobEffectIds.length > 0) {
        matches.push({ entry, matchKind: 'effect', matchedIds: entry.mobEffectIds });
      }
    }
  }

  const labelMap = mode === 'area' ? AREA_TYPE_ZH : MOB_TYPE_ZH;
  const built: SpecialFilteredItem[] = [];
  for (const match of matches) {
    const { item, meta } = match.entry;
    const badges = [...new Set(match.matchedIds.map((id) => labelMap[id]).filter(Boolean))];
    if (match.matchKind === 'effect') badges.push('特效');
    const summary =
      match.matchKind === 'stat'
        ? mode === 'area'
          ? areaStatSummary(meta, selectedArea)
          : mobStatSummary(meta, selectedMob)
        : matchedEffectSummary(meta, match.matchedIds, mode);
    const filtered: SpecialFilteredItem = {
      id: item.id,
      item: item.simlName as string,
      name: item.name,
      nameZh: item.nameZh,
      slot: item.slot,
      slotLabelZh: CATALOG_SLOT_ZH[item.slot] ?? item.slot,
      ilvl: item.ilvl,
      quality: item.quality,
      matchKind: match.matchKind,
      badges,
      summary,
    };
    if (meta.sourceDetail) filtered.sourceDetail = meta.sourceDetail;
    const factionTag = factionTagForItem(item, meta.faction);
    if (factionTag) filtered.factionTag = factionTag;

    if (queryTokens.length > 0) {
      const haystack = [
        filtered.nameZh,
        filtered.name,
        filtered.item,
        String(filtered.id),
        filtered.summary,
        filtered.badges.join(' '),
        filtered.sourceDetail ?? '',
        filtered.factionTag ?? '',
      ]
        .join(' ')
        .toLowerCase();
      if (!queryTokens.every((token) => haystack.includes(token))) continue;
    }
    built.push(filtered);
  }

  built.sort((a, b) => {
    if (a.matchKind !== b.matchKind) return a.matchKind === 'stat' ? -1 : 1;
    if (b.ilvl !== a.ilvl) return b.ilvl - a.ilvl;
    if (b.quality !== a.quality) return b.quality - a.quality;
    return a.id - b.id;
  });

  const areaOptions: SpecialFilterOption[] = AREA_IDS.map((id) => ({
    id,
    labelZh: AREA_TYPE_ZH[id],
    count: areaCounts.get(id) ?? 0,
  }));
  const mobOptions: SpecialFilterOption[] = MOB_IDS.map((id) => ({
    id,
    labelZh: MOB_TYPE_ZH[id],
    count: mobCounts.get(id) ?? 0,
  }));

  return {
    mode,
    total: built.length,
    areaOptions,
    mobOptions,
    items: built.slice(0, limit),
  };
}
