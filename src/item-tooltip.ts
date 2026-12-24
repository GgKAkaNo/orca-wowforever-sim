/**
 * World-of-Warcraft-style item tooltips built from the committed catalog
 * (data/items-index.json) plus the extra metadata in data/item-tooltips.json
 * (weapon damage / speed, bind type, armor & weapon subclasses, procs, set
 * pieces, drop/craft/vendor source detail).
 *
 * Dependency-free (Node builtins + catalog / locale helpers) so the MCP
 * server, unit tests and the Orca sidebar worker can share it.
 */
import fs from 'node:fs';

import {
  findItemById,
  findItemBySimlName,
  resolveCatalogItem,
  resolveCatalogEnchant,
  type CatalogItem,
} from './catalog.js';
import { ITEM_TOOLTIPS_PATH } from './paths.js';
import { SPELL_ID_ZH, SPELL_NAME_ZH } from './zh-cn-locale.js';

// ---------------------------------------------------------------------------
// Committed tooltip metadata (data/item-tooltips.json)
// ---------------------------------------------------------------------------

export interface ItemTooltipEffect {
  buffId?: number;
  buffName?: string;
  durationMs?: number;
  /** True when the item effect is a proc (with or without a numeric rate). */
  proc?: boolean;
  /** Procs per minute from `itemEffects[].proc.ppm`. */
  ppm?: number;
  /** Proc chance in percent from `itemEffects[].proc.procChance`. */
  chancePct?: number;
  /** On-use cooldown in ms, or `true` when the db gives no cooldown. */
  onUse?: number | true;
}

export interface ItemTooltipMobTypeStats {
  /** MobType enum: 1 beast, 2 demon, 3 dragonkin, 4 elemental, 5 giant, 6 humanoid, 7 mechanical, 8 undead. */
  mobTypes: number[];
  /** Stat enum index (as string) -> value. */
  stats: Record<string, number>;
}

export interface ItemTooltipMeta {
  reqLvl?: number;
  bindType?: number;
  armorType?: number;
  weaponType?: number;
  handType?: number;
  rangedWeaponType?: number;
  weaponSpeed?: number;
  dmgMin?: number;
  dmgMax?: number;
  dps?: number;
  setName?: string;
  setId?: number;
  /** How many pieces the set contains (from wowsims' tooltip set table). */
  setTotal?: number;
  effects?: ItemTooltipEffect[];
  mobTypeStats?: ItemTooltipMobTypeStats[];
  sourceDetail?: string;
}

export interface ItemTooltipData {
  version: number;
  source?: string;
  counts?: { items: number };
  items: Record<string, ItemTooltipMeta>;
}

interface TooltipCacheEntry {
  path: string;
  mtimeMs: number;
  data: ItemTooltipData;
}

let tooltipCache: TooltipCacheEntry | null = null;

/** Load (and cache by file mtime) data/item-tooltips.json. */
export function loadItemTooltipData(tooltipPath: string = ITEM_TOOLTIPS_PATH): ItemTooltipData {
  let stat: fs.Stats;
  try {
    stat = fs.statSync(tooltipPath);
  } catch {
    return { version: 1, counts: { items: 0 }, items: {} };
  }
  if (tooltipCache && tooltipCache.path === tooltipPath && tooltipCache.mtimeMs === stat.mtimeMs) {
    return tooltipCache.data;
  }
  const data = JSON.parse(fs.readFileSync(tooltipPath, 'utf8')) as ItemTooltipData;
  tooltipCache = { path: tooltipPath, mtimeMs: stat.mtimeMs, data };
  return data;
}

/** Drop the in-memory cache (tests / rebuilds). */
export function clearItemTooltipCache(): void {
  tooltipCache = null;
}

/** Extra tooltip metadata for one catalog item id ({} when unknown). */
export function findItemTooltipMeta(itemId: number, tooltipPath?: string): ItemTooltipMeta {
  if (!Number.isFinite(itemId)) return {};
  return loadItemTooltipData(tooltipPath).items[String(itemId)] ?? {};
}

// ---------------------------------------------------------------------------
// Tooltip input / output
// ---------------------------------------------------------------------------

export interface ItemTooltipInput {
  itemId?: number;
  /** SIML name, English name, Chinese name / alias or item id as text. */
  item?: string;
  enchant?: string;
  slot?: string;
}

/** One equipped slot (matches GearEntry; only item / itemId are read). */
export interface ItemTooltipGearEntry {
  item?: string;
  itemId?: number;
}

