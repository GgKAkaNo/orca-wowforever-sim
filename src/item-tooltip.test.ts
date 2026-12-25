import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

import { CATALOG_PATH, ITEM_TOOLTIPS_PATH, ZH_SOURCES_PATH } from './paths.js';
import {
  AREA_TYPE_ZH,
  areaLinesFor,
  buildItemTooltip,
  findItemTooltipMeta,
  loadItemTooltipData,
  translateEffectDescription,
} from './item-tooltip.js';

test('buildItemTooltip: Seeping Willow (12969) weapon stats, proc localization and enchant', () => {
  const tip = buildItemTooltip({ itemId: 12969, enchant: 'weapon_crusader' });
  assert.ok(tip, 'expected a tooltip for 12969');
  assert.equal(tip.id, 12969);
  assert.equal(tip.name, 'Seeping Willow');
  assert.equal(tip.nameZh, '横扫重锤');
  assert.equal(tip.simlName, 'seeping_willow');
  assert.equal(tip.quality, 3);
  assert.equal(tip.ilvl, 63);
  assert.equal(tip.reqLvl, 58);
  assert.equal(tip.bindZh, '拾取后绑定');
  assert.equal(tip.slotZh, '主手');
  assert.equal(tip.subclassZh, '双手锤');
  assert.deepEqual(tip.weapon, { dmgMin: 155, dmgMax: 233, speed: 3.6, dps: 53.9 });
  assert.deepEqual(tip.baseStats, []);
  // 17196 -> 横扫重锤 (SPELL_ID_ZH); PPM comes straight from the database (2.1).
  assert.deepEqual(tip.equipLines, ['击中时可能：横扫重锤（约 2.1 PPM）']);
  assert.equal(tip.enchantZh, '附魔：武器 - 十字军');
  assert.equal(tip.sourceText, '来源：黑石塔 · 比斯巨兽');
  assert.equal(tip.setLine, undefined);
});

test('buildItemTooltip: 278217 腐裂者维兰多 (two-hand axe, stats, mob-type bonus, proc, drop source)', () => {
  const tip = buildItemTooltip({ item: 'wyrraendor_the_rotcleaver', enchant: 'weapon_crusader' });
  assert.ok(tip, 'expected a tooltip for 278217');
  assert.equal(tip.id, 278217);
  assert.equal(tip.nameZh, '腐裂者维兰多');
  assert.equal(tip.quality, 4);
  assert.equal(tip.slotZh, '主手');
  assert.equal(tip.subclassZh, '双手斧');
  assert.deepEqual(tip.weapon, { dmgMin: 198, dmgMax: 298, speed: 3.7, dps: 67.1 });
  assert.deepEqual(tip.baseStats, ['+29 力量', '+24 耐力']);
  assert.deepEqual(tip.equipLines, [
    '装备：对元素生物的攻击强度提高30点。',
    '击中时可能：腐裂者（约 2 PPM）',
  ]);
  assert.equal(tip.reqLvl, 60);
  assert.equal(tip.sourceText, '来源：海加尔山峰 · 腐烂古树');
});

