import assert from 'node:assert/strict';
import { test } from 'node:test';

import { applySimOverrides, prepareRaidSimRequest } from './sim-service.js';
import { InputValidationError } from './validation.js';

test('applySimOverrides replaces inline and section sim entries', () => {
  const inline = 'siml 1\nspec retribution_paladin\n\nsim: iterations 25000\n\npriority:\n  cast holy_strike\n';
  const edited = applySimOverrides(inline, { iterations: 500, seed: 7 });
  assert.match(edited, /^sim:$/m);
  assert.match(edited, /^\s+iterations 500$/m);
  assert.match(edited, /^\s+fixed_rng_seed 7$/m);
  assert.doesNotMatch(edited, /25000/);

  const section =
    'siml 1\nspec retribution_paladin\n\nsim:\n  iterations 25000\n  phase 2\n\ngear:\n  main_hand destiny\n';
  const edited2 = applySimOverrides(section, { iterations: 123 });
  assert.match(edited2, /^\s+iterations 123$/m);
  assert.match(edited2, /^\s+phase 2$/m);
  assert.doesNotMatch(edited2, /fixed_rng_seed/);
});

test('applySimOverrides creates a sim section when the setup has none', () => {
  const setup = 'siml 1\nspec retribution_paladin\n\ngear:\n  main_hand destiny\n';
  const edited = applySimOverrides(setup, { iterations: 250, seed: 99 });
  assert.match(edited, /\nsim:\n  iterations 250\n  fixed_rng_seed 99\n$/);
});

test('applySimOverrides returns the text unchanged without overrides and validates numbers', () => {
  const setup = 'siml 1\nspec retribution_paladin\n';
  assert.equal(applySimOverrides(setup, {}), setup);
  assert.throws(() => applySimOverrides(setup, { iterations: 0 }), InputValidationError);
  assert.throws(() => applySimOverrides(setup, { seed: -1 }), InputValidationError);
});

test('prepareRaidSimRequest applies iteration and seed overrides', () => {
  const request: Record<string, unknown> = {
    raid: { parties: [{ players: [{}] }] },
    simOptions: { iterations: 50, randomSeed: 1 },
  };
  prepareRaidSimRequest(request, { iterations: 500, seed: 42 });
  const options = request.simOptions as Record<string, unknown>;
  assert.equal(options.iterations, 500);
  assert.equal(options.randomSeed, 42);
});

test('prepareRaidSimRequest defaults missing iterations to 1000 but respects precision runs', () => {
  const empty: Record<string, unknown> = { simOptions: {} };
  const notes = prepareRaidSimRequest(empty, {});
  assert.equal((empty.simOptions as Record<string, unknown>).iterations, 1000);
  assert.equal(notes.length, 1);

  const precision: Record<string, unknown> = { simOptions: { precision: 5 } };
  const precisionNotes = prepareRaidSimRequest(precision, {});
  assert.equal((precision.simOptions as Record<string, unknown>).iterations, undefined);
  assert.equal(precisionNotes.length, 0);

  const existing: Record<string, unknown> = { simOptions: { iterations: 2500 } };
  prepareRaidSimRequest(existing, {});
  assert.equal((existing.simOptions as Record<string, unknown>).iterations, 2500);
});
