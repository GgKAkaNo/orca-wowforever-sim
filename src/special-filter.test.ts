import assert from 'node:assert/strict';
import { test } from 'node:test';

import { AREA_TYPE_ZH, MOB_TYPE_ZH } from './item-tooltip.js';
import { AREA_EFFECT_PATTERNS, MOB_EFFECT_PATTERNS, filterSpecialItems, matchesEffectText } from './special-filter.js';

test('areaType 1 (森林与草地) returns 19120 / 270225 and never 12930; 12930 only appears under areaType 5 (沼泽)', () => {
  const forest = filterSpecialItems({ mode: 'area', areaType: 1, limit: 200 });
  const forestIds = forest.items.map((item) => item.id);
  assert.ok(forestIds.includes(19120), 'expected 19120 卫兵队长符文 in 森林与草地');
  assert.ok(forestIds.includes(270225), 'expected 270225 守卫队长的宝石 in 森林与草地');
  assert.ok(forestIds.includes(270275), 'expected 270275 净化邪枝坠饰 in 森林与草地');
  assert.ok(!forestIds.includes(12930), '12930 石楠之环 must NOT be classified as 森林与草地');
  for (const item of forest.items) {
    assert.ok(item.badges.includes('森林与草地'), `${item.id} badge should be 森林与草地`);
  }

  const swamp = filterSpecialItems({ mode: 'area', areaType: 5, limit: 200 });
  const reed = swamp.items.find((item) => item.id === 12930);
  assert.ok(reed, 'expected 12930 in 沼泽');
  assert.equal(reed?.matchKind, 'stat');
  assert.deepEqual(reed?.badges, ['沼泽']);
  assert.equal(reed?.slot, 'trinket');
  assert.equal(reed?.slotLabelZh, '饰品');
  assert.ok(reed?.summary.includes('沼泽'));
  assert.ok(reed?.summary.includes('+15'));
});

test('area effect matchers map terrain phrases without zone-name or word false positives', () => {
  // Zone-name text ("Silverpine Forest and Hillsbrad Foothills") must not match 森林与草地.
  const zone = filterSpecialItems({ mode: 'area', areaType: 1, limit: 200 });
  assert.ok(!zone.items.some((item) => item.id === 251533), 'zone-name "Silverpine Forest" must not match areaType 1');
  assert.ok(!zone.items.some((item) => item.id === 6321), 'zone-name "Silverpine Forest" must not match areaType 1');

  // 沼泽 is matched by "Marsh and Swamp areas".
  assert.ok(AREA_EFFECT_PATTERNS[5].test('This effect is doubled in Marsh and Swamp areas.'));
  assert.ok(!AREA_EFFECT_PATTERNS[1].test('This effect is doubled in Marsh and Swamp areas.'));
  // "holy spring" / "Water Shield" / "water breathing" must not map to seasons / 水域.
  assert.ok(!AREA_EFFECT_PATTERNS[14].test('Smite your target with the power of the holy spring, inflicting 56 Holy damage.'));
  assert.ok(!AREA_EFFECT_PATTERNS[13].test('Water breathing lasts 100% longer than normal.'));
  assert.ok(AREA_EFFECT_PATTERNS[13].test('This effect is doubled while in or on Water.'));
  // Day / Night / season phrasing.
  assert.ok(AREA_EFFECT_PATTERNS[11].test('This effect is doubled during the Day.'));
  assert.ok(AREA_EFFECT_PATTERNS[12].test('This effect is doubled at Night.'));
  assert.ok(AREA_EFFECT_PATTERNS[17].test('Damage range and school change with the Winter season.'));
});

