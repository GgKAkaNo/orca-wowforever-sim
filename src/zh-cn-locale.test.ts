import assert from 'node:assert/strict';
import { test } from 'node:test';

import { SPEC_JSON_FIELDS } from './share-link.js';
import {
  ACTION_LABELS,
  RACE_LABELS,
  SPEC_LABELS,
  SPELL_ID_ZH,
  SPELL_NAME_ZH,
  STAT_LABELS,
  localizeAction,
  localizeRace,
  localizeSpec,
  localizeSpellName,
  spellDisplayName,
} from './zh-cn-locale.js';

test('every wowsims/forever spec has a Simplified Chinese label', () => {
  for (const spec of Object.values(SPEC_JSON_FIELDS)) {
    assert.ok(SPEC_LABELS[spec], `missing SPEC_LABELS for ${spec}`);
  }
  assert.equal(localizeSpec('retribution_paladin'), '惩戒圣骑士');
  assert.equal(localizeSpec('holy_paladin'), '神圣圣骑士');
  assert.equal(localizeSpec('protection_paladin'), '防护圣骑士');
  assert.equal(localizeSpec('hunter'), '猎人');
  assert.equal(localizeSpec('unknown_spec'), 'unknown_spec');
  assert.equal(localizeSpec(undefined), undefined);
});

test('localizeRace accepts SIML names and Race* enum names', () => {
  assert.equal(localizeRace('human'), '人类');
  assert.equal(localizeRace('RaceHuman'), '人类');
  assert.equal(localizeRace('night_elf'), '暗夜精灵');
  assert.equal(localizeRace('RaceNightElf'), '暗夜精灵');
  assert.equal(localizeRace('RaceOrc'), '兽人');
  assert.equal(localizeRace('undead'), '亡灵');
  assert.equal(RACE_LABELS.tauren, '牛头人');
  assert.equal(RACE_LABELS.troll, '巨魔');
  assert.equal(RACE_LABELS.windshaper_skyborne, '御风天裔');
});

test('Retribution Paladin spells, procs and consumables have exact Chinese names', () => {
  const cases: Array<[string, string]> = [
    ['Seal of Command', '命令圣印'],
    ['Judgement of Command', '命令审判'],
    ['Seal of Righteousness', '正义圣印'],
    ['Judgement of Righteousness', '正义审判'],
    ['Seal of Fury', '愤怒圣印'],
    ['Judgement of Fury', '愤怒审判'],
    ['Windfury Totem', '风怒图腾'],
    ['Holy Strike', '神圣打击'],
    ['Crusader Strike', '十字军打击'],
    ['Consecration', '奉献'],
    ['Hammer of Wrath', '愤怒之锤'],
    ['Exorcism', '驱邪术'],
    ['Holy Shock', '神圣震击'],
    ['Holy Wrath', '神圣愤怒'],
    ['Flame Lash', '烈焰鞭笞'],
    ['Shadow Oil', '暗影之油'],
    ['Dragonbreath Chili', '龙息红椒'],
    ['Frost Oil', '冰霜之油'],
    ['Seeping Willow', '横扫重锤'],
    ['Shadow Bolt', '暗影箭'],
  ];
  for (const [name, zh] of cases) {
    assert.equal(localizeSpellName(name), zh, `${name} should be ${zh}`);
    assert.equal(SPELL_NAME_ZH[name], zh);
  }
  // Other classes' common abilities are covered too.
  for (const name of ['Heroic Strike', 'Sinister Strike', 'Frostbolt', 'Arcane Shot', 'Corruption', 'Smite', 'Wrath', 'Lightning Bolt', 'Stormstrike']) {
    assert.ok(SPELL_NAME_ZH[name], `missing ${name}`);
  }
});

test('spellDisplayName resolves spell ids, OtherAction ids, item ids and names', () => {
  assert.equal(spellDisplayName({ spellId: 25713 }), '正义圣印');
  assert.equal(spellDisplayName({ spellId: 20424 }), '命令圣印');
  assert.equal(spellDisplayName({ spellId: 20968 }), '命令审判');
  assert.equal(spellDisplayName({ spellId: 10333 }), '神圣打击');
  assert.equal(spellDisplayName({ spellId: 10610 }), '风怒图腾');
  assert.equal(spellDisplayName({ spellId: 1280349 }), '奉献');
  assert.equal(spellDisplayName({ spellId: 27655 }), '烈焰鞭笞');
  assert.equal(spellDisplayName({ spellId: 24239 }), '愤怒之锤');
  assert.equal(spellDisplayName({ spellId: 350026 }), '暗影箭');
  assert.equal(spellDisplayName({ spellId: 1260198 }), '墓穴之触');
  // Seeping Willow's proc (spell 17196) uses the official zhCN name 横扫重锤.
  assert.equal(SPELL_ID_ZH[17196], '横扫重锤');
  assert.equal(spellDisplayName({ spellId: 17196 }), '横扫重锤');
  assert.equal(spellDisplayName({ spellId: 1260189 }), '墓穴之触');
  assert.equal(spellDisplayName({ name: 'Touch of the Grave' }), '墓穴之触');
  assert.equal(spellDisplayName({ otherId: 'OtherActionAttack' }), '近战平砍');
  assert.equal(spellDisplayName({ itemId: 284868 }), '奥特兰克神圣手榴弹');
  assert.equal(spellDisplayName({ itemId: 10646 }), '地精工兵炸药');
  assert.equal(spellDisplayName({ itemId: 11815 }), '正义之手');
  assert.equal(spellDisplayName({ name: 'Flame Lash' }), '烈焰鞭笞');
  assert.equal(spellDisplayName({ nameZh: '已本地化' }), '已本地化');
  assert.equal(spellDisplayName({ name: 'Totally Unknown Spell' }), 'Totally Unknown Spell');
  assert.equal(localizeAction('OtherActionAttack'), '近战平砍');
  assert.ok(ACTION_LABELS.OtherActionMove);
  assert.ok(Object.keys(SPELL_ID_ZH).length > 1000);
  assert.ok(STAT_LABELS.strength && STAT_LABELS.attackPower && STAT_LABELS.meleeHit);
});
