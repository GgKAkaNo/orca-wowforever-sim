import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  SimRunError,
  summarizeRaidSimResult,
  summarizeSimlSimResult,
} from './result-summary.js';

const raidResult = {
  raidMetrics: {
    dps: { avg: 1000, stdev: 50, min: 800, max: 1200 },
    parties: [
      {
        players: [
          {
            dps: { avg: 1000, stdev: 50 },
            actions: [
              {
                id: { spellId: 1, tag: 0, rank: 0 },
                isMelee: false,
                targets: [{ damage: 600_000, casts: 100, hits: 80, crits: 20, ticks: 0, critTicks: 0 }],
              },
              {
                id: { otherId: 'OtherActionAttack', tag: 14 },
                isMelee: true,
                isPassive: false,
                targets: [{ damage: 400_000, casts: 100, hits: 60, crits: 40 }],
              },
              {
                id: { spellId: 2, tag: 0, rank: 3 },
                isPassive: true,
                targets: [{ damage: 0, casts: 5, hits: 0, crits: 0, ticks: 10, critTicks: 5 }],
              },
            ],
          },
        ],
      },
    ],
  },
  iterationsDone: 100,
  avgIterationDuration: 60,
  error: null,
};

test('summarizeRaidSimResult extracts DPS and a sorted, share-scaled breakdown', () => {
  const summary = summarizeRaidSimResult(raidResult);
  assert.deepEqual(summary.dps, { mean: 1000, stdev: 50, min: 800, max: 1200 });
  assert.equal(summary.iterations, 100);
  assert.equal(summary.durationSeconds, 60);
  assert.equal(summary.players?.length, 1);
  assert.equal(summary.players?.[0].sharePct, 100);

  assert.equal(summary.spellsTotal, 3);
  const spells = summary.spells ?? [];
  assert.equal(spells.length, 3);
  // 60% of the damage -> 600 DPS, then 40% -> 400 DPS, then a zero-damage cast row.
  assert.equal(spells[0].spellId, 1);
  assert.equal(spells[0].dps, 600);
  assert.equal(spells[0].sharePct, 60);
  assert.equal(spells[0].castsPerIteration, 1);
  assert.equal(spells[0].critPct, 20);

  assert.equal(spells[1].otherId, 'OtherActionAttack');
  assert.equal(spells[1].dps, 400);
  assert.equal(spells[1].sharePct, 40);
  assert.equal(spells[1].critPct, 40);
  assert.equal(spells[1].isMelee, true);

  assert.equal(spells[2].spellId, 2);
  assert.equal(spells[2].isPassive, true);
  assert.equal(spells[2].critPct, 33.33);

  const totalShare = spells.reduce((sum, row) => sum + row.sharePct, 0);
  assert.ok(Math.abs(totalShare - 100) < 0.01);
});

test('summarizeRaidSimResult honours includeBreakdown and maxSpells', () => {
  const withoutBreakdown = summarizeRaidSimResult(raidResult, { includeBreakdown: false });
  assert.equal(withoutBreakdown.spells, undefined);

  const capped = summarizeRaidSimResult(raidResult, { maxSpells: 1 });
  assert.equal(capped.spells?.length, 1);
  assert.equal(capped.spellsTotal, 3);
});

test('summarizeRaidSimResult surfaces engine sim errors', () => {
  assert.throws(
    () => summarizeRaidSimResult({ ...raidResult, error: { message: 'boom\nStack Trace: xyz' } }),
    (error: unknown) => error instanceof SimRunError && /Sim failed: boom/.test(error.message),
  );
  assert.throws(() => summarizeRaidSimResult(null), SimRunError);
});

test('summarizeRaidSimResult aggregates pet actions under the pet name', () => {
  const withPet: any = structuredClone(raidResult);
  withPet.raidMetrics.parties[0].players[0] = {
    dps: { avg: 1000, stdev: 50 },
    actions: [
      { id: { spellId: 1 }, targets: [{ damage: 500_000, casts: 10, hits: 10, crits: 0 }] },
    ],
    pets: [
      { name: 'Wolf', actions: [{ id: { spellId: 9 }, targets: [{ damage: 500_000, casts: 5, hits: 5, crits: 0 }] }] },
    ],
  };
  const summary = summarizeRaidSimResult(withPet);
  const petRow = summary.spells?.find((row) => row.pet === 'Wolf');
  assert.ok(petRow, 'expected a breakdown row for the pet');
  assert.equal(petRow?.dps, 500);
});