test('mobType 8 (亡灵) returns 6695 as stat and 278217 as a translated effect match', () => {
  const undead = filterSpecialItems({ mode: 'mob', mobType: 8, limit: 200 });
  const byId = new Map(undead.items.map((item) => [item.id, item]));

  const amulet = byId.get(6695);
  assert.ok(amulet, 'expected 6695 冥骨护符 in 亡灵');
  assert.equal(amulet?.matchKind, 'stat');
  assert.deepEqual(amulet?.badges, ['亡灵']);
  assert.equal(amulet?.summary, '对亡灵：法术伤害 +12');
  assert.equal(amulet?.slotLabelZh, '颈部');

  const rotcleaver = byId.get(278217);
  assert.ok(rotcleaver, 'expected 278217 腐裂者维兰多 in 亡灵 effect matches');
  assert.equal(rotcleaver?.matchKind, 'effect');
  assert.deepEqual(rotcleaver?.badges, ['亡灵', '特效']);
  assert.ok(rotcleaver?.summary.includes('植物与亡灵'));
  assert.ok(rotcleaver?.summary.includes('3 倍'));
  assert.ok(!JSON.stringify(undead).includes('[object Object]'));

  // Stat matches sort before effect matches.
  const firstEffect = undead.items.findIndex((item) => item.matchKind === 'effect');
  const lastStat = undead.items.map((item) => item.matchKind).lastIndexOf('stat');
  assert.ok(firstEffect > -1 && lastStat > -1 && lastStat < firstEffect, 'stat matches must sort before effect matches');
});

test('other enemy types: Demons (18467 stat), Elementals (6953 effect), Humanoids (13965 Orcs/Ogres effect)', () => {
  const demons = filterSpecialItems({ mode: 'mob', mobType: 2, limit: 200 });
  assert.ok(demons.items.some((item) => item.id === 18467 && item.matchKind === 'stat'));
  const seal = demons.items.find((item) => item.id === 18467);
  assert.equal(seal?.summary, '对恶魔：法术伤害 +18');

  const elementals = filterSpecialItems({ mode: 'mob', mobType: 4, limit: 200 });
  const verigan = elementals.items.find((item) => item.id === 6953);
  assert.ok(verigan, 'expected 6953 维里甘之拳 in 元素生物');
  assert.equal(verigan?.matchKind, 'effect');
  assert.ok(verigan?.badges.includes('特效'));
  assert.ok(verigan?.summary.includes('火焰元素与大地元素'));

  const humanoids = filterSpecialItems({ mode: 'mob', mobType: 6, limit: 200 });
  const breadth = humanoids.items.find((item) => item.id === 13965);
  assert.ok(breadth, 'expected 13965 黑手饰物 in 人型生物 (Orcs and Ogres)');
  assert.equal(breadth?.matchKind, 'effect');
  assert.ok(breadth?.summary.includes('兽人与食人魔'));
  assert.ok(breadth?.summary.includes('翻倍'));

  assert.ok(MOB_EFFECT_PATTERNS[8].test('Deals 3 times as much damage to Plants and Undead.'));
  assert.ok(MOB_EFFECT_PATTERNS[2].test('Grants an additional 18 spell damage against Demons.'));
  assert.ok(!matchesEffectText('This item is not undead.', MOB_EFFECT_PATTERNS[8]), 'negated mentions must be ignored');
  assert.ok(!matchesEffectText('This item is non-undead.', MOB_EFFECT_PATTERNS[8]));
  assert.ok(matchesEffectText('Deals 3 times as much damage to Plants and Undead.', MOB_EFFECT_PATTERNS[8]));
});

test('includeEffectMatches=false keeps only structured stat matches and lowers terrain/mob counts', () => {
  const withEffects = filterSpecialItems({ mode: 'mob', mobType: 8, limit: 200 });
  const statsOnly = filterSpecialItems({ mode: 'mob', mobType: 8, includeEffectMatches: false, limit: 200 });
  assert.ok(statsOnly.items.every((item) => item.matchKind === 'stat'));
  assert.ok(!statsOnly.items.some((item) => item.id === 278217));
  assert.ok(statsOnly.items.some((item) => item.id === 6695));
  assert.ok(statsOnly.total < withEffects.total);

  const optionsWith = new Map(withEffects.mobOptions.map((option) => [option.id, option.count]));
  const optionsStats = new Map(statsOnly.mobOptions.map((option) => [option.id, option.count]));
  assert.ok((optionsWith.get(8) ?? 0) > (optionsStats.get(8) ?? 0), 'undead count should shrink without effect matches');

  const areaWith = filterSpecialItems({ mode: 'area', areaType: 3, limit: 200 });
  const areaStats = filterSpecialItems({ mode: 'area', areaType: 3, includeEffectMatches: false, limit: 200 });
  assert.ok(areaStats.total < areaWith.total);
  assert.ok(areaWith.items.some((item) => item.matchKind === 'effect'));
  assert.ok(areaStats.items.every((item) => item.matchKind === 'stat'));
});

