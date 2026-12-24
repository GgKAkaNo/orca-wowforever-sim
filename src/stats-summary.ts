/**
 * Gear-derived character attribute summary for the sidebar stats panel.
 *
 * The wowsimcli RaidSimResult does not report final character stats, so the
 * summary sums the equipped items' (and enchants') stats from the catalog and
 * converts ratings with the wowsims/forever constants
 * (sim/core/base_stats_auto_gen.go: hit 10, crit 14, haste 10 per percent).
 */
import {
  findEnchantBySimlName,
  findItemById,
  findItemBySimlName,
} from './catalog.js';
import { GEAR_SLOTS, type GearMap } from './gear-slots.js';
import { roundTo } from './result-summary.js';

export const MELEE_HIT_CAP_PCT = 8;
export const HIT_RATING_PER_PCT = 10;
export const CRIT_RATING_PER_PCT = 14;
export const HASTE_RATING_PER_PCT = 10;
export const EXPERTISE_RATING_PER_PCT = 10;
export const EXPERTISE_CAP_PCT = 6.5;

export interface StatsTalentContext {
  spec?: string;
  talents?: string;
}

export interface GearStatsSummary {
  strength: number;
  agility: number;
  intellect: number;
  stamina: number;
  attackPower: number;
  spellDamage: number;
  holyDamage: number;
  hitRating: number;
  critRating: number;
  hasteRating: number;
  expertiseRating: number;
  mp5: number;
  armor: number;
  /** Rating-derived percentages (gear only, before talents/buffs). */
  meleeHitPct: number;
  meleeCritPct: number;
  meleeHastePct: number;
  expertisePct: number;
  meleeHitCapPct: number;
  meleeHitCapped: boolean;
  /** Known melee hit bonus from talents (e.g. Paladin Precision 3/3 = 3%). */
  talentMeleeHitPct?: number;
  talentHitLabel?: string;
  /** Combined gear + known talent melee hit percentage. */
  totalMeleeHitPct?: number;
  itemCount: number;
  source: 'gear';
  note: string;
}

function parseTalentHitBonus(context?: StatsTalentContext): { pct: number; label?: string } {
  if (!context?.spec || !context?.talents) return { pct: 0 };
  const spec = context.spec.trim().toLowerCase();
  if (!spec.includes('paladin')) return { pct: 0 };
  // Paladin Protection tree (2nd segment): divine_intellect, redoubt, precision (max 3 => +1/2/3% hit).
  const trees = context.talents.trim().split('-');
  const prot = trees[1] ?? '';
  const ch = prot[2];
  if (!ch) return { pct: 0 };
  const rank = Number.parseInt(ch, 10);
  if (!Number.isFinite(rank) || rank <= 0) return { pct: 0 };
  const clamped = Math.min(3, rank);
  return { pct: clamped, label: `精确 ${clamped}/3` };
}

function addStats(totals: Record<string, number>, stats: Record<string, number> | undefined): void {
  if (!stats) return;
  for (const [index, value] of Object.entries(stats)) {
    if (typeof value === 'number' && Number.isFinite(value)) {
      totals[index] = (totals[index] ?? 0) + value;
    }
  }
}

export function computeGearStats(gear: GearMap, context?: StatsTalentContext): GearStatsSummary {
  const totals: Record<string, number> = {};
  let itemCount = 0;

  for (const slot of GEAR_SLOTS) {
    const entry = gear[slot];
    if (!entry || !entry.item) continue;
    itemCount += 1;
    const item =
      (entry.itemId !== undefined ? findItemById(entry.itemId) : null) ?? findItemBySimlName(entry.item);
    addStats(totals, item?.stats);
    if (entry.enchant) {
      addStats(totals, findEnchantBySimlName(entry.enchant)?.stats);
    }
  }

  const num = (index: number): number => Math.round((totals[String(index)] ?? 0) * 100) / 100;
  const hitRating = num(17);
  const critRating = num(18);
  const hasteRating = num(19);
  const expertiseRating = num(21);
  const meleeHitPct = roundTo(hitRating / HIT_RATING_PER_PCT);
  const talentHit = parseTalentHitBonus(context);
  const totalMeleeHitPct = roundTo(meleeHitPct + talentHit.pct);

  return {
    strength: num(0),
    agility: num(1),
    stamina: num(2),
    intellect: num(3),
    spellDamage: num(5),
    holyDamage: num(9),
    attackPower: num(14),
    hitRating,
    critRating,
    hasteRating,
    expertiseRating,
    expertisePct: roundTo(expertiseRating / EXPERTISE_RATING_PER_PCT),
    mp5: num(31),
    armor: num(27),
    meleeHitPct,
    meleeCritPct: roundTo(critRating / CRIT_RATING_PER_PCT),
    meleeHastePct: roundTo(hasteRating / HASTE_RATING_PER_PCT),
    meleeHitCapPct: MELEE_HIT_CAP_PCT,
    meleeHitCapped: (talentHit.pct > 0 ? totalMeleeHitPct : meleeHitPct) >= MELEE_HIT_CAP_PCT,
    ...(talentHit.pct > 0
      ? {
          talentMeleeHitPct: talentHit.pct,
          talentHitLabel: talentHit.label,
          totalMeleeHitPct,
        }
      : {}),
    itemCount,
    source: 'gear',
    note:
      talentHit.pct > 0
        ? `装备与附魔属性合计（命中进度条另计天赋 ${talentHit.label} +${talentHit.pct}%）；命中/暴击/急速/精准按 Rating÷10、÷14、÷10、÷10 换算。`
        : '由已装备物品与附魔属性合计（不含天赋与增益）；命中/暴击/急速/精准按 Rating÷10、÷14、÷10、÷10 换算。',
  };
}
