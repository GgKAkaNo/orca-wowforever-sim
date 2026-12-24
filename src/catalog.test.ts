import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  expandSlotFilter,
  itemSlots,
  loadCatalog,
  resolveCatalogEnchant,
  resolveCatalogItem,
  searchCatalog,
} from './catalog.js';

test('the item catalog covers the wowsims/forever equippable items and enchants', () => {
  const catalog = loadCatalog();
  assert.ok(catalog.items.length > 7000, `expected thousands of items, got ${catalog.items.length}`);
  assert.ok(catalog.enchants.length > 200);
  assert.equal(catalog.counts.items, catalog.items.length);
  for (const id of [12969, 280018, 276403, 13348, 647, 252484, 252483, 11815, 19019]) {
    const item = catalog.items.find((entry) => entry.id === id);
    assert.ok(item, `missing item ${id}`);
    assert.ok(item?.simlName, `item ${id} has no simlName`);
  }
});

test('searchCatalog resolves the Chinese alias table for popular items', () => {
  const cases: Array<[string, number]> = [
    ['横扫重锤', 12969],
    // Legacy / community zhCN names for Seeping Willow still resolve.
    ['渗柳木', 12969],
    ['渗柳', 12969],
    ['雷霆之蹄战锤', 280018],
    ['斩魔者', 13348],
    ['血色碎骨者', 276403],
    ['木喉外套', 252484],
    ['黎明护甲', 252483],
    ['正义之手', 11815],
    ['命运', 647],
    ['风剑', 19019],
  ];
  for (const [alias, id] of cases) {
    const result = searchCatalog({ query: alias, limit: 5 });
    assert.equal(result.items[0]?.id, id, `alias ${alias} should resolve to ${id}`);
  }
  const set = searchCatalog({ query: '光铸', limit: 10 });
  assert.ok(set.items.some((item) => item.name.startsWith('Lightforge')));
});

test('searchCatalog matches by SIML name, English name, item id and slot', () => {
  assert.equal(searchCatalog({ query: 'seeping_willow' }).items[0]?.id, 12969);
  assert.equal(searchCatalog({ query: 'Seeping Willow' }).items[0]?.id, 12969);
  assert.equal(searchCatalog({ query: '12969' }).items[0]?.id, 12969);

  const weapons = searchCatalog({ slot: 'main_hand', query: 'hammer', limit: 30 });
  assert.ok(weapons.items.length > 0);
  for (const item of weapons.items) {
    assert.ok(itemSlots(item).includes('main_hand'), `${item.name} does not fit main_hand`);
  }

  const rings = searchCatalog({ slot: 'finger1', limit: 10 });
  assert.ok(rings.items.length > 0);
  for (const item of rings.items) {
    assert.ok(itemSlots(item).includes('finger1'), `${item.name} is not a ring`);
  }

  const trinkets = searchCatalog({ slot: 'trinket2', query: 'justice' });
  assert.equal(trinkets.items[0]?.id, 11815);
});

test('searchCatalog returns enchants filtered by slot and query', () => {
  const byName = searchCatalog({ query: 'crusader', kind: 'enchants' });
  assert.ok(byName.enchants.some((enchant) => enchant.simlName === 'weapon_crusader'));

  const weapon = searchCatalog({ slot: 'main_hand', kind: 'enchants', query: 'crusader' });
  assert.equal(weapon.enchants[0]?.simlName, 'weapon_crusader');
  assert.ok(weapon.enchants[0]?.slots.includes('main_hand'));

  const boots = searchCatalog({ slot: 'feet', kind: 'enchants', limit: 50 });
  assert.ok(boots.enchants.length > 0);
  for (const enchant of boots.enchants) assert.ok(enchant.slots.includes('feet'));
});

test('resolveCatalogItem accepts names, SIML names, ids and aliases', () => {
  assert.equal(resolveCatalogItem({ item: 'seeping_willow' })?.id, 12969);
  assert.equal(resolveCatalogItem({ item: 'Seeping Willow' })?.id, 12969);
  assert.equal(resolveCatalogItem({ item: '12969' })?.id, 12969);
  assert.equal(resolveCatalogItem({ item: 12969 })?.id, 12969);
  assert.equal(resolveCatalogItem({ itemId: 647 })?.name, 'Destiny');
  assert.equal(resolveCatalogItem({ item: '渗柳木' })?.id, 12969);
  assert.equal(resolveCatalogItem({ item: 'definitely-not-an-item-xyz' }), null);
  assert.equal(resolveCatalogItem({}), null);
});

test('resolveCatalogEnchant resolves SIML names, effect ids and names', () => {
  assert.equal(resolveCatalogEnchant('weapon_crusader')?.id, 1900);
  assert.equal(resolveCatalogEnchant(1900)?.simlName, 'weapon_crusader');
  assert.equal(resolveCatalogEnchant('Crusader')?.simlName, 'weapon_crusader');
  assert.equal(resolveCatalogEnchant('none'), null);
  assert.equal(resolveCatalogEnchant(undefined), null);
});