export type ItemTooltipGear = Record<string, ItemTooltipGearEntry | undefined> | null | undefined;

export interface ItemTooltipWeapon {
  dmgMin: number;
  dmgMax: number;
  speed: number;
  dps: number;
}

export interface ItemTooltip {
  id: number;
  name: string;
  nameZh: string;
  simlName: string | null;
  quality: number;
  ilvl: number;
  reqLvl?: number;
  /** 拾取后绑定 / 装备后绑定 / 使用后绑定 */
  bindZh?: string;
  /** 头部 / 胸部 / 主手 / 单手 / 双手 / 副手 / 远程 … */
  slotZh?: string;
  /** 板甲 / 皮甲 / 锁甲 / 布甲 / 双手锤 / 双手斧 / 双手剑 / 盾牌 … */
  subclassZh?: string;
  weapon?: ItemTooltipWeapon;
  /** Armor from stats[27] + bonus armor stats[28]. */
  armor?: number;
  /** White stat lines: +29 力量, +24 耐力, +21 智力 … */
  baseStats: string[];
  /** Green "装备：…" / "使用：…" / "击中时可能：…" lines. */
  equipLines: string[];
  /** Bright green enchant line, e.g. 附魔：武器 - 十字军 */
  enchantZh?: string;
  /** Gold set line, e.g. 魂铸护甲 (5/8) */
  setLine?: string;
  setEquipped?: number;
  setTotal?: number;
  /** Muted footer, e.g. 来源：Blackrock Spire · The Beast */
  sourceText?: string;
}

// ---------------------------------------------------------------------------
// Localization tables (stat enum: proto/common.proto; see sim/core/stats)
// ---------------------------------------------------------------------------

const BIND_ZH: Record<number, string> = {
  1: '拾取后绑定',
  2: '装备后绑定',
  3: '使用后绑定',
};

const ARMOR_TYPE_ZH: Record<number, string> = {
  1: '布甲',
  2: '皮甲',
  3: '锁甲',
  4: '板甲',
};

const WEAPON_TYPE_ZH: Record<number, string> = {
  1: '斧',
  2: '匕首',
  3: '拳套',
  4: '锤',
  5: '副手物品',
  6: '长柄武器',
  7: '盾牌',
  8: '法杖',
  9: '剑',
};

const RANGED_TYPE_ZH: Record<number, string> = {
  1: '弓',
  2: '弩',
  3: '枪',
  4: '投掷武器',
  5: '魔杖',
  6: '神像',
  7: '圣契',
  8: '图腾',
  9: '魔印',
};

const CATALOG_SLOT_ZH: Record<string, string> = {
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
  finger: '手指',
  trinket: '饰品',
  ranged: '远程',
  main_hand: '主手',
  off_hand: '副手',
  weapon: '武器',
};

const MOB_TYPE_ZH: Record<number, string> = {
  1: '野兽',
  2: '恶魔',
  3: '龙类',
  4: '元素生物',
  5: '巨人',
  6: '人型生物',
  7: '机械',
  8: '亡灵',
};

const SCHOOL_ZH: Record<number, string> = {
  6: '奥术',
  7: '火焰',
  8: '冰霜',
  9: '神圣',
  10: '自然',
  11: '暗影',
};

/** Fallback names for less common Stat indexes (used by mob-type bonus lines). */
const STAT_ZH_BY_INDEX: Record<number, string> = {
  0: '力量',
  1: '敏捷',
  2: '耐力',
  3: '智力',
  4: '治疗能量',
  5: '法术伤害',
  6: '奥术伤害',
  7: '火焰伤害',
  8: '冰霜伤害',
  9: '神圣伤害',
  10: '自然伤害',
  11: '暗影伤害',
  12: '法术穿透',
  13: '精神',
  14: '攻击强度',
  15: '远程攻击强度',
  16: '野性攻击强度',
  17: '命中等级',
  18: '暴击等级',
  19: '急速等级',
  20: '护甲穿透',
  21: '精准等级',
  22: '防御等级',
  23: '格挡等级',
  24: '格挡值',
  25: '躲闪等级',
  26: '招架等级',
  27: '护甲',
  28: '额外护甲',
  29: '生命值',
  30: '法力值',
  31: '五秒回蓝',
  32: '奥术抗性',
  33: '火焰抗性',
  34: '冰霜抗性',
  35: '自然抗性',
  36: '暗影抗性',
  37: '武器伤害',
  38: '护甲',
  39: '五秒回血',
};

