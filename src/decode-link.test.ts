import assert from 'node:assert/strict';
import { test } from 'node:test';

import { detectSpecName, linkKind } from './tools/decode-link.js';

test('detectSpecName maps the protojson spec oneof key to a SIML spec name', () => {
  assert.equal(detectSpecName({ player: { retributionPaladin: {} } }), 'retribution_paladin');
  assert.equal(detectSpecName({ player: { dpsWarrior: {}, class: 'ClassWarrior' } }), 'dps_warrior');
  assert.equal(detectSpecName({ player: { hunter: {} } }), 'hunter');
});

test('detectSpecName returns null for settings without a spec field', () => {
  assert.equal(detectSpecName({ player: { race: 'RaceOrc', talentsString: '123' } }), null);
  assert.equal(detectSpecName({}), null);
  assert.equal(detectSpecName(null), null);
});

test('linkKind mirrors the engine: /raid/ links are raid settings', () => {
  assert.equal(linkKind('https://wowsims.com/forever/raid/#abc'), 'raid');
  assert.equal(linkKind('https://wowsims.com/forever/paladin/retribution/#abc'), 'individual');
});