test('buildItemTooltip: 226973 魂铸胸甲 (plate armor, stats, set count, enchant, vendors)', () => {
  const noGear = buildItemTooltip({ itemId: 226973 });
  assert.ok(noGear, 'expected a tooltip for 226973');
  assert.equal(noGear.nameZh, '魂铸胸甲');
  assert.equal(noGear.quality, 4);
  assert.equal(noGear.ilvl, 60);
  assert.equal(noGear.bindZh, '拾取后绑定');
  assert.equal(noGear.slotZh, '胸部');
  assert.equal(noGear.subclassZh, '板甲');
  assert.equal(noGear.armor, 684);
  assert.deepEqual(noGear.baseStats, ['+16 力量', '+17 耐力', '+17 智力']);
  assert.deepEqual(noGear.equipLines, [
    '装备：使你的暴击等级提高14点（1.0%）。',
    '装备：提高所有法术和魔法效果所造成的伤害和治疗效果，最多18点。',
  ]);
  assert.equal(noGear.setTotal, 8);
  assert.equal(noGear.setEquipped, 0);
  assert.equal(noGear.setLine, '魂铸护甲 (0/8)');
  assert.equal(noGear.sourceText, '来源：商人 · 莫克瓦尔 / 商人 · 迪莉亚娜');
  assert.equal(noGear.enchantZh, undefined);

  const withEnchant = buildItemTooltip({ itemId: 226973, enchant: 'chest_greater_stats' });
  assert.equal(withEnchant?.enchantZh, '附魔：胸甲 - 强效属性');

  // Six Soulforge pieces equipped + one unrelated item -> 6/8.
  const sixPieces = {
    head: { item: 'lionheart_helm' },
    shoulder: { item: 'soulforge_spaulders_ilvl65' },
    chest: { item: 'soulforge_breastplate_ilvl60' },
    wrist: { item: 'soulforge_bracers_ilvl65' },
    hands: { item: 'soulforge_gauntlets_ilvl55' },
    waist: { item: 'soulforge_belt_ilvl65' },
    feet: { item: 'soulforge_warboots' },
  };
  const counted = buildItemTooltip({ itemId: 226973 }, sixPieces);
  assert.equal(counted?.setEquipped, 6);
  assert.equal(counted?.setTotal, 8);
  assert.equal(counted?.setLine, '魂铸护甲 (6/8)');

  // Five Soulforge pieces equipped + one unrelated item -> 5/8.
  const fivePieces: Record<string, { item: string }> = {
    shoulder: { item: 'soulforge_spaulders_ilvl65' },
    chest: { item: 'soulforge_breastplate_ilvl60' },
    wrist: { item: 'soulforge_bracers_ilvl65' },
    hands: { item: 'soulforge_gauntlets_ilvl55' },
    waist: { item: 'soulforge_belt_ilvl65' },
    head: { item: 'lionheart_helm' },
  };
  const five = buildItemTooltip({ itemId: 226973 }, fivePieces);
  assert.equal(five?.setEquipped, 5);
  assert.equal(five?.setLine, '魂铸护甲 (5/8)');
});

test('buildItemTooltip: shield, ranged weapon and on-use trinket', () => {
  const shield = buildItemTooltip({ itemId: 1168 });
  assert.ok(shield);
  assert.equal(shield.nameZh, '骨火');
  assert.equal(shield.slotZh, '副手');
  assert.equal(shield.subclassZh, '盾牌');
  assert.equal(shield.armor, 2256);
  assert.ok(shield.baseStats.includes('+40 格挡值'));
  assert.ok(shield.baseStats.includes('+10 火焰抗性'));
  assert.deepEqual(shield.equipLines, ['击中时可能：吸取生命（3% 几率）', '击中时可能：烈焰风暴（2% 几率）']);

  const gun = buildItemTooltip({ itemId: 2098 });
  assert.ok(gun);
  assert.equal(gun.slotZh, '远程');
  assert.equal(gun.subclassZh, '枪');
  assert.deepEqual(gun.weapon, { dmgMin: 21, dmgMax: 40, speed: 2.3, dps: 13.4 });

  const flask = buildItemTooltip({ itemId: 744 });
  assert.ok(flask);
  assert.equal(flask.slotZh, '饰品');
  assert.equal(flask.equipLines.length, 1);
  assert.match(flask.equipLines[0] ?? '', /^使用：.*（冷却 5 分钟）$/);
});

test('buildItemTooltip: resolves by Chinese name, English name and SIML name', () => {
  assert.equal(buildItemTooltip({ item: '横扫重锤' })?.id, 12969);
  assert.equal(buildItemTooltip({ item: '渗柳木' })?.id, 12969);
  assert.equal(buildItemTooltip({ item: 'Seeping Willow' })?.id, 12969);
  assert.equal(buildItemTooltip({ item: 'seeping_willow' })?.id, 12969);
  assert.equal(buildItemTooltip({ item: '12969' })?.id, 12969);
});

test('buildItemTooltip: unknown item falls back to a minimal name-only tooltip', () => {
  const unknown = buildItemTooltip({ item: 'no_such_item_zzz' });
  assert.ok(unknown, 'expected the fallback tooltip');
  assert.equal(unknown.id, 0);
  assert.equal(unknown.name, 'no_such_item_zzz');
  assert.equal(unknown.nameZh, 'no_such_item_zzz');
  assert.equal(unknown.simlName, null);
  assert.equal(unknown.quality, 0);
  assert.equal(unknown.ilvl, 0);
  assert.deepEqual(unknown.baseStats, []);
  assert.deepEqual(unknown.equipLines, []);

  const byId = buildItemTooltip({ itemId: 99999999 });
  assert.equal(byId?.id, 99999999);
  assert.equal(byId?.nameZh, '#99999999');

  assert.equal(buildItemTooltip({}), null);
});

