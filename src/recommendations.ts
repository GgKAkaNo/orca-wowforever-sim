/**
 * Spec-aware P1 gear recommendations for the Orca sidebar picker.
 *
 * When a user opens a slot picker with an empty query, listing raw ilvl-92
 * Naxx / wrong-class items is noisy and unhelpful. This module filters the
 * committed catalog + tooltip metadata for P1-eligible, faction-appropriate,
 * usable items and ranks them with spec EP weights plus curated WoW Forever
 * boosts so the top picks immediately show realistic BiS / near-BiS options.
 */
import { expandSlotFilter, itemSlots, loadCatalog, type CatalogItem } from './catalog.js';
import { findItemTooltipMeta, type ItemTooltipMeta } from './item-tooltip.js';

export interface RecommendSlotInput {
  slot: string;
  spec?: string;
  race?: string;
  currentItemId?: number;
  currentItem?: string;
  limit?: number;
}

export interface RecommendedItem extends CatalogItem {
  /** Compact UI tag: 当前 / 推荐 / 次毕业 / 备选 */
  tag?: string;
  isCurrent?: boolean;
  score?: number;
  sourceDetail?: string;
}

export interface RecommendSlotResult {
  slot: string;
  spec: string;
  mode: 'recommended';
  heading: string;
  items: RecommendedItem[];
}

const HORDE_RACES = new Set(['orc', 'undead', 'tauren', 'troll', 'blood_elf']);
const ALLIANCE_RACES = new Set(['human', 'dwarf', 'night_elf', 'gnome']);

const ALLIANCE_ONLY_RE =
  /\b(grand_marshal|field_marshal|marshal|commander|lieutenant_commander|knight_captain|knight_lieutenant|sergeant_major|master_sergeant|alliance|stormwind|ironforge|darnassus)\b/i;
const HORDE_ONLY_RE =
  /\b(high_warlord|warlord|general|lieutenant_general|champion|centurion|legionnaire|blood_guard|stone_guard|first_sergeant|horde|orgrimmar|undercity|thunder_bluff)\b/i;

/** Class-specific set/item name tokens we should exclude for other classes. */
const WRONG_CLASS_SETS_FOR_PALADIN =
  /Bonescythe|Dreadnaught|Cryptstalker|Earthshatterer|Dreamwalker|Frostfire|Plagueheart|Faith|Bloodfang|Dragonstalker|Nemesis|Netherwind|Stormrage|Ten Storms|Transcendence|Wrath|Darkmantle|Shadowcraft|Beaststalker|Beastmaster|Wildheart|Feralheart|Magister|Sorcerer|Devout|Virtuous|Dreadmist|Deathmist|Elements|Five Thunders|Heroism|Valor/i;

const WRONG_CLASS_SETS_FOR_WARRIOR =
  /Bonescythe|Cryptstalker|Earthshatterer|Dreamwalker|Frostfire|Plagueheart|Faith|Redemption|Judgement|Lawbringer|Soulforge|Lightforge|Justice|Bloodfang|Dragonstalker|Nemesis|Netherwind|Stormrage|Ten Storms|Transcendence|Beaststalker|Beastmaster|Wildheart|Feralheart|Magister|Sorcerer|Devout|Virtuous|Dreadmist|Deathmist|Elements|Five Thunders/i;

/** Exclude later-phase raids so P1 recommendations stay realistic. */
const FUTURE_RAID_RE = /Blackwing Lair|Ahn'Qiraj|Naxxramas/i;

/**
 * Curated WoW Forever P1 BiS / near-BiS bonuses so well-known raid, PvP, and
 * dungeon proc items (whose power isn't captured by raw stats alone) surface
 * cleanly right at the top of each slot.
 */
const CURATED_BONUS: Record<string, Record<number, number>> = {
  retribution_paladin: {
    // 2H Weapons (matches real 25k-iter sims on Unsealed Wrath)
    278217: 90, // 腐裂者维兰多 (P1 BiS)
    278678: 75, // 德拉祖尔，帝国收割者
    272682: 72, // 首席高战神的毁灭者 (P1 R14 法伤锤)
    280206: 70, // 深渊行者巨锤
    272604: 66, // 首席高战神的大剑 (P1 R14 物理)
    19169: 60, // 夜幕
    278614: 55, // 地脉之刺
    278427: 50, // 世界脊槌
    278661: 48, // 魔力卡利巴
    13348: 44, // 斩魔者
    12592: 44, // 沙赫拉姆黑剑
    12583: 42, // 黑手魔锯
    12969: 40, // 横扫重锤
    647: 45, // 命运
    // Chests
    226973: 40, // 魂铸胸甲
    252484: 45, // 木喉外套
    278452: 50, // 负重战甲
    16549: 55, // 督军的龙皮锁甲
    16504: 38, // 军团士兵的龙皮胸甲
    11726: 35, // 野蛮角斗士链甲
    278509: 42, // 无光天空外衣
    278314: 42, // 黑暗长者之链
    // Trinkets & Librams
    22321: 60, // 维姆萨拉克之心
    13965: 45, // 黑手饰物
    11815: 55, // 正义之手
    12930: 42, // 石楠之环
    272437: 48, // 自适应战斗助手
    23203: 60, // 热情圣契
  },
  dps_warrior: {
    // Trinkets & Pre-BiS / P1 BiS staples
    11815: 65, // 正义之手
    22321: 60, // 维姆萨拉克之心
    13965: 50, // 黑手饰物
    12640: 45, // 狮心头盔
    15063: 35, // 魔暴龙皮手套
    15062: 35, // 魔暴龙皮护腿
    252484: 40, // 木喉外套
    278452: 55, // 负重战甲
    17068: 55, // 死亡召唤者
    278218: 50, // 沉思
    22384: 45, // 说服者
    871: 30, // 风暴战斧
  },
};