/** Common WoW Forever set names -> zhCN (unknown sets keep their English name). */
export const SET_NAME_ZH: Record<string, string> = {
  'Lightforge Armor': '光铸护甲',
  'Soulforge Armor': '魂铸护甲',
  'Blessed Plate': '祝福板甲',
  'Redemption Armor': '救赎护甲',
  "Avenger's Battlegear": '复仇者战甲',
  'Battlegear of Eternal Justice': '永恒正义战甲',
  'Justice Armor': '正义护甲',
  'Justice Battlegear': '正义战甲',
  'Justice Battleplate': '正义板甲',
  'Battlegear of Valor': '勇气战甲',
  'Vestments of the Devout': '虔诚外衣',
  'Vestments of Faith': '信仰外衣',
  'Vestments of the Virtuous': '坚贞外衣',
  "Magister's Regalia": '博学者华服',
};

export function localizeSetName(name: string | undefined): string | undefined {
  if (!name) return undefined;
  return SET_NAME_ZH[name] ?? name;
}

// ---------------------------------------------------------------------------
// Formatting helpers
// ---------------------------------------------------------------------------

function num(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function fmt(value: number): string {
  return String(Number(value.toFixed(2)));
}

function signed(value: number): string {
  return `${value > 0 ? '+' : ''}${fmt(value)}`;
}

/** e.g. 20 at 10 rating/% -> "（2.0%）" */
function ratingPct(rating: number, perPercent: number): string {
  const pct = rating / perPercent;
  return pct >= 0.05 ? `（${pct.toFixed(1)}%）` : '';
}

function cooldownText(ms: number): string {
  const seconds = Math.round(ms / 1000);
  if (seconds >= 3600) return `${fmt(seconds / 3600)} 小时`;
  if (seconds >= 60) return `${fmt(Math.round((seconds / 60) * 10) / 10)} 分钟`;
  return `${seconds} 秒`;
}

function cleanBuffName(name: string | undefined): string {
  return String(name ?? '')
    .replace(/\s*\(\d+\)\s*$/, '')
    .trim();
}

function effectName(effect: ItemTooltipEffect): string {
  if (typeof effect.buffId === 'number' && SPELL_ID_ZH[effect.buffId]) return SPELL_ID_ZH[effect.buffId];
  const clean = cleanBuffName(effect.buffName);
  if (clean && SPELL_NAME_ZH[clean]) return SPELL_NAME_ZH[clean];
  if (clean) return clean;
  if (typeof effect.buffId === 'number') return `法术 #${effect.buffId}`;
  return '未知效果';
}

// ---------------------------------------------------------------------------
// Slot / subclass labels
// ---------------------------------------------------------------------------

function slotZhFor(item: CatalogItem, meta: ItemTooltipMeta): string | undefined {
  const catSlot = item.slot;
  if (catSlot === 'main_hand' || catSlot === 'off_hand' || catSlot === 'weapon') {
    // The hand slot is where it goes; the two-handed / shield / one-hand part is in subclassZh.
    if (meta.weaponType === 5 || meta.weaponType === 7) return '副手';
    if (meta.handType === 3) return '副手';
    return catSlot === 'off_hand' ? '副手' : '主手';
  }
  return CATALOG_SLOT_ZH[catSlot];
}

function subclassZhFor(meta: ItemTooltipMeta, catSlot: string): string | undefined {
  if (meta.weaponType) {
    const type = WEAPON_TYPE_ZH[meta.weaponType];
    // Shields and held-in-off-hand items name themselves; no "双手/单手" prefix.
    if (meta.weaponType === 5 || meta.weaponType === 7) return type;
    if (meta.handType === 4) {
      if (meta.weaponType === 8) return '法杖';
      if (meta.weaponType === 6) return '双手长柄';
      return `双手${type ?? ''}`;
    }
    if (meta.handType === 2) {
      if (meta.weaponType === 2) return '匕首';
      if (meta.weaponType === 3) return '拳套';
      return `单手${type ?? ''}`;
    }
    return type;
  }
  if (meta.rangedWeaponType) return RANGED_TYPE_ZH[meta.rangedWeaponType];
  if (catSlot === 'ranged') return '远程武器';
  if (meta.armorType) return ARMOR_TYPE_ZH[meta.armorType];
  return undefined;
}

// ---------------------------------------------------------------------------
// Set piece counting
// ---------------------------------------------------------------------------

function sameSet(a: ItemTooltipMeta, b: ItemTooltipMeta): boolean {
  if (a.setId !== undefined || b.setId !== undefined) return a.setId !== undefined && a.setId === b.setId;
  if (a.setName && b.setName) return a.setName === b.setName;
  return false;
}

/** Fallback set size when the committed metadata has no `setTotal`: distinct item slots. */
function countSetTotal(meta: ItemTooltipMeta): number {
  const data = loadItemTooltipData();
  const slots = new Set<string>();
  let itemCount = 0;
  for (const [id, other] of Object.entries(data.items)) {
    if (!sameSet(meta, other)) continue;
    itemCount += 1;
    const item = findItemById(Number(id));
    if (item) slots.add(item.slot);
  }
  return slots.size > 0 ? slots.size : itemCount;
}

function countEquippedSetPieces(meta: ItemTooltipMeta, gear: ItemTooltipGear): number {
  if (!gear) return 0;
  const data = loadItemTooltipData();
  let count = 0;
  for (const entry of Object.values(gear)) {
    if (!entry || !entry.item) continue;
    const item =
      (entry.itemId !== undefined ? findItemById(entry.itemId) : null) ?? findItemBySimlName(entry.item);
    if (!item) continue;
    const other = data.items[String(item.id)];
    if (other && sameSet(meta, other)) count += 1;
  }
  return count;
}

// ---------------------------------------------------------------------------
// buildItemTooltip
// ---------------------------------------------------------------------------

function fallbackTooltip(input: ItemTooltipInput): ItemTooltip | null {
  const raw = typeof input.item === "string" ? input.item.trim() : "";
  const id = typeof input.itemId === "number" && Number.isFinite(input.itemId) ? input.itemId : undefined;
  if (!raw && id === undefined) return null;
  const name = raw || `#${id}`;
  return {
    id: id ?? 0,
    name,
    nameZh: name,
    simlName: null,
    quality: 0,
    ilvl: 0,
    baseStats: [],
    equipLines: [],
  };
}

/**
 * Build a localized WoW-style tooltip for a catalog item.
 *
 * `gear` is the active profile's gear map (optional); when passed it drives the
 * equipped-piece count of the item's set (`魂铸护甲 (5/8)`).
 *
 * When the item cannot be resolved from the catalog a minimal fallback tooltip
 * (name only) is returned; only an empty input returns null.
 */
export function buildItemTooltip(input: ItemTooltipInput, gear?: ItemTooltipGear): ItemTooltip | null {
  if (!input) return null;
  // resolveCatalogItem prefers itemId; fall back to the name/SIML when a stale id misses the catalog.
  const item =
    resolveCatalogItem({ item: input.item, itemId: input.itemId }) ??
    (input.item !== undefined ? resolveCatalogItem({ item: input.item }) : null);
  if (!item) return fallbackTooltip(input);
  return buildTooltipForItem(item, input, gear);
}

/** Build a tooltip for a catalog item that is already resolved (tests / helper paths). */
export function buildTooltipForItem(
  item: CatalogItem,
  input: ItemTooltipInput = {},
  gear?: ItemTooltipGear,
): ItemTooltip {
  const meta = findItemTooltipMeta(item.id);
  const stats = item.stats ?? {};
  const tooltip: ItemTooltip = {
    id: item.id,
    name: item.name,
    nameZh: item.nameZh,
    simlName: item.simlName,
    quality: item.quality,
    ilvl: item.ilvl,
    baseStats: [],
    equipLines: [],
  };

  if (typeof meta.reqLvl === 'number' && meta.reqLvl > 0) tooltip.reqLvl = meta.reqLvl;
  if (meta.bindType !== undefined && BIND_ZH[meta.bindType]) tooltip.bindZh = BIND_ZH[meta.bindType];
  const slotZh = slotZhFor(item, meta);
  if (slotZh) tooltip.slotZh = slotZh;
  const subclassZh = subclassZhFor(meta, item.slot);
  if (subclassZh) tooltip.subclassZh = subclassZh;

  // Weapon damage / speed / DPS.
  if (
    typeof meta.weaponSpeed === 'number' &&
    meta.weaponSpeed > 0 &&
    typeof meta.dmgMin === 'number' &&
    typeof meta.dmgMax === 'number'
  ) {
    const computed = (meta.dmgMin + meta.dmgMax) / 2 / meta.weaponSpeed;
    tooltip.weapon = {
      dmgMin: meta.dmgMin,
      dmgMax: meta.dmgMax,
      speed: meta.weaponSpeed,
      dps: typeof meta.dps === 'number' && meta.dps > 0 ? meta.dps : Math.round(computed * 10) / 10,
    };
  }

  // Armor = item armor + bonus armor.
  const armor = num(stats['27']) + num(stats['28']);
  if (armor > 0) tooltip.armor = Math.round(armor);

  // ---- white base stats -----------------------------------------------------
  const base: string[] = [];
  const primary: Array<[string, string]> = [
    ['0', '力量'],
    ['1', '敏捷'],
    ['2', '耐力'],
    ['3', '智力'],
    ['13', '精神'],
  ];
  for (const [index, label] of primary) {
    const value = num(stats[index]);
    if (value) base.push(`${signed(value)} ${label}`);
  }
  const health = num(stats['29']);
  if (health) base.push(`${signed(health)} 生命值`);
  const mana = num(stats['30']);
  if (mana) base.push(`${signed(mana)} 法力值`);
  const blockValue = num(stats['24']);
  if (blockValue) base.push(`${signed(blockValue)} 格挡值`);
  const armorNoMods = num(stats['38']);
  if (armorNoMods) base.push(`${signed(armorNoMods)} 护甲`);
  const resistances: Array<[string, string]> = [
    ['32', '奥术抗性'],
    ['33', '火焰抗性'],
    ['34', '冰霜抗性'],
    ['35', '自然抗性'],
    ['36', '暗影抗性'],
  ];
  for (const [index, label] of resistances) {
    const value = num(stats[index]);
    if (value) base.push(`${signed(value)} ${label}`);
  }

  // ---- green Equip lines -----------------------------------------------------
  const equip: string[] = [];
  // Rating -> percent conversions from sim/core/base_stats_auto_gen.go.
  const hit = num(stats['17']);
  if (hit > 0) equip.push(`装备：使你的命中等级提高${fmt(hit)}点${ratingPct(hit, 10)}。`);
  const crit = num(stats['18']);
  if (crit > 0) equip.push(`装备：使你的暴击等级提高${fmt(crit)}点${ratingPct(crit, 14)}。`);
  const haste = num(stats['19']);
  if (haste > 0) equip.push(`装备：使你的急速等级提高${fmt(haste)}点${ratingPct(haste, 10)}。`);
  const expertise = num(stats['21']);
  if (expertise > 0) equip.push(`装备：精准等级提高${fmt(expertise)}点${ratingPct(expertise, 10)}。`);
  const dodge = num(stats['25']);
  if (dodge > 0) equip.push(`装备：使你的躲闪等级提高${fmt(dodge)}点${ratingPct(dodge, 12)}。`);
  const parry = num(stats['26']);
  if (parry > 0) equip.push(`装备：使你的招架等级提高${fmt(parry)}点${ratingPct(parry, 15)}。`);
  const blockRating = num(stats['23']);
  if (blockRating > 0) {
    equip.push(`装备：使你的盾牌格挡等级提高${fmt(blockRating)}点${ratingPct(blockRating, 5)}。`);
  }
  const defense = num(stats['22']);
  if (defense > 0) equip.push(`装备：使你的防御技能提高${fmt(defense)}点。`);

  const attackPower = num(stats['14']);
  if (attackPower > 0) equip.push(`装备：使你的攻击强度提高${fmt(attackPower)}点。`);
  const rangedAttackPower = num(stats['15']);
  if (rangedAttackPower > attackPower) {
    equip.push(`装备：使你的远程攻击强度提高${fmt(rangedAttackPower - attackPower)}点。`);
  }
  const feralAttackPower = num(stats['16']);
  if (feralAttackPower > 0) {
    equip.push(`装备：使你在猫、熊和巨熊形态下的攻击强度提高${fmt(feralAttackPower)}点。`);
  }

  const spellDamage = num(stats['5']);
  const healing = num(stats['4']);
  if (spellDamage > 0 && healing > 0 && Math.round(spellDamage) === Math.round(healing)) {
    equip.push(`装备：提高所有法术和魔法效果所造成的伤害和治疗效果，最多${fmt(spellDamage)}点。`);
  } else if (spellDamage > 0 && healing > 0) {
    equip.push(`装备：提高治疗效果，最多${fmt(healing)}点；提高法术伤害，最多${fmt(spellDamage)}点。`);
  } else if (spellDamage > 0) {
    equip.push(`装备：提高法术和魔法效果所造成的伤害，最多${fmt(spellDamage)}点。`);
  } else if (healing > 0) {
    equip.push(`装备：提高法术和魔法效果所造成的治疗效果，最多${fmt(healing)}点。`);
  }
  for (const [index, school] of Object.entries(SCHOOL_ZH)) {
    const value = num(stats[index]);
    if (value > 0) equip.push(`装备：提高${school}法术和魔法效果所造成的伤害，最多${fmt(value)}点。`);
  }

  const spellPenetration = num(stats['12']);
  if (spellPenetration > 0) equip.push(`装备：使你的法术穿透提高${fmt(spellPenetration)}点。`);
  const armorPenetration = num(stats['20']);
  if (armorPenetration > 0) equip.push(`装备：使你的护甲穿透提高${fmt(armorPenetration)}点。`);
  const mp5 = num(stats['31']);
  if (mp5 > 0) equip.push(`装备：每5秒回复${fmt(mp5)}点法力值。`);
  const hp5 = num(stats['39']);
  if (hp5 > 0) equip.push(`装备：每5秒恢复${fmt(hp5)}点生命值。`);
  const physicalDamage = num(stats['37']);
  if (physicalDamage > 0) equip.push(`装备：使你的武器伤害提高${fmt(physicalDamage)}点。`);

  // Bonus against creature types (e.g. +30 Attack Power against Elementals).
  for (const entry of meta.mobTypeStats ?? []) {
    const targets = (entry.mobTypes || [])
      .map((type) => MOB_TYPE_ZH[type])
      .filter(Boolean)
      .join('、');
    if (!targets) continue;
    const rowStats = entry.stats || {};
    const ap = num(rowStats['14']);
    const ranged = num(rowStats['15']);
    const sp = num(rowStats['5']);
    if (ap > 0) equip.push(`装备：对${targets}的攻击强度提高${fmt(ap)}点。`);
    if (sp > 0) equip.push(`装备：对${targets}的法术伤害提高${fmt(sp)}点。`);
    if (ranged > ap) equip.push(`装备：对${targets}的远程攻击强度提高${fmt(ranged - ap)}点。`);
    for (const [index, value] of Object.entries(rowStats)) {
      if (index === '14' || index === '15' || index === '5' || !num(value)) continue;
      const label = STAT_ZH_BY_INDEX[Number(index)] ?? `属性 ${index}`;
      equip.push(`装备：对${targets}的${label}提高${fmt(num(value))}点。`);
    }
  }

  // Item effects: procs (击中时可能) / on-use (使用) / passive equip effects.
  for (const effect of meta.effects ?? []) {
    const name = effectName(effect);
    if (effect.proc) {
      let rate = '';
      if (typeof effect.ppm === 'number' && effect.ppm > 0) rate = `（约 ${fmt(effect.ppm)} PPM）`;
      else if (typeof effect.chancePct === 'number' && effect.chancePct > 0) {
        rate = `（${fmt(effect.chancePct)}% 几率）`;
      }
      equip.push(`击中时可能：${name}${rate}`);
    } else if (effect.onUse) {
      const cooldown =
        typeof effect.onUse === 'number' && effect.onUse > 0 ? `（冷却 ${cooldownText(effect.onUse)}）` : '';
      equip.push(`使用：${name}${cooldown}`);
    } else {
      equip.push(`装备：${name}`);
    }
  }

  tooltip.baseStats = base;
  tooltip.equipLines = equip;

  // ---- enchant ---------------------------------------------------------------
  if (input.enchant) {
    const enchant = resolveCatalogEnchant(input.enchant);
    if (enchant?.nameZh) tooltip.enchantZh = `附魔：${enchant.nameZh}`;
  }

  // ---- set -------------------------------------------------------------------
  if (meta.setName || meta.setId !== undefined) {
    const setNameZh =
      localizeSetName(meta.setName) ?? (meta.setId !== undefined ? `套装 #${meta.setId}` : undefined);
    if (setNameZh) {
      const total = typeof meta.setTotal === 'number' && meta.setTotal > 0 ? meta.setTotal : countSetTotal(meta);
      const equipped = countEquippedSetPieces(meta, gear);
      tooltip.setEquipped = equipped;
      tooltip.setTotal = total;
      tooltip.setLine = total > 0 ? `${setNameZh} (${equipped}/${total})` : setNameZh;
    }
  }

  // ---- source ----------------------------------------------------------------
  if (meta.sourceDetail) tooltip.sourceText = `来源：${meta.sourceDetail}`;

  return tooltip;
}