test('expandSlotFilter maps ring/trinket/weapon families to exact slots', () => {
  assert.deepEqual(expandSlotFilter('finger1'), ['finger1', 'finger2']);
  assert.deepEqual(expandSlotFilter('trinket2'), ['trinket1', 'trinket2']);
  assert.deepEqual(expandSlotFilter('weapon'), ['main_hand', 'off_hand']);
  assert.deepEqual(expandSlotFilter('main_hand'), ['main_hand']);
  assert.equal(expandSlotFilter('all'), null);
  assert.equal(expandSlotFilter(''), null);
});

test('every catalog item and enchant has a non-empty Simplified Chinese nameZh', () => {
  const catalog = loadCatalog();
  for (const item of catalog.items) {
    assert.ok(typeof item.nameZh === 'string' && item.nameZh.trim().length > 0, `item ${item.id} ${item.name} has no nameZh`);
    assert.notEqual(item.nameZh, item.name, `item ${item.id} nameZh is still English`);
    assert.match(item.nameZh, /[\u4e00-\u9fff]/, `item ${item.id} ${item.nameZh} has no Chinese characters`);
  }
  for (const enchant of catalog.enchants) {
    assert.ok(typeof enchant.nameZh === 'string' && enchant.nameZh.trim().length > 0, `enchant ${enchant.simlName} has no nameZh`);
    assert.match(enchant.nameZh, /[\u4e00-\u9fff]/, `enchant ${enchant.simlName} ${enchant.nameZh} has no Chinese characters`);
  }
});

test('custom WoW Forever items and enchants carry the documented Chinese names', () => {
  const catalog = loadCatalog();
  const byId = new Map(catalog.items.map((item) => [item.id, item]));
  const expectedItems: Array<[number, string]> = [
    [12969, '横扫重锤'],
    [280018, '雷霆之蹄战锤'],
    [276403, '血色碎骨者'],
    [13348, '斩魔者'],
    [647, '命运'],
    [278217, '腐裂者维兰多'],
    [252484, '木喉外套'],
    [272411, '奥纹披风'],
    [272437, '自适应战斗助手'],
    [252483, '黎明护甲'],
    [11815, '正义之手'],
  ];
  for (const [id, zh] of expectedItems) {
    assert.equal(byId.get(id)?.nameZh, zh, `item ${id} should be ${zh}`);
  }
  // The English name / simlName are preserved.
  assert.equal(byId.get(12969)?.name, 'Seeping Willow');
  assert.equal(byId.get(12969)?.simlName, 'seeping_willow');

  const bySiml = new Map(catalog.enchants.map((enchant) => [enchant.simlName, enchant]));
  const expectedEnchants: Array<[string, string]> = [
    ['weapon_crusader', '武器 - 十字军'],
    ['chest_greater_stats', '胸甲 - 强效属性'],
    ['bracer_greater_spellpower', '护腕 - 强效法术能量'],
    ['gloves_holy_power', '手套 - 神圣能量'],
    ['boots_greater_agility', '靴子 - 强效敏捷'],
    ['cloak_agility', '披风 - 敏捷'],
    ['necklace_spell_power', '项链 - 法术能量'],
    ['arcanum_of_rapidity', '急速秘药'],
  ];
  for (const [simlName, zh] of expectedEnchants) {
    assert.equal(bySiml.get(simlName)?.nameZh, zh, `enchant ${simlName} should be ${zh}`);
  }
});

test('searchCatalog and resolvers find items and enchants by their Chinese names', () => {
  assert.equal(searchCatalog({ query: '命运' }).items[0]?.id, 647);
  assert.equal(searchCatalog({ query: '雷霆之蹄战锤' }).items[0]?.id, 280018);
  assert.equal(searchCatalog({ query: '正义之手' }).items[0]?.id, 11815);

  const enchant = searchCatalog({ query: '武器 - 十字军', kind: 'enchants' }).enchants[0];
  assert.equal(enchant?.simlName, 'weapon_crusader');
  assert.equal(enchant?.nameZh, '武器 - 十字军');

  assert.equal(resolveCatalogItem({ item: '命运' })?.id, 647);
  assert.equal(resolveCatalogItem({ item: '横扫重锤' })?.id, 12969);
  assert.equal(resolveCatalogItem({ item: '横扫重锤' })?.nameZh, '横扫重锤');
  // The legacy community name is kept as a secondary search alias.
  assert.equal(resolveCatalogItem({ item: '渗柳木' })?.id, 12969);
  assert.equal(resolveCatalogEnchant('武器 - 十字军')?.simlName, 'weapon_crusader');
  assert.equal(resolveCatalogEnchant('急速秘药')?.simlName, 'arcanum_of_rapidity');
});