function factionOf(race?: string): 'horde' | 'alliance' | 'any' {
  const key = (race ?? '').trim().toLowerCase();
  if (HORDE_RACES.has(key)) return 'horde';
  if (ALLIANCE_RACES.has(key)) return 'alliance';
  return 'any';
}

function statMap(item: CatalogItem): Record<string, number> {
  return item.stats ?? {};
}

function isWrongFaction(item: CatalogItem, faction: 'horde' | 'alliance' | 'any'): boolean {
  if (faction === 'any') return false;
  const hay = `${item.simlName ?? ''} ${item.name}`;
  if (faction === 'horde') return ALLIANCE_ONLY_RE.test(hay);
  return HORDE_ONLY_RE.test(hay);
}

function isEligibleForSpec(
  item: CatalogItem,
  meta: ItemTooltipMeta,
  slot: string,
  spec: string,
  currentMeta: ItemTooltipMeta | null,
): boolean {
  if (!item.simlName) return false;
  if (item.quality < 2) return false;
  // Exclude future-phase Naxx / AQ40 / BWL / Atiesh items so P1 recommendations stay realistic.
  if (item.ilvl > 75 || item.ilvl < 45) return false;
  if (meta.sourceDetail && FUTURE_RAID_RE.test(meta.sourceDetail)) return false;
  // Exclude obvious zero-stat quest/placeholder duplicates unless they have effects/weapons.
  if (!item.stats && !meta.weaponSpeed && (!meta.effects || meta.effects.length === 0)) return false;

  const isPaladinRet = spec === 'retribution_paladin';
  const isWarriorDps = spec === 'dps_warrior';

  if (isPaladinRet || isWarriorDps) {
    // Exclude cloth armor and pure healing gear with no offensive value.
    if (meta.armorType === 1) return false;
    const s = statMap(item);
    const hasOffense =
      (s['0'] ?? 0) > 0 ||
      (s['1'] ?? 0) > 0 ||
      (s['14'] ?? 0) > 0 ||
      (s['17'] ?? 0) > 0 ||
      (s['18'] ?? 0) > 0 ||
      (s['19'] ?? 0) > 0 ||
      (s['21'] ?? 0) > 0 ||
      (isPaladinRet && ((s['5'] ?? 0) > 0 || (s['9'] ?? 0) > 0)) ||
      Boolean(meta.weaponSpeed) ||
      Boolean(meta.effects && meta.effects.length > 0);
    if (!hasOffense) return false;
  }

  if (meta.setName) {
    if (isPaladinRet && WRONG_CLASS_SETS_FOR_PALADIN.test(meta.setName)) return false;
    if (isWarriorDps && WRONG_CLASS_SETS_FOR_WARRIOR.test(meta.setName)) return false;
  }

  if (slot === 'main_hand' || slot === 'off_hand') {
    if (isPaladinRet && slot === 'main_hand') {
      // Ret Paladin uses 2-handed axes/maces/swords/polearms (not staves/daggers/shields/OH).
      if (meta.handType !== 4) return false;
      if (meta.weaponType === 8 || meta.weaponType === 2 || meta.weaponType === 5 || meta.weaponType === 7) {
        return false;
      }
    }
    if (isWarriorDps) {
      if (slot === 'off_hand') {
        if (meta.handType === 4 || meta.weaponType === 7 || meta.weaponType === 5 || meta.weaponType === 8) {
          return false;
        }
      } else if (slot === 'main_hand') {
        // Match the user's current weapon style (2H vs dual-wield).
        const wants2H = currentMeta?.handType === 4;
        if (wants2H && (meta.handType !== 4 || meta.weaponType === 8)) return false;
        if (!wants2H && (meta.handType === 4 || meta.weaponType === 7 || meta.weaponType === 5 || meta.weaponType === 8)) {
          return false;
        }
      }
    }
  }

  if (slot === 'ranged') {
    if (isPaladinRet && meta.rangedWeaponType !== 7) return false; // 圣契 only
    if (isWarriorDps && meta.rangedWeaponType !== undefined && ![1, 2, 3, 4].includes(meta.rangedWeaponType)) {
      return false;
    }
  }

  return true;
}