const simlResult = {
  dps: { mean: 500, stdev: 25 },
  iterations: 1000,
  duration: 180.02,
  spells: [
    { id: { spellId: 20424 }, name: 'Seal of Command', dps: 150, casts: 0 },
    { id: { otherId: 'OtherActionAttack', tag: 14 }, dps: 350, casts: 50 },
  ],
  rows: { 'priorityList/0': { executions: 12.5 }, 'priorityList/1': { executions: 0, hidden: true } },
  timeline: [{ timeMs: 0, path: 'priorityList/0', label: 'Cast Holy Strike' }],
  character: {
    source: 'ui/specs/paladin/retribution/defaults.siml',
    race: 'RaceHuman',
    talents: '050050002-503',
    gear: 'default',
    warnings: ['a warning'],
  },
};

test('summarizeSimlSimResult maps spells, character and optional rows/timeline', () => {
  const summary = summarizeSimlSimResult(simlResult, { includeRows: true, includeTimeline: true });
  assert.deepEqual(summary.dps, { mean: 500, stdev: 25 });
  assert.equal(summary.iterations, 1000);
  assert.equal(summary.durationSeconds, 180.02);

  const spells = summary.spells ?? [];
  assert.equal(spells.length, 2);
  assert.equal(spells[0].otherId, 'OtherActionAttack');
  assert.equal(spells[0].dps, 350);
  assert.equal(spells[0].sharePct, 70);
  assert.equal(spells[0].castsPerIteration, 50);
  assert.equal(spells[1].name, 'Seal of Command');
  assert.equal(spells[1].spellId, 20424);
  assert.equal(spells[1].sharePct, 30);

  assert.equal(summary.character?.race, 'RaceHuman');
  assert.equal(summary.character?.talents, '050050002-503');
  assert.deepEqual(summary.warnings, ['a warning']);
  assert.equal(summary.rows?.['priorityList/0'].executions, 12.5);
  assert.equal(summary.rows?.['priorityList/1'].hidden, true);
  assert.equal(summary.timeline?.[0].label, 'Cast Holy Strike');
});

test('summarizeSimlSimResult omits rows/timeline unless requested and throws on error', () => {
  const plain = summarizeSimlSimResult(simlResult);
  assert.equal(plain.rows, undefined);
  assert.equal(plain.timeline, undefined);

  assert.throws(
    () => summarizeSimlSimResult({ error: 'priorityList/0: unknown-name: foo' }),
    (error: unknown) => error instanceof SimRunError && /unknown-name/.test(error.message),
  );
});

test('spell breakdown rows carry Simplified Chinese nameZh', () => {
  // siml sim style: English names + ids
  const siml = summarizeSimlSimResult(simlResult);
  const simlNames = (siml.spells ?? []).map((spell) => spell.nameZh);
  assert.ok(simlNames.includes('命令圣印'), `got ${JSON.stringify(simlNames)}`);
  assert.ok(simlNames.includes('近战平砍'), `got ${JSON.stringify(simlNames)}`);

  // raw RaidSimResult style: only ids
  const raid = summarizeRaidSimResult({
    raidMetrics: {
      dps: { avg: 1000, stdev: 10 },
      parties: [
        {
          players: [
            {
              dps: { avg: 1000, stdev: 10 },
              actions: [
                { id: { spellId: 20424 }, targets: [{ damage: 600_000, casts: 10, hits: 8, crits: 2 }] },
                { id: { otherId: 'OtherActionAttack', tag: 14 }, targets: [{ damage: 300_000, casts: 10, hits: 10, crits: 0 }] },
                { id: { itemId: 284868 }, targets: [{ damage: 100_000, casts: 1, hits: 1, crits: 0 }] },
              ],
            },
          ],
        },
      ],
    },
    iterationsDone: 10,
    avgIterationDuration: 60,
    error: null,
  });
  assert.equal(raid.spells?.[0].nameZh, '命令圣印');
  assert.equal(raid.spells?.[1].nameZh, '近战平砍');
  assert.equal(raid.spells?.[2].nameZh, '奥特兰克神圣手榴弹');
});
