/**
 * End-to-end test: spawn `node dist/index.js` as an MCP stdio server, talk to
 * it with the official SDK client, list the tools and run real wowsimcli
 * simulations from the level-60 Retribution Paladin fixture.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

import { PACKAGE_ROOT, findWowSimCli } from './cli-runner.js';

const ENGINE = findWowSimCli();
const ENGINE_MISSING = ENGINE === null;
const FIXTURE = path.join(PACKAGE_ROOT, 'tests', 'fixtures', 'retribution-paladin.siml');
const SETUP_SIML = fs.readFileSync(FIXTURE, 'utf8');

// A real Fury warrior share-link payload from wowsims/forever
// (ui/features/import-export/exporters/link.test.ts, OLDER_FURY_HASH).
const FURY_SHARE_LINK =
  'https://wowsims.com/forever/#eJyrYJa6wziLmS0gJ7EytYiDTaqZkYuN40GSxHthLhaOxTNAvOkBAtuTudg5zk9glPhsDWQc3sIv8ZiPi5NjsT9QRuIFSOzdakaJPgegnh9zGYHcj+sYQUawc7wGit/nA4rPuCAAJGeCyb9z+IHkViCbneMDUOUbPqA1/5JBNAvH6XWMSrwBj5MiviSsYmR57N6TuYtJ1tjA2MDUyNDYwMBI19DUwNTY0MDU0MDICEgZGD5ikpRgFuKS4pBiA+q/totRiFOKXYqVi5ljAi8AMTE8EA==';

let client: Client;
let stateDir: string;

function contentOf(result: Awaited<ReturnType<Client['callTool']>>): any {
  const content = result.content as Array<{ type: string; text?: string }>;
  assert.ok(Array.isArray(content) && content.length > 0, 'tool result has no content');
  assert.equal(content[0].type, 'text');
  return JSON.parse(content[0].text ?? '');
}

before(async () => {
  stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wowforever-e2e-state-'));
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (typeof value === 'string') env[key] = value;
  }
  env.WOWSIM_STATE_FILE = path.join(stateDir, 'workspace-state.json');
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [path.join(PACKAGE_ROOT, 'dist', 'index.js')],
    cwd: PACKAGE_ROOT,
    env,
    stderr: 'ignore',
  });
  client = new Client({ name: 'wowforever-sim-e2e', version: '0.0.0' });
  await client.connect(transport);
});

after(async () => {
  await client?.close();
  if (stateDir) fs.rmSync(stateDir, { recursive: true, force: true });
});

test('tools/list exposes the eight wowforever-sim tools', async () => {
  const { tools } = await client.listTools();
  const names = tools.map((tool) => tool.name).sort();
  assert.deepEqual(names, [
    'wowsim_compare_gear',
    'wowsim_decode_link',
    'wowsim_get_panel_state',
    'wowsim_run_json',
    'wowsim_run_siml',
    'wowsim_search_items',
    'wowsim_set_panel_state',
    'wowsim_status',
  ]);
  const runSiml = tools.find((tool) => tool.name === 'wowsim_run_siml');
  assert.ok(runSiml?.inputSchema, 'wowsim_run_siml should publish an input schema');
  assert.ok(runSiml?.description && runSiml.description.length > 20);
});

test('wowsim_search_items resolves the item catalog by alias, slot and query', async () => {
  const result = await client.callTool({
    name: 'wowsim_search_items',
    arguments: { query: '横扫重锤' },
  });
  assert.notEqual(result.isError, true, JSON.stringify(result));
  const payload = contentOf(result);
  assert.equal(payload.ok, true);
  assert.equal(payload.items[0].id, 12969);
  assert.equal(payload.items[0].simlName, 'seeping_willow');
  assert.equal(payload.items[0].nameZh, '横扫重锤');

  // Legacy community alias still finds the same item.
  const legacy = contentOf(
    await client.callTool({
      name: 'wowsim_search_items',
      arguments: { query: '渗柳木' },
    }),
  );
  assert.equal(legacy.items[0].id, 12969);
  assert.equal(legacy.items[0].nameZh, '横扫重锤');

  const weapons = contentOf(
    await client.callTool({
      name: 'wowsim_search_items',
      arguments: { slot: 'main_hand', query: 'hammer', limit: 5 },
    }),
  );
  assert.ok(weapons.items.length > 0);
  for (const item of weapons.items) {
    const slots: string[] = item.slots ?? [item.slot];
    assert.ok(slots.includes('main_hand'));
  }

  const enchants = contentOf(
    await client.callTool({
      name: 'wowsim_search_items',
      arguments: { query: 'crusader', kind: 'enchants' },
    }),
  );
  assert.ok(enchants.enchants.some((enchant: { simlName: string }) => enchant.simlName === 'weapon_crusader'));
});

test('wowsim_get_panel_state reads the seeded default profile and 17 slots', async () => {
  const result = await client.callTool({ name: 'wowsim_get_panel_state', arguments: {} });
  assert.notEqual(result.isError, true, JSON.stringify(result));
  const payload = contentOf(result);
  assert.equal(payload.ok, true);
  assert.equal(payload.activeProfileId, 'retribution-prebis');
  assert.equal(payload.activeProfile.spec, 'retribution_paladin');
  assert.equal(payload.activeProfile.race, 'human');
  assert.equal(payload.activeProfile.candidates.length, 4);
  assert.equal(payload.activeProfile.lastSim.mean, 928.99);
  assert.equal(payload.equipped.length, 17);
  const mainHand = payload.equipped.find((row: { slot: string }) => row.slot === 'main_hand');
  assert.equal(mainHand?.item, 'destiny');
  assert.equal(mainHand?.enchant, 'weapon_crusader');
  assert.equal(payload.stats.meleeHitCapPct, 8);
  assert.equal(payload.stats.meleeHitPct, 6);
  assert.equal(payload.stats.talentMeleeHitPct, 3);
  assert.equal(payload.stats.totalMeleeHitPct, 9);
  assert.equal(payload.stats.meleeHitCapped, true);
});

test('wowsim_set_panel_state equips gear, adds a candidate and runs a real sim', { skip: ENGINE_MISSING }, async () => {
  const equip = contentOf(
    await client.callTool({
      name: 'wowsim_set_panel_state',
      arguments: {
        action: 'equip',
        slot: 'main_hand',
        item: 'seeping_willow',
        enchant: 'weapon_crusader',
      },
    }),
  );
  assert.equal(equip.ok, true);
  assert.equal(equip.state.updatedBy, 'chat');
  assert.equal(equip.snapshot.activeProfile.gear.main_hand.item, 'seeping_willow');
  const equippedMain = equip.snapshot.equipped.find((row: { slot: string }) => row.slot === 'main_hand');
  assert.equal(equippedMain?.item, 'seeping_willow');
  assert.equal(equippedMain?.itemId, 12969);

  const added = contentOf(
    await client.callTool({
      name: 'wowsim_set_panel_state',
      arguments: {
        action: 'add_candidates',
        candidates: [
          { label: '雷霆之怒', slot: 'main_hand', item: 'thunderfury', enchant: 'weapon_crusader' },
        ],
      },
    }),
  );
  assert.equal(added.snapshot.activeProfile.candidates.length, 5);

  const ran = contentOf(
    await client.callTool({
      name: 'wowsim_set_panel_state',
      arguments: { action: 'set_environment', environment: { iterations: 80 }, run_sim: true },
    }),
  );
  assert.equal(ran.state.updatedBy, 'chat');
  assert.equal(ran.snapshot.activeProfile.environment.iterations, 80);
  assert.ok(ran.snapshot.activeProfile.lastSim.mean > 100);
  assert.ok(ran.snapshot.activeProfile.lastSim.spells.length > 0);
});

test('wowsim_set_panel_state reports validation errors for bad input', async () => {
  const result = await client.callTool({
    name: 'wowsim_set_panel_state',
    arguments: { action: 'equip', slot: 'main_hand', item: 'definitely-not-an-item-xyz' },
  });
  assert.equal(result.isError, true);
  const payload = contentOf(result);
  assert.equal(payload.ok, false);
  assert.equal(payload.error.type, 'validation');
});

test('wowsim_status reports an installed engine when wowsimcli is present', { skip: ENGINE_MISSING }, async () => {
  const result = await client.callTool({ name: 'wowsim_status', arguments: {} });
  assert.notEqual(result.isError, true);
  const payload = contentOf(result);
  assert.equal(payload.ok, true);
  assert.equal(payload.installed, true);
  assert.match(String(payload.version), /^v\d+\.\d+\.\d+/);
  assert.equal(payload.capabilities.simJson, true);
  assert.equal(payload.capabilities.siml, true);
  assert.equal(payload.capabilities.decodeLink, true);
});

test('wowsim_decode_link rejects a malformed share link', async () => {
  const result = await client.callTool({
    name: 'wowsim_decode_link',
    arguments: { link: 'https://wowsims.com/forever/' },
  });
  assert.equal(result.isError, true);
  const payload = contentOf(result);
  assert.equal(payload.ok, false);
  assert.equal(payload.error.type, 'validation');
  assert.match(payload.error.message, /#/);
});

test('wowsim_decode_link decodes a real wowsims.com/forever share link', { skip: ENGINE_MISSING }, async () => {
  const result = await client.callTool({
    name: 'wowsim_decode_link',
    arguments: { link: FURY_SHARE_LINK },
  });
  assert.notEqual(result.isError, true, JSON.stringify(result));
  const payload = contentOf(result);
  assert.equal(payload.ok, true);
  assert.equal(payload.kind, 'individual');
  assert.equal(payload.config.player.race, 'RaceOrc');
  assert.equal(payload.config.player.talentsString, '30305213002-15053105102210501');
  assert.equal(payload.config.player.equipment.items.length, 17);
});

test('wowsim_decode_link explains when an old link cannot be printed as SIML', { skip: ENGINE_MISSING }, async () => {
  const result = await client.callTool({
    name: 'wowsim_decode_link',
    arguments: { link: FURY_SHARE_LINK, include_siml: true },
  });
  assert.notEqual(result.isError, true, JSON.stringify(result));
  const payload = contentOf(result);
  assert.equal(payload.siml, undefined);
  assert.ok(
    Array.isArray(payload.notes) && payload.notes.some((note: string) => /do not name a spec/.test(note)),
    `expected a spec note, got ${JSON.stringify(payload.notes)}`,
  );
});

test('wowsim_run_siml runs a real level-60 Retribution Paladin setup', { skip: ENGINE_MISSING }, async () => {
  const result = await client.callTool({
    name: 'wowsim_run_siml',
    arguments: { siml: SETUP_SIML, iterations: 150, seed: 1, max_spells: 5 },
  });
  assert.notEqual(result.isError, true, JSON.stringify(result));
  const payload = contentOf(result);
  assert.equal(payload.ok, true);
  assert.equal(payload.mode, 'setup');
  assert.equal(payload.iterations, 150);
  assert.ok(payload.dps.mean > 100, `unexpected DPS ${payload.dps.mean}`);
  assert.ok(payload.dps.stdev > 0);
  assert.ok(payload.durationSeconds > 100);
  assert.ok(Array.isArray(payload.spells) && payload.spells.length > 0);
  assert.ok(payload.spells.length <= 5);
  assert.equal(payload.players.length, 1);
});

function buildRaidSimRequestFromFixture(): Record<string, unknown> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wowforever-sim-e2e-'));
  try {
    const file = path.join(dir, 'setup.siml');
    fs.writeFileSync(file, SETUP_SIML, 'utf8');
    const stdout = execFileSync(ENGINE!.path, ['siml', 'parse', '-json', file], {
      encoding: 'utf8',
      maxBuffer: 128 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const settings = JSON.parse(stdout);
    return {
      raid: {
        parties: [{ players: [settings.player], buffs: settings.partyBuffs ?? {} }],
        buffs: settings.raidBuffs ?? {},
        debuffs: settings.debuffs ?? {},
      },
      encounter: settings.encounter,
      simOptions: { iterations: 150, randomSeed: 1 },
      type: 'SimTypeIndividual',
    };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('wowsim_run_json runs a real RaidSimRequest built from the fixture', { skip: ENGINE_MISSING }, async () => {
  const request = buildRaidSimRequestFromFixture();
  const result = await client.callTool({
    name: 'wowsim_run_json',
    arguments: { request, iterations: 150, seed: 1, max_spells: 3 },
  });
  assert.notEqual(result.isError, true, JSON.stringify(result));
  const payload = contentOf(result);
  assert.equal(payload.ok, true);
  assert.equal(payload.iterations, 150);
  assert.ok(payload.dps.mean > 100, `unexpected DPS ${payload.dps.mean}`);
  assert.ok(Array.isArray(payload.spells) && payload.spells.length > 0);
  assert.ok(payload.spells.length <= 3);
});

test('wowsim_compare_gear ranks weapon variants by DPS', { skip: ENGINE_MISSING }, async () => {
  const result = await client.callTool({
    name: 'wowsim_compare_gear',
    arguments: {
      base: SETUP_SIML,
      base_label: 'Destiny (base)',
      iterations: 150,
      seed: 1,
      variants: [
        { label: 'Seeping Willow', slot: 'main_hand', item: 'seeping_willow + weapon_crusader' },
        { label: 'Demonshear', slot: 'main_hand', item: 'demonshear + weapon_crusader' },
      ],
    },
  });
  assert.notEqual(result.isError, true, JSON.stringify(result));
  const payload = contentOf(result);
  assert.equal(payload.ok, true);
  assert.equal(payload.rows.length, 3);

  const rows: Array<{ label: string; dps: number; deltaDps: number; deltaPct: number; isBase?: boolean }> = payload.rows;
  assert.deepEqual(
    rows.map((row) => row.label).sort(),
    ['Demonshear', 'Destiny (base)', 'Seeping Willow'],
  );
  for (let i = 1; i < rows.length; i++) {
    assert.ok(rows[i - 1].dps >= rows[i].dps, 'rows must be sorted by DPS descending');
  }
  const baseRow = rows.find((row) => row.isBase);
  assert.ok(baseRow, 'base row should be marked isBase');
  assert.equal(baseRow?.deltaDps, 0);
  assert.equal(baseRow?.deltaPct, 0);
  for (const row of rows) {
    assert.ok(Math.abs(row.deltaDps - (row.dps - baseRow!.dps)) < 0.011, `deltaDps mismatch for ${row.label}`);
  }
});

test('wowsim_run_siml reports validation errors as structured tool errors', async () => {
  const result = await client.callTool({
    name: 'wowsim_run_siml',
    arguments: { siml: 'not siml at all' },
  });
  assert.equal(result.isError, true);
  const payload = contentOf(result);
  assert.equal(payload.ok, false);
  assert.equal(payload.error.type, 'validation');
});
