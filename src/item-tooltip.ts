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
  /** Full effect text from wowsims' tooltips.json (`spells[buffId].d`), flattened to one line. */
  desc?: string;
}

export interface ItemTooltipMobTypeStats {
  /** MobType enum: 1 beast, 2 demon, 3 dragonkin, 4 elemental, 5 giant, 6 humanoid, 7 mechanical, 8 undead. */
  mobTypes: number[];
  /** Stat enum index (as string) -> value. */
  stats: Record<string, number>;
}

export interface ItemTooltipAreaStat {
  /** AreaType enum: 1 Forest and Grassland … 17 Winter (proto/common.proto). */
  areaType: number;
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
  /** Terrain / biome types where the item's bonus applies (AreaType enum). */
  areaTypes?: number[];
  /** Terrain / biome stat bonuses, e.g. [{ areaType: 1, stats: { "14": 28, "15": 28 } }]. */
  areaStats?: ItemTooltipAreaStat[];
  effects?: ItemTooltipEffect[];
  /** Extra full effect descriptions from tooltips.items[id].e (not already in effects[].desc). */
  effectDescs?: string[];
  mobTypeStats?: ItemTooltipMobTypeStats[];
  /** Allowed classes (proto Class enum: 1 Warrior, 2 Paladin, 3 Hunter, 4 Rogue, 5 Priest, 7 Shaman, 8 Mage, 9 Warlock, 11 Druid). */
  classAllowlist?: number[];
  /** Single-faction source: 1 = Alliance (quest/vendor), 2 = Horde; omitted when neutral/both. */
  faction?: number;
  sourceDetail?: string;
  /** Rich per-source lines (drop + dungeon/raid tag, full quest name/id/zone/faction, craft profession, rep level, vendor city/faction). */
  sourceLines?: string[];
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
  /** Terrain / biome bonus lines, e.g. 地形（森林与草地）：攻击强度额外 +28 */
  areaLines?: string[];
  /** Full item effect descriptions (localized when a pattern matches, English fallback otherwise). */
  effectDetails?: string[];
  /** Bright green enchant line, e.g. 附魔：武器 - 十字军 */
  enchantZh?: string;
  /** Gold set line, e.g. 魂铸护甲 (5/8) */
  setLine?: string;
  setEquipped?: number;
  setTotal?: number;
  /** Muted footer, e.g. 来源：Blackrock Spire · The Beast */
  sourceText?: string;
  /** Rich multi-line source details when available (quest names/IDs, dungeon/raid drop, craft profession, vendor zone/faction). */
  sourceLines?: string[];
  /** Class restriction line, e.g. 职业：德鲁伊 */
  classesZh?: string;
}

/** proto/common.proto Class enum -> Simplified Chinese display name. */
export const CLASS_NAME_ZH: Record<number, string> = {
  1: '战士',
  2: '圣骑士',
  3: '猎人',
  4: '盗贼',
  5: '牧师',
  7: '萨满祭司',
  8: '法师',
  9: '术士',
  11: '德鲁伊',
};

