import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  applyGearSlotToRequest,
  applySimlGearSlot,
  applyTextReplacements,
  buildComparison,
} from './compare.js';
import { InputValidationError } from './validation.js';

const SIML = `siml 1
spec retribution_paladin

settings:
  race human

gear:
  head       lionheart_helm + arcanum_of_rapidity
  main_hand  destiny + weapon_crusader
  ranged     libram_of_fervor

priority:
  cast holy_strike
`;

test('applySimlGearSlot replaces an existing slot row in place', () => {
  const edited = applySimlGearSlot(SIML, 'main_hand', 'seeping_willow + weapon_crusader');
  assert.match(edited, /^  main_hand seeping_willow \+ weapon_crusader$/m);
  assert.match(edited, /^  head       lionheart_helm \+ arcanum_of_rapidity$/m);
  assert.doesNotMatch(edited, /destiny/);
});

test('applySimlGearSlot inserts a slot that is missing from the gear section', () => {
  const edited = applySimlGearSlot(SIML, 'trinket2', 'heart_of_wyrmthalak');
  const gearBlock = edited.slice(edited.indexOf('gear:'), edited.indexOf('priority:'));
  assert.match(gearBlock, /^  trinket2 heart_of_wyrmthalak$/m);
  assert.match(gearBlock, /^  main_hand  destiny \+ weapon_crusader$/m);
});

test('applySimlGearSlot supports a bare x.gear.siml slot list', () => {
  const gearFile = 'siml 1\n\nhead       lionheart_helm\nmain_hand  destiny + weapon_crusader\n';
  const edited = applySimlGearSlot(gearFile, 'main_hand', 'demonshear');
  assert.match(edited, /^main_hand demonshear$/m);
});

test('applySimlGearSlot rejects SIML without a gear section', () => {
  assert.throws(
    () => applySimlGearSlot('siml 1\nspec retribution_paladin\n\npriority:\n  cast holy_strike\n', 'main_hand', 'demonshear'),
    InputValidationError,
  );
  assert.throws(() => applySimlGearSlot(SIML, 'main_hand', '  '), InputValidationError);
});

test('applyTextReplacements is literal and supports first-only replacement', () => {
  assert.equal(applyTextReplacements('a-b-a', [{ find: 'a', replace: 'X' }]), 'X-b-X');
  assert.equal(applyTextReplacements('a-b-a', [{ find: 'a', replace: 'X', all: false }]), 'X-b-a');
  // `$&` and friends must stay literal.
  assert.equal(applyTextReplacements('abc', [{ find: 'b', replace: '$&$1' }]), 'a$&$1c');
  assert.throws(() => applyTextReplacements('abc', [{ find: '', replace: 'x' }]), InputValidationError);
});

function sampleRequest(): Record<string, unknown> {
  return {
    raid: {
      parties: [
        {
          players: [
            {
              class: 'ClassPaladin',
              equipment: { items: [{ id: 1 }, {}, { id: 647, enchant: 1234 }] },
            },
          ],
        },
      ],
    },
    encounter: { duration: 180 },
    simOptions: { iterations: 1000, randomSeed: 1 },
  };
}

test('applyGearSlotToRequest patches equipment.items by slot index', () => {
  const request = sampleRequest();
  applyGearSlotToRequest(request, 'main_hand', 12969);
  const items = (request.raid as any).parties[0].players[0].equipment.items as Record<string, unknown>[];

  assert.deepEqual(items[14], { id: 12969 });
  assert.deepEqual(items[0], { id: 1 });

  // Keeps the previous enchant unless an explicit enchant is given.
  applyGearSlotToRequest(request, 'ranged', 13209);
  assert.deepEqual(items[16], { id: 13209 });

  applyGearSlotToRequest(request, 'ranged', 13209, { enchant: 0 });
  assert.deepEqual(items[16], { id: 13209, enchant: 0 });
});

test('applyGearSlotToRequest validates item ids and players', () => {
  const request = sampleRequest();
  assert.throws(() => applyGearSlotToRequest(request, 'main_hand', 0), /positive numeric item id/);
  assert.throws(() => applyGearSlotToRequest(request, 'main_hand', 12.5), InputValidationError);
  assert.throws(() => applyGearSlotToRequest(request, 'main_hand', 12969, { playerIndex: 3 }), /no player/);
});

test('buildComparison sorts by DPS and computes deltas against the base', () => {
  const rows = buildComparison(
    { label: 'Base', dps: 1000, dpsStdev: 50, iterations: 1000 },
    [
      { label: 'Seeping Willow', dps: 1050, dpsStdev: 40, iterations: 1000 },
      { label: 'Demonshear', dps: 900, dpsStdev: 45, iterations: 1000 },
      { label: 'Broken', error: 'unknown item' },
    ],
  );

  assert.deepEqual(
    rows.map((row) => row.label),
    ['Seeping Willow', 'Base', 'Demonshear', 'Broken'],
  );
  assert.deepEqual(
    rows.map((row) => row.rank),
    [1, 2, 3, 4],
  );

  const willow = rows[0];
  assert.equal(willow.dps, 1050);
  assert.equal(willow.deltaDps, 50);
  assert.equal(willow.deltaPct, 5);

  const base = rows[1];
  assert.equal(base.isBase, true);
  assert.equal(base.deltaDps, 0);
  assert.equal(base.deltaPct, 0);

  const demonshear = rows[2];
  assert.equal(demonshear.deltaDps, -100);
  assert.equal(demonshear.deltaPct, -10);

  const broken = rows[3];
  assert.equal(broken.dps, undefined);
  assert.equal(broken.error, 'unknown item');
});

test('buildComparison keeps the base first on a DPS tie and guards a zero base', () => {
  const tied = buildComparison({ label: 'Base', dps: 500 }, [
    { label: 'Tie', dps: 500 },
    { label: 'Better', dps: 501 },
  ]);
  assert.deepEqual(
    tied.map((row) => row.label),
    ['Better', 'Base', 'Tie'],
  );
  assert.equal(tied[0].deltaPct, 0.2);

  const zeroBase = buildComparison({ label: 'Base', dps: 0 }, [{ label: 'Other', dps: 10 }]);
  const other = zeroBase.find((row) => row.label === 'Other');
  assert.equal(other?.deltaPct, 0);
});