test('options always list all 17 terrains and all 8 mob types with Chinese labels', () => {
  const result = filterSpecialItems({ mode: 'area', areaType: 1, limit: 10 });
  assert.equal(result.areaOptions.length, 17);
  assert.deepEqual(
    result.areaOptions.map((option) => option.id),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17],
  );
  for (const option of result.areaOptions) assert.equal(option.labelZh, AREA_TYPE_ZH[option.id]);
  assert.equal(result.areaOptions[0].labelZh, '森林与草地');
  assert.ok(result.areaOptions[0].count >= 20);

  assert.equal(result.mobOptions.length, 8);
  assert.deepEqual(result.mobOptions.map((option) => option.id), [1, 2, 3, 4, 5, 6, 7, 8]);
  for (const option of result.mobOptions) assert.equal(option.labelZh, MOB_TYPE_ZH[option.id]);
  assert.equal(result.mobOptions[7].labelZh, '亡灵');
  assert.ok(result.mobOptions.every((option) => typeof option.count === 'number' && option.count >= 0));
});

test('slotGroup filters accurately by weapon / trinket / armor and exact slot names', () => {
  const weapon = filterSpecialItems({ mode: 'mob', mobType: 8, slotGroup: 'weapon', limit: 200 });
  assert.ok(weapon.items.length > 0);
  for (const item of weapon.items) {
    assert.ok(['main_hand', 'off_hand', 'ranged', 'weapon'].includes(item.slot), `${item.id} slot ${item.slot}`);
  }
  assert.ok(weapon.items.some((item) => item.id === 278217), '278217 腐裂者维兰多 is a two-hand weapon');

  const trinkets = filterSpecialItems({ mode: 'area', areaType: 1, slotGroup: 'trinket', limit: 200 });
  assert.ok(trinkets.items.length > 0);
  for (const item of trinkets.items) assert.equal(item.slot, 'trinket');
  assert.ok(trinkets.items.some((item) => item.id === 270225));

  const armor = filterSpecialItems({ mode: 'area', areaType: 1, slotGroup: 'armor', limit: 200 });
  assert.ok(armor.items.length > 0);
  const armorSlots = new Set(['head', 'neck', 'shoulder', 'back', 'chest', 'wrist', 'hands', 'waist', 'legs', 'feet', 'finger']);
  for (const item of armor.items) assert.ok(armorSlots.has(item.slot), `${item.id} slot ${item.slot}`);
  assert.ok(!armor.items.some((item) => item.slot === 'trinket' || item.slot === 'main_hand'));

  const exact = filterSpecialItems({ mode: 'mob', mobType: 8, slotGroup: 'neck', limit: 200 });
  assert.ok(exact.items.length > 0);
  for (const item of exact.items) assert.equal(item.slot, 'neck');
  assert.ok(exact.items.some((item) => item.id === 6695));
});

test('hideWrongFaction filters by the active race and factionTag marks single-faction items', () => {
  const alliance = filterSpecialItems({ mode: 'area', areaType: 1, hideWrongFaction: true, race: 'human', limit: 200 });
  const horde = filterSpecialItems({ mode: 'area', areaType: 1, hideWrongFaction: true, race: 'undead', limit: 200 });

  // 270275 / 270276 are Alliance quest rewards; 19120 / 270225 are Horde quest rewards.
  assert.ok(alliance.items.some((item) => item.id === 270275));
  assert.ok(alliance.items.some((item) => item.id === 270276));
  assert.ok(!alliance.items.some((item) => item.id === 19120));
  assert.ok(!alliance.items.some((item) => item.id === 270225));
  assert.ok(horde.items.some((item) => item.id === 19120));
  assert.ok(horde.items.some((item) => item.id === 270225));
  assert.ok(!horde.items.some((item) => item.id === 270275));
  assert.ok(!horde.items.some((item) => item.id === 270276));

  const both = filterSpecialItems({ mode: 'area', areaType: 1, limit: 200 });
  assert.equal(both.total, both.items.length);
  assert.ok(both.items.some((item) => item.id === 19120) && both.items.some((item) => item.id === 270275));

  assert.equal(both.items.find((item) => item.id === 270275)?.factionTag, '联盟');
  assert.equal(both.items.find((item) => item.id === 19120)?.factionTag, '部落');
  // Neutral / both-faction items carry no factionTag property at all.
  const neutral = both.items.find((item) => item.id === 18470);
  assert.ok(neutral);
  assert.ok(!Object.prototype.hasOwnProperty.call(neutral, 'factionTag'));
});