test('data/item-tooltips.json covers every catalog item and keeps compact metadata', () => {
  const catalog = JSON.parse(fs.readFileSync(CATALOG_PATH, 'utf8')) as { items: Array<{ id: number }> };
  const tips = loadItemTooltipData();
  assert.equal(Object.keys(tips.items).length, catalog.items.length);
  for (const item of catalog.items) {
    assert.ok(Object.prototype.hasOwnProperty.call(tips.items, String(item.id)), `missing tooltip meta for ${item.id}`);
  }
  const willow = findItemTooltipMeta(12969);
  assert.equal(willow.weaponSpeed, 3.6);
  assert.equal(willow.dmgMin, 155);
  assert.equal(willow.dmgMax, 233);
  assert.equal(willow.dps, 53.9);
  assert.equal(willow.effects?.[0]?.ppm, 2.1);
  assert.equal(willow.sourceDetail, '黑石塔 · 比斯巨兽');
  // Keep the committed tooltip metadata (incl. terrain, effect descriptions, class limits and rich source lines) compact.
  const bytes = fs.statSync(ITEM_TOOLTIPS_PATH).size;
  assert.ok(bytes > 0 && bytes < 2_200_000, `item-tooltips.json unexpectedly large: ${bytes} bytes`);
});

test('buildItemTooltip: 270275 净化邪枝坠饰 and 19120 卫兵队长符文 show 森林与草地 terrain bonus and tripled effect', () => {
  for (const id of [270275, 19120]) {
    const tip = buildItemTooltip({ itemId: id });
    assert.ok(tip, `expected tooltip for ${id}`);
    assert.deepEqual(tip.areaLines, ['地形（森林与草地）：攻击强度额外 +28']);
    assert.ok(tip.areaLines?.[0].includes('森林与草地') && tip.areaLines?.[0].includes('+28'));
    assert.ok(
      tip.effectDetails?.some((line) => line.includes('森林与草地') && line.includes('提高至 3 倍')),
      `expected tripled forest effect text, got ${JSON.stringify(tip.effectDetails)}`,
    );
    assert.ok(tip.effectDetails?.some((line) => line.includes('+14 点攻击强度')));
    assert.ok(!JSON.stringify(tip).includes('[object Object]'));
  }
  assert.equal(buildItemTooltip({ itemId: 270275 })?.nameZh, '净化邪枝坠饰');
  assert.equal(buildItemTooltip({ itemId: 19120 })?.nameZh, '卫兵队长符文');
});

test('buildItemTooltip: 270276 净化邪枝图腾 and 270225 守卫队长的宝石 show 法术伤害与治疗 +16 terrain bonus', () => {
  for (const id of [270276, 270225]) {
    const tip = buildItemTooltip({ itemId: id });
    assert.ok(tip, `expected tooltip for ${id}`);
    assert.deepEqual(tip.areaLines, ['地形（森林与草地）：法术伤害与治疗额外 +16']);
    assert.ok(
      tip.effectDetails?.some((line) => line.includes('最多 8 点') && line.includes('提高至 3 倍')),
      `expected tripled spell/healing text, got ${JSON.stringify(tip.effectDetails)}`,
    );
  }
  assert.equal(buildItemTooltip({ itemId: 270276 })?.nameZh, '净化邪枝图腾');
  assert.equal(buildItemTooltip({ itemId: 270225 })?.nameZh, '守卫队长的宝石');
});

test('buildItemTooltip: 278452 负重战甲 shows the full-inventory Strength +10 effect description', () => {
  const tip = buildItemTooltip({ itemId: 278452 });
  assert.ok(tip, 'expected tooltip for 278452');
  assert.equal(tip.nameZh, '负重战甲');
  assert.deepEqual(tip.effectDetails, ['背包满载时，力量提高 10 点。']);
  assert.equal(tip.areaLines, undefined);
});

test('buildItemTooltip: 278217 腐裂者维兰多 and 12969 横扫重锤 show exact Nature damage effect descriptions', () => {
  const rotcleaver = buildItemTooltip({ itemId: 278217 });
  assert.ok(rotcleaver, 'expected tooltip for 278217');
  assert.equal(rotcleaver.nameZh, '腐裂者维兰多');
  assert.deepEqual(rotcleaver.effectDetails, [
    '对目标及其最近的盟友造成 105 至 147 点自然伤害。对植物与亡灵造成的伤害提高至 3 倍。',
  ]);
  assert.ok(!JSON.stringify(rotcleaver).includes('[object Object]'));

  const willow = buildItemTooltip({ itemId: 12969 });
  assert.ok(willow, 'expected tooltip for 12969');
  assert.equal(willow.nameZh, '横扫重锤');
  assert.deepEqual(willow.effectDetails, [
    '每 2 秒对施法者周围 8 码范围内的所有敌人造成 51 点自然伤害，持续 10 秒。',
  ]);
  assert.ok(!JSON.stringify(willow).includes('[object Object]'));
});

