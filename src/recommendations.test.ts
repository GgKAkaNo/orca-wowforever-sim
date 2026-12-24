import assert from 'node:assert/strict';
import { test } from 'node:test';

import { recommendSlotItems } from './recommendations.js';

test('recommendSlotItems returns P1 2H weapons (no Naxx staves or Alliance R14) for Horde Ret Paladin', () => {
  const result = recommendSlotItems({
    slot: 'main_hand',
    spec: 'retribution_paladin',
    race: 'undead',
    currentItemId: 278217,
    limit: 12,
  });
  assert.equal(result.mode, 'recommended');
  assert.equal(result.items[0].id, 278217);
  assert.equal(result.items[0].tag, '当前');
  assert.ok(result.items.length >= 8);
  assert.ok(result.items.every((item) => item.ilvl <= 75), 'no Naxx/AQ ilvl>75 items');
  assert.ok(!result.items.some((item) => /grand_marshal/i.test(item.simlName ?? '')), 'no Alliance R14 for Undead');
  assert.ok(!result.items.some((item) => /法杖/.test(item.statsSummary)), 'no staves for Ret Paladin');
  assert.ok(result.items.some((item) => item.id === 272682 || item.id === 278678 || item.id === 280206));
});

test('recommendSlotItems returns relevant P1 chests for Horde Ret Paladin and excludes cloth / wrong faction', () => {
  const result = recommendSlotItems({
    slot: 'chest',
    spec: 'retribution_paladin',
    race: 'undead',
    limit: 10,
  });
  assert.equal(result.items.length, 10);
  assert.ok(!result.items.some((item) => /布甲/.test(item.statsSummary)));
  assert.ok(!result.items.some((item) => /field_marshal/i.test(item.simlName ?? '')));
  assert.ok(result.items.some((item) => item.id === 278452 || item.id === 252484 || item.id === 226973));
});

test('recommendSlotItems matches dual-wield 1H weapons for Fury Warrior', () => {
  const result = recommendSlotItems({
    slot: 'main_hand',
    spec: 'dps_warrior',
    race: 'undead',
    currentItemId: 17068, // Deathbringer (1H)
    limit: 10,
  });
  assert.equal(result.items[0].id, 17068);
  assert.ok(!result.items.some((item) => /双手/.test(item.statsSummary)), 'no 2H weapons when dual-wielding');
});
