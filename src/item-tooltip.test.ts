import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

import { CATALOG_PATH, ITEM_TOOLTIPS_PATH } from './paths.js';
import { buildItemTooltip, findItemTooltipMeta, loadItemTooltipData } from './item-tooltip.js';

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
  assert.equal(tip.sourceText, '来源：Blackrock Spire · The Beast');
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
  assert.equal(tip.sourceText, '来源：Hyjal Summit · Ancient of Decay');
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
  assert.equal(noGear.sourceText, '来源：商人 · Mokvar / 商人 · Deliana');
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
  assert.equal(willow.sourceDetail, 'Blackrock Spire · The Beast');
  // 905 KB class file: keep the committed metadata compact.
  const bytes = fs.statSync(ITEM_TOOLTIPS_PATH).size;
  assert.ok(bytes > 0 && bytes < 1_500_000, `item-tooltips.json unexpectedly large: ${bytes} bytes`);
});
