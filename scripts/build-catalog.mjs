#!/usr/bin/env node
/**
 * Build data/items-index.json — a compact, searchable index of the equippable
 * items and enchants in wowsims/forever's database.
 *
 * Source: a wowsims/forever checkout (default .cache/forever-src, override
 * with WOWSIMS_SRC) providing:
 *   assets/database/db.json  — items, enchants, zones, npcs
 *   sim/siml/names.json      — the SIML name table (simlName <-> item id)
 *
 * Usage: node scripts/build-catalog.mjs [--check]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC_DIR = path.resolve(process.env.WOWSIMS_SRC || path.join(ROOT, '.cache', 'forever-src'));
const DB_PATH = path.join(SRC_DIR, 'assets', 'database', 'db.json');
const NAMES_PATH = path.join(SRC_DIR, 'sim', 'siml', 'names.json');
const TOOLTIPS_SOURCE_PATH = path.join(SRC_DIR, 'assets', 'database', 'tooltips.json');
const OUT_PATH = path.join(ROOT, 'data', 'items-index.json');
const TIP_OUT_PATH = path.join(ROOT, 'data', 'item-tooltips.json');
const CACHE_DIR = path.resolve(process.env.WOWSIM_CACHE_DIR || path.join(ROOT, '.cache'));
const ZH_ITEM_NAMES_PATH = path.join(CACHE_DIR, 'zhCN-ItemNames.lua');
const EN_ITEM_NAMES_PATH = path.join(CACHE_DIR, 'enUS-ItemNames.lua');
const OVERRIDES_PATH = path.join(ROOT, 'data', 'zh-cn-overrides.json');
const ZH_SOURCES_PATH = path.join(ROOT, 'data', 'zh-cn-sources.json');
const CHECK = process.argv.includes('--check');

// Stat enum indexes (proto/common.proto) -> [short Chinese label, key].
const STATS = {
  0: ['力量', 'str'],
  1: ['敏捷', 'agi'],
  2: ['耐力', 'sta'],
  3: ['智力', 'int'],
  4: ['治疗', 'healingPower'],
  5: ['法伤', 'spellDamage'],
  6: ['奥伤', 'arcaneDamage'],
  7: ['火伤', 'fireDamage'],
  8: ['冰伤', 'frostDamage'],
  9: ['神圣', 'holyDamage'],
  10: ['自然伤', 'natureDamage'],
  11: ['暗影伤', 'shadowDamage'],
  12: ['法术穿透', 'spellPenetration'],
  13: ['精神', 'spirit'],
  14: ['攻强', 'attackPower'],
  15: ['远程攻强', 'rangedAttackPower'],
  16: ['野性攻强', 'feralAttackPower'],
  17: ['命中', 'hitRating'],
  18: ['暴击', 'critRating'],
  19: ['急速', 'hasteRating'],
  20: ['护甲穿透', 'armorPenetration'],
  21: ['精准', 'expertiseRating'],
  22: ['防御', 'defenseRating'],
  23: ['格挡等级', 'blockRating'],
  24: ['格挡值', 'blockValue'],
  25: ['躲闪', 'dodgeRating'],
  26: ['招架', 'parryRating'],
  27: ['护甲', 'armor'],
  28: ['额外护甲', 'bonusArmor'],
  29: ['生命', 'health'],
  30: ['法力', 'mana'],
  31: ['五回', 'mp5'],
  32: ['奥抗', 'arcaneResistance'],
  33: ['火抗', 'fireResistance'],
  34: ['冰抗', 'frostResistance'],
  35: ['自然抗', 'natureResistance'],
  36: ['暗抗', 'shadowResistance'],
  37: ['物理伤害', 'physicalDamage'],
  38: ['护甲(固定)', 'armorNoMods'],
  39: ['五秒回血', 'hp5'],
};

const ARMOR_TYPES = { 1: '布甲', 2: '皮甲', 3: '锁甲', 4: '板甲' };
const WEAPON_TYPES = { 1: '斧', 2: '匕首', 3: '拳套', 4: '锤', 5: '副手', 6: '长柄', 7: '盾牌', 8: '法杖', 9: '剑' };
const HAND_TYPES = { 1: '主手', 2: '单手', 3: '副手', 4: '双手' };

// ItemType -> the exact gear slots the item fits (same rules as sim/core/itemfit).
const TYPE_SLOTS = {
  1: ['head'],
  2: ['neck'],
  3: ['shoulder'],
  4: ['back'],
  5: ['chest'],
  6: ['wrist'],
  7: ['hands'],
  8: ['waist'],
  9: ['legs'],
  10: ['feet'],
  11: ['finger1', 'finger2'],
  12: ['trinket1', 'trinket2'],
  14: ['ranged'],
};

function itemSlots(item) {
  if (TYPE_SLOTS[item.type]) return TYPE_SLOTS[item.type];
  if (item.type === 13) {
    switch (item.handType) {
      case 1: // MainHand
      case 4: // TwoHand
        return ['main_hand'];
      case 3: // OffHand
        return ['off_hand'];
      case 2: // OneHand
        return ['main_hand', 'off_hand'];
      default:
        return [];
    }
  }
  return [];
}

/** Canonical slot family shown/stored as the item's `slot`. */
function primarySlot(item, slots) {
  if (item.type === 11) return 'finger';
  if (item.type === 12) return 'trinket';
  if (item.type === 13 && slots.length === 0) return 'weapon';
  return slots[0] || 'unknown';
}

