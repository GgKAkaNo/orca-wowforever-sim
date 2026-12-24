import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

import { DEFAULT_FIXTURE_PATH } from './paths.js';
import {
  applyEnvironmentToSiml,
  formatGearValue,
  parseGearRows,
  parseSimlFields,
  removeSimlSection,
  setEncounterDuration,
  splitGearValue,
} from './siml-edit.js';

const FIXTURE = fs.readFileSync(DEFAULT_FIXTURE_PATH, 'utf8');

test('parseGearRows reads the 17-slot gear rows of the fixture', () => {
  const rows = parseGearRows(FIXTURE);
  assert.deepEqual(rows.main_hand, { item: 'destiny', enchant: 'weapon_crusader' });
  assert.deepEqual(rows.head, { item: 'lionheart_helm', enchant: 'arcanum_of_rapidity' });
  assert.deepEqual(rows.finger1, { item: 'don_julios_band' });
  assert.deepEqual(rows.ranged, { item: 'libram_of_fervor' });
  assert.equal(rows.off_hand, undefined);
});

test('parseSimlFields extracts spec, race, talents, sim settings and fight duration', () => {
  const fields = parseSimlFields(FIXTURE);
  assert.equal(fields.spec, 'retribution_paladin');
  assert.equal(fields.race, 'human');
  assert.equal(fields.talents, '050050002-503-05233011201301351');
  assert.equal(fields.iterations, 25000);
  assert.equal(fields.fightDuration, 180);
  assert.equal(fields.seed, undefined);
});

test('setEncounterDuration edits the duration line and creates the section when missing', () => {
  const edited = setEncounterDuration(FIXTURE, 120);
  assert.match(edited, /^  duration 120$/m);
  assert.doesNotMatch(edited, /duration 180/);
  assert.match(edited, /^  duration_variation 5$/m);

  const created = setEncounterDuration('siml 1\nspec retribution_paladin\n', 90);
  assert.match(created, /\nencounter:\n  duration 90\n$/);
});

test('removeSimlSection drops one section and its indented body', () => {
  const edited = removeSimlSection(FIXTURE, 'raid_buffs');
  assert.doesNotMatch(edited, /^raid_buffs:/m);
  assert.match(edited, /^debuffs:/m);
  assert.match(edited, /^party_buffs:/m);
  // Removing a missing section is a no-op.
  assert.equal(removeSimlSection(edited, 'nope'), edited);
});

test('applyEnvironmentToSiml applies iterations, seed, duration and buff mode', () => {
  const solo = applyEnvironmentToSiml(FIXTURE, {
    iterations: 1000,
    seed: 7,
    fightDuration: 120,
    buffMode: 'solo',
  });
  assert.match(solo, /^\s+iterations 1000$/m);
  assert.match(solo, /^\s+fixed_rng_seed 7$/m);
  assert.match(solo, /^  duration 120$/m);
  for (const section of ['buffs', 'party_buffs', 'raid_buffs', 'debuffs']) {
    assert.doesNotMatch(solo, new RegExp(`^${section}:`, 'm'), `${section} should be stripped in solo mode`);
  }
  // The gear/priority sections survive untouched.
  assert.match(solo, /^gear:/m);
  assert.match(solo, /^priority:/m);

  const raid = applyEnvironmentToSiml(FIXTURE, { buffMode: 'raid' });
  assert.match(raid, /^raid_buffs:/m);
  assert.match(raid, /^debuffs:/m);
});

test('splitGearValue and formatGearValue round-trip', () => {
  assert.deepEqual(splitGearValue('destiny + weapon_crusader'), { item: 'destiny', enchant: 'weapon_crusader' });
  assert.deepEqual(splitGearValue('don_julios_band'), { item: 'don_julios_band' });
  assert.equal(formatGearValue({ item: 'destiny', enchant: 'weapon_crusader' }), 'destiny + weapon_crusader');
  assert.equal(formatGearValue({ item: 'don_julios_band' }), 'don_julios_band');
  assert.equal(formatGearValue({ item: 'destiny', enchant: '' }), 'destiny');
});