function scoreItem(item: CatalogItem, meta: ItemTooltipMeta, slot: string, spec: string): number {
  const s = statMap(item);
  const curated = CURATED_BONUS[spec]?.[item.id] ?? 0;

  let score = 0;
  if (spec === 'retribution_paladin') {
    score =
      (s['0'] ?? 0) * 2.2 +
      (s['1'] ?? 0) * 1.2 +
      (s['3'] ?? 0) * 0.45 +
      (s['14'] ?? 0) * 1.0 +
      (s['5'] ?? 0) * 1.35 +
      (s['9'] ?? 0) * 1.55 +
      (s['17'] ?? 0) * 2.2 +
      (s['18'] ?? 0) * 2.4 +
      (s['19'] ?? 0) * 2.0 +
      (s['21'] ?? 0) * 2.1 +
      (s['31'] ?? 0) * 0.4;

    if (slot === 'main_hand' && meta.dps) {
      score += (meta.dps - 45) * 11 + ((meta.weaponSpeed ?? 3.0) - 3.0) * 55;
    }
    if (meta.armorType === 4) score += 4;
  } else if (spec === 'dps_warrior') {
    score =
      (s['0'] ?? 0) * 2.2 +
      (s['1'] ?? 0) * 1.7 +
      (s['14'] ?? 0) * 1.0 +
      (s['17'] ?? 0) * 2.1 +
      (s['18'] ?? 0) * 2.25 +
      (s['19'] ?? 0) * 1.85 +
      (s['21'] ?? 0) * 2.3;

    if ((slot === 'main_hand' || slot === 'off_hand') && meta.dps) {
      score += meta.handType === 4 ? (meta.dps - 45) * 12 : meta.dps * 3.5;
    }
    if (meta.armorType === 4) score += 3;
  } else {
    score =
      (s['0'] ?? 0) * 1.8 +
      (s['1'] ?? 0) * 1.6 +
      (s['3'] ?? 0) * 1.2 +
      (s['4'] ?? 0) * 1.0 +
      (s['5'] ?? 0) * 1.4 +
      (s['14'] ?? 0) * 0.9 +
      (s['17'] ?? 0) * 2.0 +
      (s['18'] ?? 0) * 2.0 +
      (s['19'] ?? 0) * 1.8 +
      (s['21'] ?? 0) * 1.8;
    if ((slot === 'main_hand' || slot === 'off_hand') && meta.dps) score += meta.dps * 3;
  }

  if (meta.effects && meta.effects.length > 0) score += 18;
  // Slightly prefer higher ilvl/quality within close ties.
  score += Math.max(0, item.ilvl - 50) * 0.4 + item.quality * 1.5;
  score += curated;

  return Math.round(score * 10) / 10;
}

/**
 * Recommend top P1 items (BiS + near-BiS) for one gear slot and active spec.
 * Always keeps the currently equipped item visible if it exists in the catalog.
 */
export function recommendSlotItems(input: RecommendSlotInput): RecommendSlotResult {
  const slot = (input.slot ?? '').trim().toLowerCase();
  const spec = (input.spec ?? 'retribution_paladin').trim().toLowerCase();
  const limit = Math.max(1, Math.min(24, Math.floor(input.limit ?? 12)));
  const faction = factionOf(input.race);
  const slotFilter = expandSlotFilter(slot);
  const catalog = loadCatalog();
  const currentMeta = input.currentItemId ? findItemTooltipMeta(input.currentItemId) : null;

  const ranked: RecommendedItem[] = [];
  let currentEntry: RecommendedItem | null = null;

  for (const item of catalog.items) {
    if (slotFilter) {
      const fits = itemSlots(item);
      if (!fits.some((s) => slotFilter.includes(s))) continue;
    }
    const isCurrent =
      (input.currentItemId !== undefined && item.id === input.currentItemId) ||
      Boolean(input.currentItem && item.simlName === input.currentItem);
    const meta = findItemTooltipMeta(item.id);
    const sourceDetail = meta.sourceDetail || item.source || '';
    if (isCurrent) {
      currentEntry = {
        ...item,
        isCurrent: true,
        tag: '当前',
        score: scoreItem(item, meta, slot, spec),
        ...(sourceDetail ? { sourceDetail } : {}),
      };
      continue;
    }
    if (isWrongFaction(item, faction)) continue;
    if (!isEligibleForSpec(item, meta, slot, spec, currentMeta)) continue;

    ranked.push({
      ...item,
      score: scoreItem(item, meta, slot, spec),
      ...(sourceDetail ? { sourceDetail } : {}),
    });
  }

  ranked.sort((a, b) => (b.score ?? 0) - (a.score ?? 0) || b.ilvl - a.ilvl || a.id - b.id);

  // Assign concise badges to the top options.
  ranked.slice(0, limit).forEach((item, index) => {
    if (index === 0) item.tag = '推荐';
    else if (index <= 4) item.tag = '次毕业';
    else item.tag = '备选';
  });

  const out: RecommendedItem[] = [];
  if (currentEntry) out.push(currentEntry);
  for (const item of ranked) {
    if (out.length >= limit) break;
    out.push(item);
  }

  return {
    slot,
    spec,
    mode: 'recommended',
    heading: 'P1 推荐 / 次毕业（悬停看详情）',
    items: out,
  };
}