function firstScaling(item) {
  const options = item.scalingOptions || {};
  if (options['0']) return options['0'];
  const key = Object.keys(options)[0];
  return key ? options[key] : {};
}

function statsSummary(stats) {
  const parts = [];
  for (const [index, value] of Object.entries(stats || {})) {
    const meta = STATS[index];
    if (!meta || !value) continue;
    parts.push(`${meta[0]}+${value}`);
  }
  return parts.join(' ');
}

/** db.json has a few NPC names with stray trailing spaces or literal \" escapes. */
function normalizeSourceName(name) {
  return String(name ?? '').trim().replace(/\\"/g, '"');
}

/** data/zh-cn-sources.json — committed zhCN dictionary for zones, factions, NPCs and quests. */
function loadZhSourceDictionary() {
  const empty = { zones: {}, factions: {}, npcs: {}, quests: {} };
  if (!fs.existsSync(ZH_SOURCES_PATH)) return empty;
  try {
    const parsed = JSON.parse(fs.readFileSync(ZH_SOURCES_PATH, 'utf8'));
    return {
      zones: parsed.zones || {},
      factions: parsed.factions || {},
      npcs: parsed.npcs || {},
      quests: parsed.quests || {},
    };
  } catch (error) {
    console.warn(`[build-catalog] cannot read ${ZH_SOURCES_PATH}: ${error.message}`);
    return empty;
  }
}

/** zhCN name for an upstream zone/faction/NPC/quest name (undefined when unknown). */
function zhSourceName(dict, name) {
  if (!name) return undefined;
  if (dict?.[name]) return dict[name];
  const normalized = normalizeSourceName(name);
  if (dict?.[normalized]) return dict[normalized];
  const trimmed = String(name).trim();
  if (dict?.[trimmed]) return dict[trimmed];
  return undefined;
}

/** zhCN name with English fallback for newly added upstream entities. */
function localizeSourceName(dict, name) {
  return zhSourceName(dict, name) ?? name;
}

const DROP_OTHER_NAME_ZH = {
  'World Drop': '世界掉落',
  Trash: '小怪',
  'Multiple NPCs': '多名 NPC',
  'Arena Treasure Chest': '竞技场宝箱',
  "Captain's Chest": '船长的箱子',
  'Cache of the Warden': '守望者宝箱',
  'Council of Thorns': '荆棘议会',
  "Del'lynar's Effects": '德尔利纳的遗物',
  'Ravasaur Hunters': '暴掠龙猎人',
  "Sothos and Jarien's Heirlooms": '索索斯与贾里恩的传家宝',
};

function sourceSummary(item, db, zhSources) {
  const sources = Array.isArray(item.sources) ? item.sources : [];
  if (sources.length === 0) return '';
  const first = sources[0] || {};
  if (first.drop) {
    const npc = db.npcs?.[first.drop.npcId];
    const zone = db.zones?.[first.drop.zoneId];
    const where = zone?.name || (npc?.zoneId ? db.zones?.[npc.zoneId]?.name : '') || '';
    const whereZh = where ? localizeSourceName(zhSources?.zones, where) : '';
    return whereZh ? `掉落·${whereZh}` : '掉落';
  }
  if (first.crafted) return '制造';
  if (first.quest) return '任务';
  if (first.soldBy) {
    const npcName = first.soldBy.npcName ? localizeSourceName(zhSources?.npcs, first.soldBy.npcName) : '';
    return npcName ? `商人·${npcName}` : '商人';
  }
  if (first.pvp) return 'PvP';
  if (first.rep) return '声望';
  const kind = Object.keys(first)[0];
  return kind || '';
}

function itemSummary(item, scaling) {
  const parts = [];
  if (item.type === 13) {
    const hand = HAND_TYPES[item.handType] || '';
    const weapon = WEAPON_TYPES[item.weaponType] || '';
    parts.push(`${hand}${weapon}`);
    if (item.weaponSpeed) parts.push(`${item.weaponSpeed}s`);
    if (scaling.unroundedDps) parts.push(`${Math.round(scaling.unroundedDps * 10) / 10}DPS`);
  } else if (item.type === 14) {
    parts.push('远程');
  } else if (item.armorType && ARMOR_TYPES[item.armorType]) {
    parts.push(ARMOR_TYPES[item.armorType]);
  }
  const stats = statsSummary(scaling.stats);
  if (stats) parts.push(stats);
  if (item.setName) parts.push(`套装 ${item.setName}`);
  const effects = (item.itemEffects || []).map((effect) => effect.buffName).filter(Boolean);
  if (effects.length > 0) parts.push(`特效 ${effects[0].replace(/\s*\(\d+\)$/, '')}`);
  return parts.join('·').slice(0, 160);
}

function normalizeStats(stats) {
  const out = {};
  for (const [index, value] of Object.entries(stats || {})) {
    if (!value) continue;
    out[index] = value;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** UnitStats.stats is a numeric array indexed by the Stat enum. */
function normalizeStatArray(stats) {
  const out = {};
  if (!Array.isArray(stats)) return undefined;
  for (let index = 0; index < stats.length; index++) {
    if (stats[index]) out[index] = stats[index];
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

// ---------------------------------------------------------------------------
// Extra tooltip metadata (data/item-tooltips.json)
// ---------------------------------------------------------------------------

/** Strip wowsims' " (12345)" spell-rank suffix from a buff name. */
function stripRankSuffix(name) {
  return String(name || '').replace(/\s*\(\d+\)\s*$/, '').trim();
}

// ---------------------------------------------------------------------------
// tooltips.json spell descriptions (spells[spellId].d)
// `.d` is a list of strings and dynamic token objects, e.g.
//   {"abs":true,"n":{"fx":{"b":105,"c":8,"k":"dmg"}},"p":0}  -> "105"
//   {"abs":true,"n":{"a":[{"fx":{"b":31}},5],"o":"*"},"p":0} -> "155"
// ---------------------------------------------------------------------------

function fmtDescNumber(value, precision) {
  if (!Number.isFinite(value)) return '';
  const p = Number.isFinite(precision) && precision > 0 ? Math.min(6, Math.trunc(precision)) : 0;
  return p === 0 ? String(Math.round(value)) : String(Number(value.toFixed(p)));
}

function evalDescNumber(node) {
  if (typeof node === 'number') return node;
  if (!node || typeof node !== 'object') return NaN;
  if (node.fx && typeof node.fx.b === 'number') return node.fx.b;
  if (Array.isArray(node.a) && typeof node.o === 'string') {
    const left = evalDescNumber(node.a[0]);
    const right = evalDescNumber(node.a[1]);
    if (node.o === '*') return left * right;
    if (node.o === '+') return left + right;
    if (node.o === '-') return left - right;
    if (node.o === '/') return right === 0 ? NaN : left / right;
  }
  return NaN;
}

/** Flatten one `.d` node into plain text; unparseable tokens become '' (never "[object Object]"). */
function evalDescNode(node) {
  if (node === null || node === undefined) return '';
  if (typeof node === 'string') return node;
  if (typeof node === 'number') return fmtDescNumber(node, 0);
  if (typeof node === 'boolean') return '';
  if (Array.isArray(node)) return node.map(evalDescNode).join('');
  if (typeof node !== 'object') return '';
  if (Array.isArray(node.a) && typeof node.o === 'string') {
    const value = evalDescNumber(node);
    return Number.isFinite(value) ? fmtDescNumber(node.abs ? Math.abs(value) : value, node.p) : '';
  }
  if (node.fx && typeof node.fx === 'object' && typeof node.fx.b === 'number') {
    return fmtDescNumber(node.abs ? Math.abs(node.fx.b) : node.fx.b, node.p);
  }
  if (typeof node.n === 'number') return fmtDescNumber(node.abs ? Math.abs(node.n) : node.n, node.p);
  if (node.n !== undefined) {
    const text = evalDescNode(node.n);
    if (text) return text;
  }
  // Class-conditional branches: prefer the generic "then" text, else the "else" text.
  if (node.if !== undefined && node.y !== undefined) return evalDescNode(node.y);
  return '';
}

function renderTooltipDescription(desc) {
  if (desc === null || desc === undefined) return '';
  const parts = Array.isArray(desc) ? desc : [desc];
  return parts
    .map(evalDescNode)
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}

function effectsFromItem(item, spellDescs) {
  const out = [];
  for (const effect of item.itemEffects || []) {
    const rec = {};
    if (typeof effect.buffId === 'number') {
      rec.buffId = effect.buffId;
      const desc = spellDescs?.get(effect.buffId);
      if (desc) rec.desc = desc;
    }
    const clean = stripRankSuffix(effect.buffName);
    if (clean) rec.buffName = clean;
    if (typeof effect.effectDurationMs === 'number' && effect.effectDurationMs > 0) {
      rec.durationMs = effect.effectDurationMs;
    }
    if (effect.proc && typeof effect.proc === 'object') {
      rec.proc = true;
      if (typeof effect.proc.ppm === 'number' && effect.proc.ppm > 0) rec.ppm = effect.proc.ppm;
      if (typeof effect.proc.procChance === 'number' && effect.proc.procChance > 0) {
        rec.chancePct = Math.round(effect.proc.procChance * 1000) / 10;
      }
    }
    if (effect.onUse && typeof effect.onUse === 'object') {
      rec.onUse =
        typeof effect.onUse.cooldownMs === 'number' && effect.onUse.cooldownMs > 0
          ? effect.onUse.cooldownMs
          : true;
    }
    if (Object.keys(rec).length > 0) out.push(rec);
  }
  return out.length > 0 ? out : undefined;
}

/** UnitStats.stats (sparse array by Stat enum) -> compact {"14":30,"15":30}. */
function mobTypeStatsFromScaling(scaling) {
  const out = [];
  for (const entry of scaling?.mobTypeStats || []) {
    const stats = normalizeStatArray(entry?.unitStats?.stats);
    const mobTypes = Array.isArray(entry?.mobTypes) ? entry.mobTypes.filter((t) => t >= 1 && t <= 8) : [];
    if (!stats || mobTypes.length === 0) continue;
    out.push({ mobTypes, stats });
  }
  return out.length > 0 ? out : undefined;
}

/** scalingOptions[0].areaStats -> compact [{areaType, stats}] (zero stats omitted). */
function areaStatsFromScaling(scaling) {
  const out = [];
  for (const entry of scaling?.areaStats || []) {
    const stats = normalizeStatArray(entry?.unitStats?.stats);
    if (!stats || entry?.areaType === undefined) continue;
    out.push({ areaType: entry.areaType, stats });
  }
  return out.length > 0 ? out : undefined;
}

function dropSourceText(drop, npcById, zoneById, zhSources) {
  const npc = drop.npcId !== undefined ? npcById.get(drop.npcId) : undefined;
  const zone =
    (drop.zoneId !== undefined ? zoneById.get(drop.zoneId) : undefined) ??
    (npc?.zoneId !== undefined ? zoneById.get(npc.zoneId) : undefined);
  let name = npc?.name ? localizeSourceName(zhSources?.npcs, npc.name) : '';
  if (!name) {
    if (drop.otherName) name = DROP_OTHER_NAME_ZH[drop.otherName] || String(drop.otherName);
  }
  const zoneName = zone?.name ? localizeSourceName(zhSources?.zones, zone.name) : '';
  if (zoneName && name) return `${zoneName} · ${name}`;
  return zoneName || name || '掉落';
}

/** "黑石塔 · 比斯巨兽" / "商人 · 莫克瓦尔" / "制造" / "任务" ... */
function sourceDetailFor(item, npcById, zoneById, zhSources) {
  const details = [];
  const add = (text) => {
    if (text && !details.includes(text)) details.push(text);
  };
  for (const source of item.sources || []) {
    if (source.drop) add(dropSourceText(source.drop, npcById, zoneById, zhSources));
    else if (source.crafted) add('制造');
    else if (source.quest) add('任务');
    else if (source.soldBy) {
      add(source.soldBy.npcName ? `商人 · ${localizeSourceName(zhSources?.npcs, source.soldBy.npcName)}` : '商人');
    }
    else if (source.pvp) add('PvP');
    else if (source.rep) add('声望');
  }
  return details.length > 0 ? details.slice(0, 3).join(' / ') : undefined;
}

const PROFESSION_ZH = {
  1: '炼金术',
  2: '锻造',
  3: '附魔',
  4: '工程学',
  5: '草药学',
  6: '铭文',
  8: '制皮',
  9: '采矿',
  10: '剥皮',
  11: '裁缝',
};

const REP_LEVEL_ZH = {
  4: '中立',
  5: '友善',
  6: '尊敬',
  7: '崇敬',
  8: '崇拜',
};

const FACTION_ZH = {
  1: '联盟',
  2: '部落',
};

const DIFFICULTY_ZH = {
  1: '地下城',
  2: '团队副本',
};

/** Rich per-source lines for tooltip display (drop + dungeon/raid tag, full quest name/id/zone/faction, craft profession, rep level, vendor city/faction). */
function sourceLinesFor(item, npcById, zoneById, factionById, zhSources) {
  const lines = [];
  const add = (text) => {
    if (text && !lines.includes(text)) lines.push(text);
  };
  for (const source of item.sources || []) {
    if (source.drop) {
      const base = dropSourceText(source.drop, npcById, zoneById, zhSources);
      const diff = DIFFICULTY_ZH[source.drop.difficulty];
      add(diff ? `掉落：${base}（${diff}）` : `掉落：${base}`);
    } else if (source.quest) {
      const q = source.quest;
      const meta = [];
      if (FACTION_ZH[q.faction]) meta.push(FACTION_ZH[q.faction]);
      const zoneRaw = q.zoneId !== undefined ? zoneById.get(q.zoneId)?.name : undefined;
      const zone = zoneRaw ? localizeSourceName(zhSources?.zones, zoneRaw) : undefined;
      if (zone) meta.push(zone);
      const title = q.name ? localizeSourceName(zhSources?.quests, q.name) : '任务';
      const idTag = typeof q.id === 'number' && q.id > 0 ? ` #${q.id}` : '';
      const suffix = meta.length > 0 ? `（${meta.join(' · ')}）` : '';
      add(`任务：${title}${idTag}${suffix}`);
    } else if (source.crafted) {
      const prof = PROFESSION_ZH[source.crafted.profession];
      add(prof ? `制造（${prof}）` : '制造');
    } else if (source.soldBy) {
      const s = source.soldBy;
      const meta = [];
      if (FACTION_ZH[s.faction]) meta.push(FACTION_ZH[s.faction]);
      const zoneRaw = s.zoneId !== undefined ? zoneById.get(s.zoneId)?.name : undefined;
      const zone = zoneRaw ? localizeSourceName(zhSources?.zones, zoneRaw) : undefined;
      if (zone) meta.push(zone);
      const npc = s.npcName ? localizeSourceName(zhSources?.npcs, s.npcName) : '商人';
      const suffix = meta.length > 0 ? `（${meta.join(' · ')}）` : '';
      add(`商人：${npc}${suffix}`);
    } else if (source.rep) {
      const r = source.rep;
      const factionRaw = r.repFactionId !== undefined ? factionById.get(r.repFactionId)?.name : undefined;
      const faction = factionRaw ? localizeSourceName(zhSources?.factions, factionRaw) : undefined;
      const level = REP_LEVEL_ZH[r.repLevel];
      if (faction && level) add(`声望：${faction}（${level}）`);
      else if (faction) add(`声望：${faction}`);
      else if (level) add(`声望（${level}）`);
      else add('声望');
    } else if (source.pvp) {
      add('PvP 奖励');
    }
  }
  return lines.length > 0 ? lines.slice(0, 4) : undefined;
}

/**
 * Extra tooltip metadata not already stored in data/items-index.json.
 * Kept compact: only fields that exist on the item are written.
 */
function tooltipMetaFor(item, scaling, dbMaps, setSizes, spellDescs, tooltipSpellIdsByItem, zhSources) {
  const meta = {};
  if (typeof item.reqLvl === 'number' && item.reqLvl > 0) meta.reqLvl = item.reqLvl;
  if (Array.isArray(item.classAllowlist)) {
    const allowed = [...new Set(item.classAllowlist.filter((c) => Number.isInteger(c) && c > 0))].sort((a, b) => a - b);
    if (allowed.length > 0) meta.classAllowlist = allowed;
  }
  if (item.bindType === 1 || item.bindType === 2 || item.bindType === 3) meta.bindType = item.bindType;
  if (item.armorType) meta.armorType = item.armorType;
  if (item.weaponType) meta.weaponType = item.weaponType;
  if (item.handType) meta.handType = item.handType;
  if (item.rangedWeaponType) meta.rangedWeaponType = item.rangedWeaponType;
  if (item.weaponSpeed) meta.weaponSpeed = item.weaponSpeed;
  if (typeof scaling.weaponDamageMin === 'number' && typeof scaling.weaponDamageMax === 'number') {
    meta.dmgMin = Math.round(scaling.weaponDamageMin);
    meta.dmgMax = Math.round(scaling.weaponDamageMax);
  }
  if (typeof scaling.unroundedDps === 'number') meta.dps = Math.round(scaling.unroundedDps * 10) / 10;
  if (item.setName) meta.setName = item.setName;
  if (item.setId !== undefined) {
    meta.setId = item.setId;
    const total = setSizes.get(item.setId);
    if (typeof total === 'number' && total > 0) meta.setTotal = total;
  }
  // Terrain / biome bonuses (AreaType enum: 1 Forest and Grassland … 17 Winter).
  if (Array.isArray(item.areaTypes)) {
    const areaTypes = item.areaTypes.filter((type) => Number.isInteger(type) && type > 0);
    if (areaTypes.length > 0) meta.areaTypes = areaTypes;
  }
  const areaStats = areaStatsFromScaling(scaling);
  if (areaStats) meta.areaStats = areaStats;
  const effects = effectsFromItem(item, spellDescs);
  if (effects) meta.effects = effects;
  // Full tooltip descriptions from tooltips.items[id].e that aren't already on effects[].desc.
  const effectDescTexts = new Set((effects || []).map((effect) => effect.desc).filter(Boolean));
  const effectDescs = [];
  for (const spellId of tooltipSpellIdsByItem?.get(item.id) || []) {
    const text = spellDescs?.get(spellId);
    if (!text || effectDescTexts.has(text)) continue;
    effectDescTexts.add(text);
    effectDescs.push(text);
  }
  if (effectDescs.length > 0) meta.effectDescs = effectDescs;
  const mobTypeStats = mobTypeStatsFromScaling(scaling);
  if (mobTypeStats) meta.mobTypeStats = mobTypeStats;
  const sourceDetail = sourceDetailFor(item, dbMaps.npcById, dbMaps.zoneById, zhSources);
  if (sourceDetail) meta.sourceDetail = sourceDetail;
  const sourceLines = sourceLinesFor(item, dbMaps.npcById, dbMaps.zoneById, dbMaps.factionById, zhSources);
  if (sourceLines) meta.sourceLines = sourceLines;
  // Single-faction source (quest / vendor): Faction enum 1 = Alliance, 2 = Horde.
  const factions = new Set();
  for (const source of item.sources || []) {
    if (source.quest && (source.quest.faction === 1 || source.quest.faction === 2)) factions.add(source.quest.faction);
    if (source.soldBy && (source.soldBy.faction === 1 || source.soldBy.faction === 2)) factions.add(source.soldBy.faction);
  }
  if (factions.size === 1) meta.faction = [...factions][0];
  return meta;
}

/** When .cache/forever-src is unavailable, `--check` validates the committed data is consistent. */
function offlineCheck() {
  if (!fs.existsSync(OUT_PATH)) {
    console.error('[build-catalog] missing data/items-index.json; run node scripts/build-catalog.mjs with .cache/forever-src present');
    process.exit(1);
  }
  if (!fs.existsSync(TIP_OUT_PATH)) {
    console.error('[build-catalog] missing data/item-tooltips.json; run node scripts/build-catalog.mjs with .cache/forever-src present');
    process.exit(1);
  }
  let index;
  let tips;
  try {
    index = JSON.parse(fs.readFileSync(OUT_PATH, 'utf8'));
    tips = JSON.parse(fs.readFileSync(TIP_OUT_PATH, 'utf8'));
  } catch (error) {
    console.error(`[build-catalog] cannot parse committed catalog data: ${error.message}`);
    process.exit(1);
  }
  const items = Array.isArray(index.items) ? index.items : [];
  const tipItems = tips.items && typeof tips.items === 'object' ? tips.items : {};
  const missing = items.filter((item) => !Object.prototype.hasOwnProperty.call(tipItems, String(item.id)));
  if (items.length === 0 || missing.length > 0) {
    console.error(
      `[build-catalog] data/item-tooltips.json is out of date (${missing.length} of ${items.length} items missing); run node scripts/build-catalog.mjs with .cache/forever-src present`,
    );
    process.exit(1);
  }
  console.log(
    `[build-catalog] up to date (offline check): ${items.length} items, ${index.enchants?.length ?? 0} enchants, ${items.length - missing.length} tooltip entries`,
  );
}

// ---------------------------------------------------------------------------
// Simplified Chinese (zhCN) names
// ---------------------------------------------------------------------------

function unescapeLua(value) {
  return value
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, '\\');
}

/** Parse LibItemNames `[id] = "name"` tables (.cache/zhCN-ItemNames.lua). */
function readLuaIdMap(filePath) {
  const map = new Map();
  if (!fs.existsSync(filePath)) return map;
  const text = fs.readFileSync(filePath, 'utf8');
  const re = /\[(\d+)\]\s*=\s*"((?:[^"\\]|\\.)*)"/g;
  let match;
  while ((match = re.exec(text))) map.set(Number(match[1]), unescapeLua(match[2]));
  return map;
}

/** Lowercase, strip apostrophes/punctuation: "Wyr'raendor, ..." -> "wyrraendor ...". */
function zhKey(value) {
  return value.toLowerCase().replace(/['’`]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
}

function readPreviousCatalog() {
  const items = new Map();
  const enchants = new Map();
  if (!fs.existsSync(OUT_PATH)) return { items, enchants };
  try {
    const previous = JSON.parse(fs.readFileSync(OUT_PATH, 'utf8'));
    for (const item of previous.items || []) if (item.nameZh) items.set(item.id, item.nameZh);
    for (const enchant of previous.enchants || []) if (enchant.nameZh) enchants.set(enchant.simlName, enchant.nameZh);
  } catch (error) {
    console.warn(`[build-catalog] cannot read existing ${OUT_PATH}: ${error.message}`);
  }
  return { items, enchants };
}

/**
 * Chinese name sources, highest priority first:
 *   1. data/zh-cn-overrides.json  committed dictionary (original translations for WoW Forever
 *                                 custom items, all enchants and curated names) — MIT-clean
 *   2. .cache/zhCN-ItemNames.lua  official Blizzard DB2 zhCN names, by item id
 *   3. .cache/enUS-ItemNames.lua  official Blizzard DB2 English names, matched by name
 *   4. nameZh from the previous data/items-index.json (fallback on checkouts without .cache)
 * The .lua caches are optional; the committed overrides + previous index keep `--check` working without them.
 * No third-party (non-official) localization packs are read.
 */
function loadZhSources(previous) {
  const overrides = fs.existsSync(OVERRIDES_PATH)
    ? JSON.parse(fs.readFileSync(OVERRIDES_PATH, 'utf8'))
    : { items: {}, enchants: {} };
  const zhById = readLuaIdMap(ZH_ITEM_NAMES_PATH);
  const enById = readLuaIdMap(EN_ITEM_NAMES_PATH);
  const enToZh = new Map();
  for (const [id, en] of enById) {
    const zh = zhById.get(id);
    if (zh) enToZh.set(zhKey(en), zh);
  }
  return {
    overrideItems: overrides.items || {},
    overrideEnchants: overrides.enchants || {},
    zhById,
    enToZh,
    previousItems: previous.items,
    previousEnchants: previous.enchants,
  };
}

function resolveItemNameZh(item, zh) {
  const curated = zh.overrideItems[item.name];
  if (curated) return curated;
  const byId = zh.zhById.get(item.id);
  if (byId) return byId;
  const key = zhKey(item.name);
  const byEnName = zh.enToZh.get(key);
  if (byEnName) return byEnName;
  return zh.previousItems.get(item.id);
}

function resolveEnchantNameZh(simlName, enchantName, zh) {
  const override = zh.overrideEnchants[simlName];
  if (override) return override;
  const previous = zh.previousEnchants.get(simlName);
  if (previous) return previous;
  const key = zhKey(enchantName || simlName);
  return zh.enToZh.get(key);
}

function main() {
  if (!fs.existsSync(DB_PATH) || !fs.existsSync(NAMES_PATH)) {
    if (CHECK) {
      offlineCheck();
      return;
    }
    const missingPath = !fs.existsSync(DB_PATH) ? DB_PATH : NAMES_PATH;
    console.error(
      `[build-catalog] missing ${missingPath}. Clone wowsims/forever into .cache/forever-src or set WOWSIMS_SRC.`,
    );
    process.exit(1);
  }

  const db = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
  const names = JSON.parse(fs.readFileSync(NAMES_PATH, 'utf8'));
  const zh = loadZhSources(readPreviousCatalog());
  const zhSources = loadZhSourceDictionary();
  const missingZh = [];

  // wowsims/forever tooltips.json (MIT): set sizes, spell descriptions and per-item effect spells.
  const setSizes = new Map();
  const spellDescs = new Map();
  const tooltipSpellIdsByItem = new Map();
  if (fs.existsSync(TOOLTIPS_SOURCE_PATH)) {
    try {
      const tooltips = JSON.parse(fs.readFileSync(TOOLTIPS_SOURCE_PATH, 'utf8'));
      for (const [id, set] of Object.entries(tooltips.sets || {})) {
        if (Array.isArray(set?.p)) setSizes.set(Number(id), set.p.length);
      }
      for (const [id, spell] of Object.entries(tooltips.spells || {})) {
        if (!spell || spell.d === undefined) continue;
        const text = renderTooltipDescription(spell.d);
        if (text) spellDescs.set(Number(id), text);
      }
      for (const [id, entry] of Object.entries(tooltips.items || {})) {
        if (!Array.isArray(entry?.e)) continue;
        const spellIds = [];
        for (const effect of entry.e) {
          const spellId = Array.isArray(effect) ? effect[1] : undefined;
          if (typeof spellId === 'number') spellIds.push(spellId);
        }
        if (spellIds.length > 0) tooltipSpellIdsByItem.set(Number(id), spellIds);
      }
    } catch (error) {
      console.warn(`[build-catalog] cannot read ${TOOLTIPS_SOURCE_PATH}: ${error.message}`);
    }
  }
  const dbMaps = {
    npcById: new Map((Array.isArray(db.npcs) ? db.npcs : []).map((npc) => [npc.id, npc])),
    zoneById: new Map((Array.isArray(db.zones) ? db.zones : []).map((zone) => [zone.id, zone])),
    factionById: new Map((Array.isArray(db.factions) ? db.factions : []).map((faction) => [faction.id, faction])),
  };

  const simlNameById = new Map();
  for (const [simlName, id] of Object.entries(names.items || {})) {
    simlNameById.set(id, simlName);
  }

  const items = [];
  const tooltipMetaById = new Map();
  for (const item of db.items || []) {
    if (!(item.type >= 1 && item.type <= 14)) continue;
    const simlName = simlNameById.get(item.id);
    const scaling = firstScaling(item);
    const slots = itemSlots(item);
    const stats = normalizeStats(scaling.stats);
    const nameZh = resolveItemNameZh(item, zh);
    if (!nameZh) missingZh.push(`item ${item.id}: ${item.name}`);
    const record = {
      id: item.id,
      name: item.name,
      nameZh: nameZh || item.name,
      simlName: simlName || null,
      slot: primarySlot(item, slots),
      ilvl: scaling.ilvl || item.reqLvl || 0,
      quality: item.quality || 0,
      statsSummary: itemSummary(item, scaling),
      source: sourceSummary(item, db, zhSources),
    };
    // Only store `slots` when the item fits more (or other) slots than `slot` names.
    if (slots.length !== 1 || slots[0] !== record.slot) record.slots = slots;
    if (stats) record.stats = stats;
    items.push(record);
    tooltipMetaById.set(
      item.id,
      tooltipMetaFor(item, scaling, dbMaps, setSizes, spellDescs, tooltipSpellIdsByItem, zhSources),
    );
  }
  items.sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id);
  // Tooltip entries follow the same order as items-index.json (sorted by English name).
  const tooltipEntries = items.map((item) => [item.id, tooltipMetaById.get(item.id) || {}]);

  const enchantDbByEffect = new Map();
  for (const enchant of db.enchants || []) {
    if (!enchantDbByEffect.has(enchant.effectId)) enchantDbByEffect.set(enchant.effectId, enchant);
  }

  const enchants = [];
  for (const [simlName, meta] of Object.entries(names.enchants || {})) {
    const effectId = meta.effectId;
    const enchant = enchantDbByEffect.get(effectId);
    const unitStats = normalizeStatArray(enchant?.unitStats?.stats);
    const summaryParts = [];
    if (unitStats) summaryParts.push(statsSummary(unitStats));
    const effects = (enchant?.enchantEffects || []).map((effect) => effect.buffName).filter(Boolean);
    if (effects.length > 0) summaryParts.push(`特效 ${effects[0].replace(/\s*\(\d+\)$/, '')}`);
    const enchantName = enchant?.name || simlName;
    const nameZh = resolveEnchantNameZh(simlName, enchantName, zh);
    if (!nameZh) missingZh.push(`enchant ${simlName}: ${enchantName}`);
    const record = {
      id: effectId,
      name: enchantName,
      nameZh: nameZh || enchantName,
      simlName,
      slots: Array.isArray(meta.slots) ? meta.slots : [],
      statsSummary: summaryParts.filter(Boolean).join('·').slice(0, 140),
    };
    if (unitStats) record.stats = unitStats;
    enchants.push(record);
  }
  enchants.sort((a, b) => a.simlName.localeCompare(b.simlName));

  if (missingZh.length > 0) {
    console.error(
      `[build-catalog] ${missingZh.length} item/enchant names have no Chinese nameZh; add them to data/zh-cn-overrides.json:`,
    );
    for (const line of missingZh.slice(0, 25)) console.error(`  ${line}`);
    process.exit(1);
  }

  const output = {
    version: 1,
    source: 'wowsims/forever assets/database/db.json + sim/siml/names.json',
    counts: { items: items.length, enchants: enchants.length },
    items,
    enchants,
  };

  // One record per line keeps the file compact and diff-friendly.
  const lines = [
    '{',
    `  "version": ${output.version},`,
    `  "source": ${JSON.stringify(output.source)},`,
    `  "counts": ${JSON.stringify(output.counts)},`,
    '  "items": [',
    items.map((item) => `    ${JSON.stringify(item)}`).join(',\n'),
    '  ],',
    '  "enchants": [',
    enchants.map((enchant) => `    ${JSON.stringify(enchant)}`).join(',\n'),
    '  ]',
    '}',
    '',
  ];
  const text = lines.join('\n');

  const tipLines = [
    '{',
    '  "version": 1,',
    `  "source": ${JSON.stringify('wowsims/forever assets/database/db.json + tooltips.json')},`,
    `  "counts": ${JSON.stringify({ items: tooltipEntries.length })},`,
    '  "items": {',
    tooltipEntries.map(([id, meta]) => `    ${JSON.stringify(String(id))}: ${JSON.stringify(meta)}`).join(',\n'),
    '  }',
    '}',
    '',
  ];
  const tipText = tipLines.join('\n');

  if (CHECK) {
    const current = fs.existsSync(OUT_PATH) ? fs.readFileSync(OUT_PATH, 'utf8') : '';
    if (current !== text) {
      console.error('[build-catalog] data/items-index.json is out of date; run node scripts/build-catalog.mjs');
      process.exit(1);
    }
    const currentTips = fs.existsSync(TIP_OUT_PATH) ? fs.readFileSync(TIP_OUT_PATH, 'utf8') : '';
    if (currentTips !== tipText) {
      console.error('[build-catalog] data/item-tooltips.json is out of date; run node scripts/build-catalog.mjs');
      process.exit(1);
    }
    console.log(
      `[build-catalog] up to date: ${items.length} items, ${enchants.length} enchants, ${tooltipEntries.length} tooltip entries`,
    );
    return;
  }

  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  fs.writeFileSync(OUT_PATH, text, 'utf8');
  const kb = (Buffer.byteLength(text, 'utf8') / 1024).toFixed(0);
  console.log(`[build-catalog] wrote ${path.relative(ROOT, OUT_PATH)}: ${items.length} items, ${enchants.length} enchants, ${kb} KB`);
  fs.writeFileSync(TIP_OUT_PATH, tipText, 'utf8');
  const tipKb = (Buffer.byteLength(tipText, 'utf8') / 1024).toFixed(0);
  console.log(
    `[build-catalog] wrote ${path.relative(ROOT, TIP_OUT_PATH)}: ${tooltipEntries.length} entries, ${tipKb} KB`,
  );
}

main();