test('buildItemTooltip: 13965 黑手饰物 shows the 5% crit mark and doubled vs Orcs and Ogres description', () => {
  const tip = buildItemTooltip({ itemId: 13965 });
  assert.ok(tip, 'expected tooltip for 13965');
  assert.equal(tip.nameZh, '黑手饰物');
  assert.ok(
    tip.effectDetails?.some((line) => line.includes('暴击几率提高 5%') && line.includes('持续 20 秒')),
    `expected 5% crit mark text, got ${JSON.stringify(tip.effectDetails)}`,
  );
  assert.ok(
    tip.effectDetails?.some((line) => line.includes('对兽人与食人魔，该效果翻倍')),
    `expected doubled vs Orcs and Ogres text, got ${JSON.stringify(tip.effectDetails)}`,
  );
  assert.ok(tip.effectDetails?.some((line) => line.includes('暴击几率提高 1.0%')));
});

test('AREA_TYPE_ZH covers all 17 AreaType values; unmatched sentences keep the English fallback', () => {
  for (let type = 1; type <= 17; type++) {
    assert.ok(AREA_TYPE_ZH[type], `missing AreaType ${type}`);
  }
  assert.equal(AREA_TYPE_ZH[1], '森林与草地');
  assert.equal(AREA_TYPE_ZH[10], '要塞与主城');
  assert.equal(AREA_TYPE_ZH[17], '冬季');
  assert.equal(
    translateEffectDescription('Some totally unknown effect sentence.'),
    'Some totally unknown effect sentence.',
  );
  assert.equal(
    translateEffectDescription(
      'Deals 51 Nature damage every 2 sec to all enemies within an 8 yard radius of the caster for 10 sec.',
    ),
    '每 2 秒对施法者周围 8 码范围内的所有敌人造成 51 点自然伤害，持续 10 秒。',
  );
});

test('data/item-tooltips.json carries areaStats and effect descriptions without [object Object]', () => {
  const raw = fs.readFileSync(ITEM_TOOLTIPS_PATH, 'utf8');
  assert.ok(!raw.includes('[object Object]'), 'item-tooltips.json must not contain [object Object]');
  const tips = loadItemTooltipData();
  const values = Object.values(tips.items);
  const withAreaStats = values.filter((meta) => meta.areaStats && meta.areaStats.length > 0);
  const withAreaTypes = values.filter((meta) => meta.areaTypes && meta.areaTypes.length > 0);
  const withEffectDesc = values.filter(
    (meta) => (meta.effects ?? []).some((effect) => Boolean(effect.desc)) || (meta.effectDescs ?? []).length > 0,
  );
  assert.ok(withAreaStats.length >= 30, `expected areaStats on >= 30 items, got ${withAreaStats.length}`);
  assert.ok(withAreaTypes.length >= 75, `expected areaTypes on >= 75 items, got ${withAreaTypes.length}`);
  assert.ok(withEffectDesc.length >= 1000, `expected effect descriptions on >= 1000 items, got ${withEffectDesc.length}`);

  assert.deepEqual(tips.items['19120']?.areaStats, [
    { areaType: 1, stats: { '14': 28, '15': 28 } },
  ]);
  assert.deepEqual(tips.items['19120']?.effectDescs, [
    '+14 Attack Power. This effect is tripled in Forest and Grassland areas.',
  ]);
  assert.equal(
    tips.items['12969']?.effects?.[0]?.desc,
    'Deals 51 Nature damage every 2 sec to all enemies within an 8 yard radius of the caster for 10 sec.',
  );
  assert.equal(
    tips.items['278452']?.effects?.[0]?.desc,
    'Increases Strength by 10 while carrying a full inventory.',
  );
  // areaTypes without areaStats still produce a 地形限定 line.
  const areaOnly = values.find((meta) => meta.areaTypes?.includes(3) && !meta.areaStats);
  assert.ok(areaOnly, 'expected an areaTypes-only item');
  assert.ok(areaLinesFor(areaOnly).includes('地形限定：雪地'));
});