/** Resolve a spec id (e.g. retribution_paladin, dps_warrior) to its proto Class enum id. */
export function classIdForSpec(spec?: string): number | undefined {
  if (!spec) return undefined;
  const s = spec.toLowerCase();
  if (s.includes('warrior')) return 1;
  if (s.includes('paladin')) return 2;
  if (s.includes('hunter')) return 3;
  if (s.includes('rogue')) return 4;
  if (s.includes('priest')) return 5;
  if (s.includes('shaman')) return 7;
  if (s.includes('mage')) return 8;
  if (s.includes('warlock')) return 9;
  if (s.includes('druid')) return 11;
  return undefined;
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

export const CATALOG_SLOT_ZH: Record<string, string> = {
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

export const MOB_TYPE_ZH: Record<number, string> = {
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
// Terrain / biome bonuses (AreaType enum: proto/common.proto)
// ---------------------------------------------------------------------------

export const AREA_TYPE_ZH: Record<number, string> = {
  1: '森林与草地',
  2: '山地',
  3: '雪地',
  4: '沙漠',
  5: '沼泽',
  6: '荒地',
  7: '闹鬼之地',
  8: '洞穴',
  9: '火山',
  10: '要塞与主城',
  11: '白昼',
  12: '夜晚',
  13: '水域',
  14: '春季',
  15: '夏季',
  16: '秋季',
  17: '冬季',
};

const AREA_STAT_LABELS: Record<string, string> = {
  '0': '力量',
  '1': '敏捷',
  '2': '耐力',
  '3': '智力',
  '6': '奥术伤害',
  '7': '火焰伤害',
  '8': '冰霜伤害',
  '9': '神圣伤害',
  '10': '自然伤害',
  '11': '暗影伤害',
  '12': '法术穿透',
  '13': '精神',
  '16': '野性攻击强度',
  '17': '命中等级',
  '18': '暴击等级',
  '19': '急速等级',
  '20': '护甲穿透',
  '21': '精准等级',
  '22': '防御等级',
  '23': '格挡等级',
  '24': '格挡值',
  '25': '躲闪等级',
  '26': '招架等级',
  '27': '护甲',
  '28': '额外护甲',
  '29': '生命值',
  '30': '法力值',
  '31': '每5秒法力回复',
  '32': '奥术抗性',
  '33': '火焰抗性',
  '34': '冰霜抗性',
  '35': '自然抗性',
  '36': '暗影抗性',
  '37': '武器伤害',
  '38': '护甲',
  '39': '每5秒生命回复',
};

/**
 * Turn one areaStats entry into 「攻击强度额外 +28」-style parts.
 * Identical AP/RAP pairs merge into 攻击强度; identical Heal/SpDmg pairs merge
 * into 法术伤害与治疗.
 */
function areaStatParts(stats: Record<string, number>): string[] {
  const parts: string[] = [];
  const handled = new Set<string>();

  const attackPower = num(stats['14']);
  const ranged = num(stats['15']);
  if (attackPower > 0) {
    parts.push(`攻击强度额外 +${fmt(attackPower)}`);
    handled.add('14');
  }
  if (ranged > attackPower) {
    parts.push(`远程攻击强度额外 +${fmt(ranged - attackPower)}`);
  }
  if (ranged > 0) handled.add('15');

  const healing = num(stats['4']);
  const spellDamage = num(stats['5']);
  if (healing > 0 && spellDamage > 0 && Math.round(healing) === Math.round(spellDamage)) {
    parts.push(`法术伤害与治疗额外 +${fmt(spellDamage)}`);
    handled.add('4');
    handled.add('5');
  } else if (spellDamage > 0) {
    parts.push(`法术伤害额外 +${fmt(spellDamage)}`);
    handled.add('5');
  }
  if (healing > 0 && !handled.has('4')) {
    parts.push(`治疗额外 +${fmt(healing)}`);
    handled.add('4');
  }

  const indexes = Object.keys(stats)
    .map(Number)
    .filter((index) => Number.isFinite(index))
    .sort((a, b) => a - b);
  for (const index of indexes) {
    const key = String(index);
    if (handled.has(key)) continue;
    const value = num(stats[key]);
    if (!value) continue;
    const label = AREA_STAT_LABELS[key] ?? `属性 ${key}`;
    parts.push(`${label}额外 +${fmt(value)}`);
  }
  return parts;
}

/** Terrain / biome lines for a tooltip: 地形（森林与草地）：攻击强度额外 +28 / 地形限定：雪地 */
export function areaLinesFor(meta: ItemTooltipMeta): string[] {
  const lines: string[] = [];
  for (const entry of meta.areaStats ?? []) {
    const label = AREA_TYPE_ZH[entry.areaType];
    if (!label) continue;
    const parts = areaStatParts(entry.stats || {});
    if (parts.length === 0) continue;
    lines.push(`地形（${label}）：${parts.join('、')}`);
  }
  if (lines.length === 0 && Array.isArray(meta.areaTypes) && meta.areaTypes.length > 0) {
    const labels = meta.areaTypes.map((type) => AREA_TYPE_ZH[type]).filter(Boolean);
    if (labels.length > 0) lines.push(`地形限定：${labels.join('、')}`);
  }
  return lines;
}

// ---------------------------------------------------------------------------
// Effect description localization (tooltips.json spells[].d → zhCN)
// Common recurring sentences are matched into natural Simplified Chinese;
// anything unmatched keeps the clean English sentence as fallback.
// ---------------------------------------------------------------------------

const AREA_PHRASE_ZH: Record<string, string> = {
  'forest and grassland': '森林与草地',
  mountainous: '山地',
  snowy: '雪地',
  desert: '沙漠',
  swamp: '沼泽',
  'marsh and swamp': '沼泽',
  wasteland: '荒地',
  'wasteland and haunted': '荒地与闹鬼之地',
  haunted: '闹鬼之地',
  cavernous: '洞穴',
  'cavernous or underground': '洞穴或地下',
  'strongholds and cities': '要塞与主城',
  day: '白昼',
  night: '夜晚',
  water: '水域',
  spring: '春季',
  summer: '夏季',
  autumn: '秋季',
  winter: '冬季',
};

function localizeAreaPhrase(en: string): string {
  const text = en.trim();
  const direct = AREA_PHRASE_ZH[text.toLowerCase()];
  if (direct) return direct;
  const split = text.match(/^(.+?)\s+(and|or)\s+(.+)$/i);
  if (split) {
    const left = AREA_PHRASE_ZH[split[1].trim().toLowerCase()] ?? split[1].trim();
    const right = AREA_PHRASE_ZH[split[3].trim().toLowerCase()] ?? split[3].trim();
    return `${left}${split[2].toLowerCase() === 'or' ? '或' : '与'}${right}`;
  }
  return text;
}

const DAMAGE_SCHOOL_ZH: Record<string, string> = {
  nature: '自然',
  shadow: '暗影',
  fire: '火焰',
  frost: '冰霜',
  holy: '神圣',
  arcane: '奥术',
  physical: '物理',
  lightning: '闪电',
  poison: '自然',
  magical: '魔法',
};

function schoolZh(name: string | undefined): string {
  if (!name) return '';
  return DAMAGE_SCHOOL_ZH[name.trim().toLowerCase()] ?? name.trim();
}

const TARGET_PHRASE_ZH: Record<string, string> = {
  plants: '植物',
  undead: '亡灵',
  'plants and undead': '植物与亡灵',
  'undead enemies': '亡灵',
  'undead targets': '亡灵',
  'undead and demons': '亡灵与恶魔',
  'undead and swine': '亡灵与野猪',
  'aquatic enemies': '水生敌人',
  trolls: '巨魔',
  orcs: '兽人',
  'orcs and ogres': '兽人与食人魔',
  dragonkin: '龙类',
  demons: '恶魔',
  'dragonkin and winged enemies': '龙类与有翼敌人',
  'wolves and worgen': '狼与狼人',
  murlocs: '鱼人',
  elves: '精灵',
  dinosaurs: '恐龙',
  'mechanical units': '机械单位',
  'naga and satyrs': '纳迦与萨特',
  'earth elementals, golems, and titan-forged': '大地元素、魔像与泰坦造物',
  'fire elementals and earth elementals': '火焰元素与大地元素',
  'earth elementals, fire elementals, and mountain giants': '大地元素、火焰元素与山岭巨人',
  'beast and serpentine targets': '野兽与蛇类目标',
};

function targetPhraseZh(en: string): string {
  const text = en.trim();
  const key = text.toLowerCase();
  return (
    TARGET_PHRASE_ZH[key] ??
    TARGET_PHRASE_ZH[key.replace(/\s+targets?$/i, '')] ??
    text
  );
}

const DISPEL_LIST_ZH: Record<string, string> = {
  'immobilizing, slowing and stun': '定身、减速与昏迷',
  'charm, fear and polymorph': '魅惑、恐惧与变形',
  'fear, polymorph and slowing': '恐惧、变形与减速',
  'fear, polymorph and stun': '恐惧、变形与昏迷',
  'charm, fear and stun': '魅惑、恐惧与昏迷',
  'fear and stun': '恐惧与昏迷',
  'immobilizing and slowing': '定身与减速',
};

const CAST_SPELL_ZH: Record<string, string> = {
  'searing pain': '灼热之痛',
  'mind blast': '心灵震爆',
  'flash heal': '快速治疗',
};

const STAT_WORD_ZH: Record<string, string> = {
  'attack power': '攻击强度',
  'spell power': '法术伤害',
  'spell damage': '法术伤害',
  'attack power and spell power': '攻击强度与法术伤害',
  strength: '力量',
  agility: '敏捷',
  stamina: '耐力',
  intellect: '智力',
  spirit: '精神',
  armor: '护甲',
  'all attributes': '所有属性',
  'all resistances': '所有抗性',
  'all schools of magic': '所有法术抗性',
};

function statWordZh(name: string): string {
  return STAT_WORD_ZH[name.trim().toLowerCase()] ?? name.trim();
}

function multiplierZh(mode: string): string {
  return mode.trim().toLowerCase() === 'tripled' ? '提高至 3 倍' : '翻倍';
}

function dmgRange(min: string, max: string | undefined): string {
  return max ? `${min} 至 ${max}` : min;
}

interface SentenceRule {
  re: RegExp;
  zh: (...groups: string[]) => string;
}

const SCHOOL_W = '(Nature|Shadow|Fire|Frost|Holy|Arcane|Physical|Lightning|Poison)';

const EFFECT_SENTENCE_RULES: SentenceRule[] = [
  // ---- terrain / biome modifiers ----
  {
    re: /^This effect is (tripled|doubled) in (.+?)(?: areas?)?\.$/i,
    zh: (mode, area) => `在${localizeAreaPhrase(area)}地形中，该效果${multiplierZh(mode)}。`,
  },
  {
    re: /^This chance is (doubled|tripled) in (.+?)(?: areas?)?\.$/i,
    zh: (mode, area) => `在${localizeAreaPhrase(area)}地形中，该几率${multiplierZh(mode)}。`,
  },
  {
    re: /^Effect and duration are doubled in (.+?)(?: areas?)?\.$/i,
    zh: (area) => `在${localizeAreaPhrase(area)}地形中，效果与持续时间翻倍。`,
  },
  {
    re: /^This effect is increased by an additional (\d+)% in (.+?)(?: areas?)?\.$/i,
    zh: (pct, area) => `在${localizeAreaPhrase(area)}地形中，该效果额外提高 ${pct}%。`,
  },
  {
    re: /^This effect is doubled against (.+?)\.$/i,
    zh: (target) => `对${targetPhraseZh(target)}，该效果翻倍。`,
  },
  {
    re: /^Gain an additional (\d+) to all Resistances in (.+?)(?: areas?)?\.$/i,
    zh: (value, area) => `在${localizeAreaPhrase(area)}地形中，额外获得 ${value} 点全抗性。`,
  },
  {
    re: /^Restores an additional (\d+) Mana per (\d+) sec in (.+?)(?: areas?)?\.$/i,
    zh: (value, sec, area) => `在${localizeAreaPhrase(area)}地形中，每 ${sec} 秒额外恢复 ${value} 点法力值。`,
  },
  {
    re: /^Movement speed increased by (\d+)% in (.+?)(?: areas?)?\.$/i,
    zh: (pct, area) => `在${localizeAreaPhrase(area)}地形中，移动速度提高 ${pct}%。`,
  },
  {
    re: /^Increases (Strength|Agility|Stamina|Intellect|Spirit) by (\d+) in (.+?)(?: areas?)?\.$/i,
    zh: (stat, value, area) => `在${localizeAreaPhrase(area)}地形中，${statWordZh(stat)}提高 ${value} 点。`,
  },
  {
    re: /^Restores (\d+) (Mana|Health) per (\d+) sec in (.+?)(?: areas?)?\.$/i,
    zh: (value, kind, sec, area) =>
      `在${localizeAreaPhrase(area)}地形中，每 ${sec} 秒恢复 ${value} 点${kind.toLowerCase() === 'mana' ? '法力值' : '生命值'}。`,
  },

  // ---- damage / proc sentences ----
  {
    re: new RegExp(
      `^Deals (\\d+) ${SCHOOL_W} damage every (\\d+) sec to all enemies within an? (\\d+) yard radius of the caster for (\\d+) sec\\.$`,
      'i',
    ),
    zh: (value, school, sec, radius, duration) =>
      `每 ${sec} 秒对施法者周围 ${radius} 码范围内的所有敌人造成 ${value} 点${schoolZh(school)}伤害，持续 ${duration} 秒。`,
  },
  {
    re: new RegExp(`^Deal (\\d+) to (\\d+) ${SCHOOL_W} damage to the target and their nearest ally\\.$`, 'i'),
    zh: (min, max, school) => `对目标及其最近的盟友造成 ${min} 至 ${max} 点${schoolZh(school)}伤害。`,
  },
  {
    re: new RegExp(`^Deals? (\\d+)(?: to (\\d+))? ${SCHOOL_W} damage\\.$`, 'i'),
    zh: (min, max, school) => `造成 ${dmgRange(min, max)} 点${schoolZh(school)}伤害。`,
  },
  {
    re: /^Deals (\d+) times as much damage to (.+?)\.$/i,
    zh: (times, target) => `对${targetPhraseZh(target)}造成的伤害提高至 ${times} 倍。`,
  },
  {
    re: new RegExp(
      `^Deals? (\\d+)(?: to (\\d+))? ${SCHOOL_W} damage to anyone who strikes you with a melee attack\\.$`,
      'i',
    ),
    zh: (min, max, school) => `对任何以近战攻击命中你的敌人造成 ${dmgRange(min, max)} 点${schoolZh(school)}伤害。`,
  },
  {
    re: /^Sends a shadowy bolt at the enemy causing (\d+)(?: to (\d+))? Shadow damage\.$/i,
    zh: (min, max) => `向敌人射出一支暗影箭，造成 ${dmgRange(min, max)} 点暗影伤害。`,
  },
  {
    re: new RegExp(`^Blasts a target for (\\d+)(?: to (\\d+))? ${SCHOOL_W} damage\\.$`, 'i'),
    zh: (min, max, school) => `冲击目标，造成 ${dmgRange(min, max)} 点${schoolZh(school)}伤害。`,
  },
  {
    re: new RegExp(
      `^When struck in combat has a (\\d+)% chance of inflicting (\\d+)(?: to (\\d+))? ${SCHOOL_W} damage to the attacker\\.$`,
      'i',
    ),
    zh: (pct, min, max, school) =>
      `受到攻击时，有 ${pct}% 的几率对攻击者造成 ${dmgRange(min, max)} 点${schoolZh(school)}伤害。`,
  },
  {
    re: new RegExp(
      `^When struck in combat, inflicts (\\d+)(?: to (\\d+))? ${SCHOOL_W} damage to the attacker\\.$`,
      'i',
    ),
    zh: (min, max, school) => `受到攻击时，对攻击者造成 ${dmgRange(min, max)} 点${schoolZh(school)}伤害。`,
  },
  {
    re: /^Poisons target for (\d+) Nature damage every (\d+) sec for (\d+) sec\.$/i,
    zh: (value, sec, duration) => `使目标中毒，每 ${sec} 秒造成 ${value} 点自然伤害，持续 ${duration} 秒。`,
  },
  {
    re: /^Wounds the target causing them to bleed for (\d+) damage over (\d+) sec\.$/i,
    zh: (value, duration) => `撕裂目标，使其在 ${duration} 秒内流血，共造成 ${value} 点伤害。`,
  },
  {
    re: new RegExp(`^Wounds the target for (\\d+)(?: ${SCHOOL_W})? damage\\.$`, 'i'),
    zh: (value, school) => `撕裂目标，造成 ${value} 点${school ? schoolZh(school) : ''}伤害。`,
  },
  {
    re: /^Corrupts the target, causing (\d+) damage over (\d+) sec\.$/i,
    zh: (value, duration) => `腐蚀目标，在 ${duration} 秒内造成 ${value} 点伤害。`,
  },
  {
    re: /^Hurls a fiery ball that causes (\d+)(?: to (\d+))? Fire damage(?: and an additional (\d+) damage over (\d+) sec)?\.$/i,
    zh: (min, max, extra, duration) =>
      `掷出一枚火球，造成 ${dmgRange(min, max)} 点火焰伤害${extra ? `，并在 ${duration} 秒内额外造成 ${extra} 点伤害` : ''}。`,
  },
  {
    re: /^Launches a bolt of frost at the enemy causing (\d+)(?: to (\d+))? Frost damage and slowing movement speed by (\d+)% for (\d+) sec\.$/i,
    zh: (min, max, slow, duration) =>
      `向敌人射出一支寒冰箭，造成 ${dmgRange(min, max)} 点冰霜伤害，并使移动速度降低 ${slow}%，持续 ${duration} 秒。`,
  },
  {
    re: new RegExp(`^Delivers a fatal wound for (\\d+)(?: to (\\d+))? ${SCHOOL_W} damage\\.$`, 'i'),
    zh: (min, max, school) => `造成致命创伤，${dmgRange(min, max)} 点${schoolZh(school)}伤害。`,
  },
  {
    re: new RegExp(`^Deals (\\d+) to (\\d+) ${SCHOOL_W} damage every time you block\\.$`, 'i'),
    zh: (min, max, school) => `每次格挡时造成 ${min} 至 ${max} 点${schoolZh(school)}伤害。`,
  },
  {
    re: new RegExp(`^Deals (\\d+) increased damage to targets below (\\d+)% health\\.$`, 'i'),
    zh: (value, pct) => `对生命值低于 ${pct}% 的目标造成的伤害提高 ${value} 点。`,
  },
  {
    re: /^Restores (\d+)(?: to (\d+))? (Mana|Health), increased by 1% for each 1% of your Health missing\.$/i,
    zh: (min, max, kind) =>
      `恢复 ${dmgRange(min, max)} 点${kind.toLowerCase() === 'mana' ? '法力值' : '生命值'}；你的生命值每缺少 1%，恢复量提高 1%。`,
  },

  // ---- absorbs / restores / stuns ----
  {
    re: /^Absorbs (\d+)(?: to (\d+))? (?:(physical|magical|Fire|Frost|Shadow|Nature|Holy|Arcane|Lightning|Poison)\s+)?damage(?: for (\d+) sec)?\.$/i,
    zh: (min, max, school, duration) => {
      const absorbed = `吸收 ${dmgRange(min, max)} 点${school ? `${schoolZh(school)}伤害` : '伤害'}`;
      return duration ? `在 ${duration} 秒内${absorbed}。` : `${absorbed}。`;
    },
  },
  {
    re: /^Restores (\d+)(?: to (\d+))? (Mana|Health)\.$/i,
    zh: (min, max, kind) =>
      `恢复 ${dmgRange(min, max)} 点${kind.toLowerCase() === 'mana' ? '法力值' : '生命值'}。`,
  },
  {
    re: /^Restores (\d+) (Mana|Health) per (\d+) sec\.$/i,
    zh: (value, kind, sec) =>
      `每 ${sec} 秒恢复 ${value} 点${kind.toLowerCase() === 'mana' ? '法力值' : '生命值'}。`,
  },
  {
    re: /^Restores (\d+) (Mana|Health) every (\d+) sec for (\d+) sec\.$/i,
    zh: (value, kind, sec, duration) =>
      `每 ${sec} 秒恢复 ${value} 点${kind.toLowerCase() === 'mana' ? '法力值' : '生命值'}，持续 ${duration} 秒。`,
  },
  {
    re: /^Restores (\d+) (Mana|Health) over (\d+) sec\.$/i,
    zh: (value, kind, duration) =>
      `在 ${duration} 秒内恢复 ${value} 点${kind.toLowerCase() === 'mana' ? '法力值' : '生命值'}。`,
  },
  {
    re: /^Steals (\d+) life from (?:the )?target enemy\.$/i,
    zh: (value) => `从目标敌人处偷取 ${value} 点生命值。`,
  },
  {
    re: /^Stuns target for (\d+) sec\.$/i,
    zh: (sec) => `使目标昏迷 ${sec} 秒。`,
  },
  {
    re: /^Lasts (\d+) sec\.$/i,
    zh: (sec) => `持续 ${sec} 秒。`,
  },
  {
    re: /^Lasts (\d+) min\.$/i,
    zh: (min) => `持续 ${min} 分钟。`,
  },
  {
    re: /^Stacks up to (\d+) times\.$/i,
    zh: (n) => `最多可叠加 ${n} 层。`,
  },
  {
    re: /^Can be applied up to (\d+) times\.$/i,
    zh: (n) => `最多可施加 ${n} 次。`,
  },
  {
    re: /^This effect cannot occur more than once every (\d+) sec\.$/i,
    zh: (sec) => `该效果每 ${sec} 秒最多触发一次。`,
  },

  // ---- buffs / stats ----
  {
    re: /^\+(\d+) (Attack Power|Spell Power|Spell Damage|Attack Power and Spell Power)\.$/i,
    zh: (value, stat) => `+${value} 点${statWordZh(stat)}。`,
  },
  {
    re: /^Increases Strength by (\d+) while carrying a full inventory\.$/i,
    zh: (value) => `背包满载时，力量提高 ${value} 点。`,
  },
  {
    re: /^Marks your target, increasing your Critical Strike chance against them by (\d+)% for (\d+) sec\.$/i,
    zh: (pct, sec) => `标记目标，使你对目标的暴击几率提高 ${pct}%，持续 ${sec} 秒。`,
  },
  {
    re: /^Increases damage and healing done by magical spells and effects by up to (\d+)(?: for (\d+) sec)?\.$/i,
    zh: (value, sec) =>
      `提高所有法术和魔法效果所造成的伤害和治疗效果，最多 ${value} 点${sec ? `，持续 ${sec} 秒` : ''}。`,
  },
  {
    re: /^Increases damage done by magical spells and effects by up to (\d+)(?: for (\d+) sec)?\.$/i,
    zh: (value, sec) => `提高法术和魔法效果所造成的伤害，最多 ${value} 点${sec ? `，持续 ${sec} 秒` : ''}。`,
  },
  {
    re: /^Increases healing done by up to (\d+) and damage done by up to (\d+) for all magical spells and effects\.$/i,
    zh: (heal, dmg) => `提高所有法术和魔法效果的治疗效果最多 ${heal} 点、伤害效果最多 ${dmg} 点。`,
  },
  {
    re: /^Increases Attack Power by (\d+) for (\d+) sec\.$/i,
    zh: (value, sec) => `使攻击强度提高 ${value} 点，持续 ${sec} 秒。`,
  },
  {
    re: /^Increases Attack Power by (\d+) and melee attack speed by (\d+)% for (\d+) sec\.$/i,
    zh: (ap, speed, sec) => `使攻击强度提高 ${ap} 点，近战攻击速度提高 ${speed}%，持续 ${sec} 秒。`,
  },
  {
    re: /^Increases (Strength|Agility|Stamina|Intellect|Spirit) by (\d+) for (\d+) sec\.$/i,
    zh: (stat, value, sec) => `使${statWordZh(stat)}提高 ${value} 点，持续 ${sec} 秒。`,
  },
  {
    re: /^Increases (?:all )?[Rr]esistances(?: to all schools of magic)? by (\d+) for (\d+) sec\.$/i,
    zh: (value, sec) => `使所有抗性提高 ${value} 点，持续 ${sec} 秒。`,
  },
  {
    re: /^Increases (?:all attributes|all resistances|armor|maximum health|Spirit|Strength) by (\d+) for (\d+) sec\.$/i,
    zh: (value, sec) => `使属性提高 ${value} 点，持续 ${sec} 秒。`,
  },
  {
    re: /^Increases your Critical Strike chance by (\d+)% for (\d+) sec\.$/i,
    zh: (pct, sec) => `使你的暴击几率提高 ${pct}%，持续 ${sec} 秒。`,
  },
  {
    re: /^Increases (?:your )?attack speed by (\d+)% for (\d+) sec\.$/i,
    zh: (pct, sec) => `使你的攻击速度提高 ${pct}%，持续 ${sec} 秒。`,
  },
  {
    re: /^Increases run speed by (\d+)% for (\d+) sec\.$/i,
    zh: (pct, sec) => `使奔跑速度提高 ${pct}%，持续 ${sec} 秒。`,
  },
  {
    re: /^Increases the armor of the target by (-?\d+) for (\d+) sec\.$|^Decrease the armor of the target by (\d+) for (\d+) sec\.$/i,
    zh: (a, b, c, d) => `使目标的护甲降低 ${c ?? a} 点，持续 ${d ?? b} 秒。`,
  },
  {
    re: /^Increases armor by (\d+) for (\d+) sec\.$/i,
    zh: (value, sec) => `使护甲提高 ${value} 点，持续 ${sec} 秒。`,
  },
  {
    re: /^Increases all Resistances by (\d+)\.$/i,
    zh: (value) => `使你的所有抗性提高 ${value} 点。`,
  },
  {
    re: /^Improves your chance to get a Critical Strike with Melee and Ranged attacks by ([\d.]+)%\.$/i,
    zh: (pct) => `使你的近战与远程攻击的暴击几率提高 ${pct}%。`,
  },
  {
    re: /^Improves your chance to hit with ranged weapons by ([\d.]+)%\.$/i,
    zh: (pct) => `使你的远程武器命中率提高 ${pct}%。`,
  },
  {
    re: /^Run speed increased slightly\.$/i,
    zh: () => '移动速度略微提高。',
  },
  {
    re: /^Increases your effective stealth detection level by (\d+)\.$/i,
    zh: (value) => `使你的有效潜行侦测等级提高 ${value} 点。`,
  },
  {
    re: /^Increases your effective stealth level by (\d+)\.$/i,
    zh: (value) => `使你的有效潜行等级提高 ${value} 点。`,
  },
  {
    re: /^Dispels all (.+?) effects\.$/i,
    zh: (list) => `驱散所有${DISPEL_LIST_ZH[list.toLowerCase()] ?? list}效果。`,
  },
  {
    re: /^Gives you a (\d+)% chance to avoid interruption caused by damage while casting (.+)\.$/i,
    zh: (pct, spell) =>
      `施放${CAST_SPELL_ZH[spell.toLowerCase()] ?? spell}时，有 ${pct}% 的几率避免因受到伤害而被打断。`,
  },
  {
    re: /^Reduces the hit chance of (Fear|Charm|Silence|Sleep) effects against you by (\d+)%\.$/i,
    zh: (kind, pct) =>
      `使${({ fear: '恐惧', charm: '魅惑', silence: '沉默', sleep: '睡眠' } as Record<string, string>)[kind.toLowerCase()] ?? kind}效果命中你的几率降低 ${pct}%。`,
  },
  {
    re: /^Increases the damage absorbed by your Mana Shield by (\d+)\.$/i,
    zh: (value) => `使你的法力护盾吸收的伤害提高 ${value} 点。`,
  },
  {
    re: /^Increases the duration of your (Sprint|Repentance)(?: ability)? by (\d+) sec\.$/i,
    zh: (ability, sec) =>
      `使你的${({ sprint: '疾跑', repentance: '忏悔' } as Record<string, string>)[ability.toLowerCase()] ?? ability}持续时间延长 ${sec} 秒。`,
  },
  {
    re: /^Increases the damage done by your Multi-Shot by (\d+)%\.$/i,
    zh: (pct) => `使你的多重射击造成的伤害提高 ${pct}%。`,
  },
  {
    re: /^Increases the speed of your Ghost Wolf ability by (\d+)%\.$/i,
    zh: (pct) => `使你的幽魂之狼技能的速度提高 ${pct}%。`,
  },
  {
    re: /^Hamstring Rage cost reduced by (\d+)\.$/i,
    zh: (value) => `断筋技能消耗的怒气降低 ${value} 点。`,
  },
  {
    re: /^Increases the critical strike chance of your Flash of Light by (\d+)%\.$/i,
    zh: (pct) => `使你的圣光闪现的暴击几率提高 ${pct}%。`,
  },
  {
    re: /^Increases the Holy damage bonus of your Judgement of the Crusader by (\d+)\.$/i,
    zh: (value) => `使你的十字军审判的神圣伤害加成提高 ${value} 点。`,
  },
  {
    re: /^Reduces the Mana cost of all spells by (\d+) for (\d+) sec\.$/i,
    zh: (value, sec) => `使所有法术的法力消耗降低 ${value} 点，持续 ${sec} 秒。`,
  },
  {
    re: /^Reduces damage from falling\.$/i,
    zh: () => '减少坠落伤害。',
  },
  {
    re: /^Allows you to look far into the distance\.$/i,
    zh: () => '使你能够看到很远的地方。',
  },
  {
    re: /^Underwater Breath lasts (\d+)% longer than normal\.$/i,
    zh: (pct) => `水下呼吸时间延长 ${pct}%。`,
  },
  {
    re: /^Increase Rage by (\d+)\.$/i,
    zh: (value) => `获得 ${value} 点怒气。`,
  },
  {
    re: /^Spell Damage received is reduced by (\d+)\.$/i,
    zh: (value) => `受到的法术伤害降低 ${value} 点。`,
  },
  {
    re: /^Increases all threat generated by (\d+)%\.$/i,
    zh: (pct) => `使你的所有威胁值提高 ${pct}%。`,
  },
  {
    re: /^Decreases? all threat generated by (\d+)%\.$/i,
    zh: (pct) => `使你的所有威胁值降低 ${pct}%。`,
  },
  {
    re: /^Returns you to the sanctuary of (.+?)\.$/i,
    zh: (place) =>
      `将你送回${({ 'frostwolf keep': '霜狼要塞', 'dun baldar': '丹巴达尔' } as Record<string, string>)[place.toLowerCase()] ?? place}的圣所。`,
  },
  {
    re: /^Creates a portal, teleporting group members that use it to (.+?)\.$/i,
    zh: (place) =>
      `开启一道传送门，将使用它的队伍成员传送至${({ karazhan: '卡拉赞' } as Record<string, string>)[place.toLowerCase()] ?? place}。`,
  },
  {
    re: /^Increased Feral Combat \+(\d+)\.$/i,
    zh: (value) => `野性战斗技能 +${value}。`,
  },
  {
    re: /^Silences an enemy, preventing it from casting spells for (\d+) sec\.$/i,
    zh: (sec) => `使敌人沉默，使其在 ${sec} 秒内无法施放法术。`,
  },
  {
    re: /^Disarm target's weapon for (\d+) sec\.$/i,
    zh: (sec) => `卸下目标的武器，持续 ${sec} 秒。`,
  },
  {
    re: /^Immune to Disarm\.$/i,
    zh: () => '免疫缴械。',
  },
  {
    re: /^Reduces your fall speed for (\d+) sec\.$/i,
    zh: (sec) => `降低你的坠落速度，持续 ${sec} 秒。`,
  },
  {
    re: /^Punctures target's armor, lowering it by (\d+)\.$/i,
    zh: (value) => `刺穿目标的护甲，使其降低 ${value} 点。`,
  },
  {
    re: /^Increases spell damage and healing by up to (\d+)\.$/i,
    zh: (value) => `提高法术伤害和治疗效果，最多 ${value} 点。`,
  },
  {
    re: /^Increases movement speed while mounted by (\d+)%\.$/i,
    zh: (pct) => `骑乘时的移动速度提高 ${pct}%。`,
  },
  {
    re: /^This effect does not stack with similar effects\.$/i,
    zh: () => '该效果不与同类效果叠加。',
  },
  {
    re: new RegExp(`^Smites an enemy for (\\d+) ${SCHOOL_W} damage\\.$`, 'i'),
    zh: (value, school) => `惩戒敌人，造成 ${value} 点${schoolZh(school)}伤害。`,
  },
  {
    re: /^Damage is tripled against (.+?)\.$/i,
    zh: (target) => `对${targetPhraseZh(target)}造成的伤害提高至 3 倍。`,
  },
  {
    re: /^Grants? (\d+) extra attacks? on your next swing\.$/i,
    zh: (n) => `使你的下次挥击额外获得 ${n} 次攻击。`,
  },
  {
    re: new RegExp(
      `^When struck in combat has a (\\d+)% chance of inflicting (\\d+) ${SCHOOL_W} damage to the attacker and freezing them for (\\d+) sec\\.$`,
      'i',
    ),
    zh: (pct, value, school, sec) =>
      `受到攻击时，有 ${pct}% 的几率对攻击者造成 ${value} 点${schoolZh(school)}伤害并将其冻结 ${sec} 秒。`,
  },
  {
    re: /^When struck in melee combat, has a (\d+)% chance of stealing (\d+) life from target enemy\.$/i,
    zh: (pct, value) => `受到近战攻击时，有 ${pct}% 的几率从目标敌人处偷取 ${value} 点生命值。`,
  },
  {
    re: new RegExp(
      `^When struck in combat has a (\\d+)% chance of dealing (\\d+)(?: to (\\d+))? ${SCHOOL_W} damage to all targets around you\\.$`,
      'i',
    ),
    zh: (pct, min, max, school) =>
      `受到攻击时，有 ${pct}% 的几率对周围所有目标造成 ${dmgRange(min, max)} 点${schoolZh(school)}伤害。`,
  },
  {
    re: /^Reduces the mana cost of your Arcane Shot by (\d+)\.$/i,
    zh: (value) => `使你的奥术射击的法力消耗降低 ${value} 点。`,
  },
  {
    re: /^Grants an additional (\d+) spell damage against (.+?)\.$/i,
    zh: (value, target) => `对${targetPhraseZh(target)}额外获得 ${value} 点法术伤害。`,
  },
];

function translateEffectSentence(sentence: string): string | undefined {
  for (const rule of EFFECT_SENTENCE_RULES) {
    const match = sentence.match(rule.re);
    if (match) return rule.zh(...match.slice(1).map((group) => group ?? ''));
  }
  return undefined;
}

/**
 * Localize a flattened tooltips.json effect description sentence by sentence.
 * Matched sentences become natural Simplified Chinese; unmatched sentences are
 * kept verbatim in English so no effect text is ever dropped or invented.
 */
export function translateEffectDescription(text: string): string {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const sentences = clean.split(/(?<=[.!?])\s+/).filter(Boolean);
  let out = '';
  for (const sentence of sentences) {
    const translated = translateEffectSentence(sentence) ?? sentence;
    if (!out) out = translated;
    else if (/[。！？]$/.test(out) && /^[\u4e00-\u9fff]/.test(translated)) out += translated;
    else out += ` ${translated}`;
  }
  return out.trim();
}

function descriptionWords(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9%]+/g, ' ')
      .trim()
      .split(/\s+/)
      .filter((word) => word.length > 1),
  );
}

