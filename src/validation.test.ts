import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  InputValidationError,
  assertRaidSimRequest,
  assertSimlText,
  detectSimlMode,
  firstPlayerOf,
  isGearSlot,
  ITEM_SLOT_INDEX,
  validatePositiveInteger,
  validateShareLink,
} from './validation.js';

test('validateShareLink accepts a complete wowsims share URL', () => {
  const link = 'https://wowsims.com/forever/paladin/retribution/#eJyrVspPycxLt1LKKC0qLlGyUipKLUstSgEAcQYHGA==';
  assert.equal(validateShareLink(`  ${link}  `), link);
});

test('validateShareLink rejects links without a payload', () => {
  assert.throws(() => validateShareLink('https://wowsims.com/forever/'), InputValidationError);
  assert.throws(() => validateShareLink('https://wowsims.com/forever/#'), InputValidationError);
  assert.throws(() => validateShareLink(''), InputValidationError);
  assert.throws(() => validateShareLink('https://wowsims.com/forever/#abc'), InputValidationError);
});

test('validateShareLink rejects malformed payloads', () => {
  assert.throws(
    () => validateShareLink('https://wowsims.com/forever/#this has spaces in it'),
    /not valid base64/,
  );
  assert.throws(
    () => validateShareLink('https://wowsims.com/forever/#abc123#def456'),
    /more than one/,
  );
  assert.throws(() => validateShareLink(42), InputValidationError);
});

test('assertSimlText requires the SIML header and a spec line', () => {
  const ok = 'siml 1\nspec retribution_paladin\n\npriority:\n  cast holy_strike\n';
  assert.equal(assertSimlText(ok), ok);

  assert.throws(() => assertSimlText(''), /empty/);
  assert.throws(() => assertSimlText('spec retribution_paladin'), /siml 1/);
  assert.throws(() => assertSimlText('siml 1\npriority:\n  cast holy_strike'), /spec/);
  assert.throws(() => assertSimlText(undefined), InputValidationError);
});

test('detectSimlMode tells a full setup from a bare rotation', () => {
  assert.equal(
    detectSimlMode('siml 1\nspec retribution_paladin\n\nsettings:\n  race human\n\ngear:\n  main_hand destiny\n'),
    'setup',
  );
  assert.equal(
    detectSimlMode('siml 1\nspec retribution_paladin\ntalents "050050002-503"\n\ngear:\n'),
    'setup',
  );
  assert.equal(
    detectSimlMode('siml 1\nspec retribution_paladin\n\npriority:\n  cast holy_strike\n'),
    'rotation',
  );
});

test('gear slots map to the wowsims EquipmentSpec item indexes', () => {
  assert.equal(isGearSlot('main_hand'), true);
  assert.equal(isGearSlot('boots'), false);
  assert.equal(ITEM_SLOT_INDEX.main_hand, 14);
  assert.equal(ITEM_SLOT_INDEX.ranged, 16);
  assert.equal(Object.keys(ITEM_SLOT_INDEX).length, 17);
});

test('assertRaidSimRequest validates the protojson shape', () => {
  const request = {
    raid: { parties: [{ players: [{ class: 'ClassPaladin' }] }] },
    encounter: { duration: 180 },
    simOptions: { iterations: 1000, randomSeed: 1 },
  };
  assert.equal(assertRaidSimRequest(request), request);
  assert.deepEqual(firstPlayerOf(request), { class: 'ClassPaladin' });

  assert.throws(() => assertRaidSimRequest({ raid: {} }), /simOptions/);
  assert.throws(() => assertRaidSimRequest({ simOptions: { iterations: 1 } }), /raid/);
  assert.throws(
    () => assertRaidSimRequest({ raid: { parties: [] }, simOptions: { iterations: 1 } }),
    /non-empty/,
  );
  assert.throws(() => assertRaidSimRequest('[1,2,3]'), InputValidationError);
  assert.throws(() => assertRaidSimRequest('{not json'), /not valid JSON/);
});

test('validatePositiveInteger rejects zero, negatives and fractions', () => {
  assert.equal(validatePositiveInteger(5, 'iterations'), 5);
  assert.throws(() => validatePositiveInteger(0, 'iterations'), /positive integer/);
  assert.throws(() => validatePositiveInteger(-1, 'iterations'), /positive integer/);
  assert.throws(() => validatePositiveInteger(1.5, 'iterations'), /positive integer/);
  assert.throws(() => validatePositiveInteger('10', 'iterations'), /positive integer/);
});