test('buildItemTooltip includes rich sourceLines for drops, quests, crafting, vendors and reputation', () => {
  const rune = buildItemTooltip({ itemId: 19120 })!;
  assert.deepEqual(rune.sourceLines, [
    '任务：招募：恶齿村卫兵队长 #7862（部落 · 辛特兰）',
  ]);
  const vile = buildItemTooltip({ itemId: 270275 })!;
  assert.deepEqual(vile.sourceLines, [
    '任务：拯救锐喙 #2994（联盟 · 辛特兰）',
  ]);
  const bhb = buildItemTooltip({ itemId: 13965 })!;
  assert.deepEqual(bhb.sourceLines, [
    '任务：为了部落！ #4974（部落 · 黑石塔）',
    '任务：达基萨斯将军的末日 #5102（联盟 · 黑石塔）',
  ]);
  const willow = buildItemTooltip({ itemId: 12969 })!;
  assert.deepEqual(willow.sourceLines, ['掉落：黑石塔 · 比斯巨兽（地下城）']);
  assert.equal(willow.sourceText, '来源：黑石塔 · 比斯巨兽');
  const rot = buildItemTooltip({ itemId: 278217 })!;
  assert.deepEqual(rot.sourceLines, ['掉落：海加尔山峰 · 腐烂古树（团队副本）']);
  const tunic = buildItemTooltip({ itemId: 252484 })!;
  assert.deepEqual(tunic.sourceLines, ['制造（制皮）']);
  const sf = buildItemTooltip({ itemId: 226973 })!;
  assert.deepEqual(sf.sourceLines, [
    '商人：莫克瓦尔（部落 · 奥格瑞玛）',
    '商人：迪莉亚娜（联盟 · 铁炉堡）',
  ]);
  const defender = buildItemTooltip({ itemId: 21326 })!;
  assert.deepEqual(defender.sourceLines, ['声望：木喉要塞（崇拜）', '任务：万恶之源 #8481（黑喉要塞）']);
});

test('data/zh-cn-sources.json localizes every zone, faction, NPC and quest (100% zhCN, no [object Object])', () => {
  const raw = fs.readFileSync(ZH_SOURCES_PATH, 'utf8');
  assert.ok(!raw.includes('[object Object]'), 'zh-cn-sources.json must not contain [object Object]');
  const dict = JSON.parse(raw) as {
    zones: Record<string, string>;
    factions: Record<string, string>;
    npcs: Record<string, string>;
    quests: Record<string, string>;
  };
  const counts: Array<[keyof typeof dict, number]> = [
    ['zones', 87],
    ['factions', 12],
    ['npcs', 673],
    ['quests', 706],
  ];
  for (const [name, min] of counts) {
    const entries = Object.entries(dict[name]);
    assert.ok(entries.length >= min, `${name} should have at least ${min} entries, got ${entries.length}`);
    for (const [key, value] of entries) {
      assert.ok(typeof value === 'string' && value.trim().length > 0, `${name}:${key} has an empty translation`);
      // Intentional designations (7:XT, OOX robot ids) keep ASCII; every other name must contain Chinese.
      if (/OOX-|^7:XT$/.test(key)) {
        assert.ok(value.includes('营救') || value === '7:XT', `${name}:${key} => ${value} should only keep the designation`);
      } else {
        assert.match(value, /[\u4e00-\u9fff]/, `${name}:${key} => ${value} has no Chinese characters`);
        assert.ok(!/[A-Za-z]{3,}/.test(value), `${name}:${key} => ${value} still has raw English`);
      }
    }
  }
  assert.equal(dict.zones['Blackrock Spire'], '黑石塔');
  assert.equal(dict.zones['Hyjal Summit'], '海加尔山峰');
  assert.equal(dict.zones['The Hinterlands'], '辛特兰');
  assert.equal(dict.zones['Stratholme'], '斯坦索姆');
  assert.equal(dict.zones['Scholomance'], '通灵学院');
  assert.equal(dict.zones['Blackwing Lair'], '黑翼之巢');
  assert.equal(dict.zones['Ahn\'Qiraj'], '安其拉');
  assert.equal(dict.zones['Naxxramas'], '纳克萨玛斯');
  assert.equal(dict.npcs['The Beast'], '比斯巨兽');
  assert.equal(dict.npcs['Ancient of Decay'], '腐烂古树');
  assert.equal(dict.npcs['Mokvar'], '莫克瓦尔');
  assert.equal(dict.quests['For The Horde!'], '为了部落！');
  assert.equal(dict.factions['Timbermaw Hold'], '木喉要塞');

  // No raw English zone names may leak into the committed tooltip metadata.
  const tipRaw = fs.readFileSync(ITEM_TOOLTIPS_PATH, 'utf8');
  for (const english of [
    'Blackrock Spire',
    'Hyjal Summit',
    'The Hinterlands',
    'Orgrimmar',
    'Ironforge',
    'Stratholme',
    'Scholomance',
    'Blackwing Lair',
    'Naxxramas',
  ]) {
    assert.ok(!tipRaw.includes(english), `item-tooltips.json still contains raw English zone name: ${english}`);
  }
});