test('query filters by nameZh / name / SIML name / id / bonus text; limit is clamped to 1..200', () => {
  const byZh = filterSpecialItems({ mode: 'area', areaType: 1, query: '卫兵队长', limit: 200 });
  assert.deepEqual(
    byZh.items.map((item) => item.id),
    [19120],
  );
  const bySiml = filterSpecialItems({ mode: 'area', areaType: 1, query: 'rune_of_the_guard_captain', limit: 200 });
  assert.ok(bySiml.items.some((item) => item.id === 19120));
  const byId = filterSpecialItems({ mode: 'area', areaType: 1, query: '270275', limit: 200 });
  assert.deepEqual(
    byId.items.map((item) => item.id),
    [270275],
  );
  const byBonus = filterSpecialItems({ mode: 'area', areaType: 1, query: '精神额外', limit: 200 });
  assert.ok(byBonus.items.some((item) => item.id === 18470));
  const none = filterSpecialItems({ mode: 'area', areaType: 1, query: '不存在的装备名', limit: 200 });
  assert.equal(none.total, 0);
  assert.deepEqual(none.items, []);

  // Source names are localized: Chinese zone / boss names find items via sourceDetail.
  const byZone = filterSpecialItems({ mode: 'area', areaType: 0, query: '黑石塔', limit: 200 });
  assert.ok(byZone.items.some((item) => item.id === 12930), 'query 黑石塔 finds 石楠之环 (黑石塔 · 杰德)');
  const byHyjal = filterSpecialItems({ mode: 'mob', mobType: 4, query: '海加尔山峰', limit: 200 });
  assert.ok(byHyjal.items.some((item) => item.id === 278217), 'query 海加尔山峰 finds 腐裂者维兰多');
  const byBoss = filterSpecialItems({ mode: 'mob', mobType: 1, query: '比斯巨兽', limit: 200 });
  assert.ok(byBoss.items.some((item) => item.id === 12709), 'query 比斯巨兽 finds 芬克的剥皮刀');
  const oldEnglish = filterSpecialItems({ mode: 'area', areaType: 0, query: 'Blackrock Spire', limit: 200 });
  assert.equal(oldEnglish.total, 0, 'old English zone names are no longer matched');

  const all = filterSpecialItems({ mode: 'mob', mobType: 8, limit: 500 });
  assert.equal(all.items.length, Math.min(200, all.total));
  const one = filterSpecialItems({ mode: 'mob', mobType: 8, limit: 1 });
  assert.equal(one.items.length, 1);
  assert.ok(one.total > 1);
});

test('stat matches sort by ilvl desc, quality desc, id asc and omit explicit undefined properties', () => {
  const result = filterSpecialItems({ mode: 'mob', mobType: 8, limit: 200 });
  const stats = result.items.filter((item) => item.matchKind === 'stat');
  for (let i = 1; i < stats.length; i++) {
    const prev = stats[i - 1];
    const cur = stats[i];
    const ordered =
      prev.ilvl > cur.ilvl ||
      (prev.ilvl === cur.ilvl && prev.quality > cur.quality) ||
      (prev.ilvl === cur.ilvl && prev.quality === cur.quality && prev.id < cur.id);
    assert.ok(ordered, `sort order broken between ${prev.id} and ${cur.id}`);
  }
  const required = ['id', 'item', 'name', 'nameZh', 'slot', 'slotLabelZh', 'ilvl', 'quality', 'matchKind', 'badges', 'summary'];
  for (const item of result.items) {
    for (const key of required) assert.ok(key in item, `missing ${key} on ${item.id}`);
    for (const [key, value] of Object.entries(item)) {
      assert.notEqual(value, undefined, `explicit undefined ${key} on ${item.id}`);
    }
  }
  assert.ok(!JSON.stringify(result).includes('undefined'));
  assert.equal(typeof result.total, 'number');
  assert.equal(result.mode, 'mob');
});

test('invalid mode is rejected with a validation error', () => {
  assert.throws(
    () => filterSpecialItems({ mode: 'nope' as unknown as 'area' }),
    /mode 必须是/,
  );
});