/** True when `shortText` is already covered by a fuller tooltip description. */
function descriptionCovers(fullText: string, shortText: string): boolean {
  const short = descriptionWords(shortText);
  const full = descriptionWords(fullText);
  if (short.size === 0) return false;
  let hits = 0;
  for (const word of short) if (full.has(word)) hits++;
  if (hits / short.size >= 0.5) return true;
  if (full.size === 0) return false;
  let reverse = 0;
  for (const word of full) if (short.has(word)) reverse++;
  return reverse / full.size >= 0.5;
}

/**
 * Full effect descriptions for a tooltip: tooltips.items[].e descriptions first
 * (they carry the proc chance/condition), then buffId descriptions that are not
 * already covered, localized with English fallback and exact dedupe.
 */
export function effectDetailsFor(meta: ItemTooltipMeta): string[] {
  const details: string[] = [];
  const seen = new Set<string>();
  const add = (text: string | undefined): void => {
    if (!text) return;
    const localized = translateEffectDescription(text);
    if (!localized || seen.has(localized)) return;
    seen.add(localized);
    details.push(localized);
  };

  const fullDescriptions = meta.effectDescs ?? [];
  for (const text of fullDescriptions) add(text);
  for (const effect of meta.effects ?? []) {
    if (!effect.desc) continue;
    if (fullDescriptions.some((full) => descriptionCovers(full, effect.desc as string))) continue;
    add(effect.desc);
  }
  return details;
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

  // Terrain / biome bonuses (areaStats / areaTypes).
  const areaLines = areaLinesFor(meta);
  if (areaLines.length > 0) tooltip.areaLines = areaLines;

  // Full effect descriptions (tooltips.json spells[].d), localized with English fallback.
  const existingTexts = new Set([...base, ...equip]);
  const effectDetails = effectDetailsFor(meta).filter((line) => !existingTexts.has(line));
  if (effectDetails.length > 0) tooltip.effectDetails = effectDetails;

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

  // ---- class restriction -----------------------------------------------------
  if (Array.isArray(meta.classAllowlist) && meta.classAllowlist.length > 0) {
    const classNames = meta.classAllowlist
      .map((id) => CLASS_NAME_ZH[id])
      .filter(Boolean);
    if (classNames.length > 0) tooltip.classesZh = `职业：${classNames.join('、')}`;
  }

  // ---- source ----------------------------------------------------------------
  if (meta.sourceDetail) tooltip.sourceText = `来源：${meta.sourceDetail}`;
  if (Array.isArray(meta.sourceLines) && meta.sourceLines.length > 0) tooltip.sourceLines = meta.sourceLines;

  return tooltip;
}
