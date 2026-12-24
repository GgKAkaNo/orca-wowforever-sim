import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { findWowSimCli } from './cli-runner.js';
import { GEAR_SLOTS } from './gear-slots.js';
import { DEFAULT_FIXTURE_PATH } from './paths.js';
import {
  DEFAULT_ENVIRONMENT,
  DEFAULT_PROFILE_ID,
  STATE_VERSION,
  activeProfile,
  addCandidates,
  applyCandidate,
  clearCandidates,
  createInitialState,
  createProfile,
  deleteProfile,
  equipItems,
  gearMapFromSiml,
  getPanelSnapshot,
  importShareLink,
  importSiml,
  loadState,
  parseStateJson,
  profileSiml,
  removeCandidate,
  renameProfile,
  replaceCandidates,
  runActiveSim,
  stateFilePath,
  switchProfile,
  updateEnvironment,
} from './panel-state.js';
import { computeGearStats } from './stats-summary.js';

const FIXTURE = fs.readFileSync(DEFAULT_FIXTURE_PATH, 'utf8');
const ENGINE_MISSING = findWowSimCli() === null;

const FURY_SHARE_LINK =
  'https://wowsims.com/forever/#eJyrYJa6wziLmS0gJ7EytYiDTaqZkYuN40GSxHthLhaOxTNAvOkBAtuTudg5zk9glPhsDWQc3sIv8ZiPi5NjsT9QRuIFSOzdakaJPgegnh9zGYHcj+sYQUawc7wGit/nA4rPuCAAJGeCyb9z+IHkViCbneMDUOUbPqA1/5JBNAvH6XWMSrwBj5MiviSsYmR57N6TuYtJ1tjA2MDUyNDYwMBI19DUwNTY0MDU0MDICEgZGD5ikpRgFuKS4pBiA+q/totRiFOKXYqVi5ljAi8AMTE8EA==';

async function withTempState<T>(fn: (env: NodeJS.ProcessEnv) => T | Promise<T>): Promise<T> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wowforever-state-test-'));
  const env = { ...process.env, WOWSIM_STATE_FILE: path.join(dir, 'workspace-state.json') };
  try {
    return await fn(env);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('createInitialState seeds the default Retribution Paladin profile and the four tested weapons', () => {
  const state = createInitialState();
  assert.equal(state.version, STATE_VERSION);
  assert.equal(state.updatedBy, 'init');
  assert.equal(state.profiles.length, 1);

  const profile = state.profiles[0];
  assert.equal(profile.id, DEFAULT_PROFILE_ID);
  assert.equal(state.activeProfileId, DEFAULT_PROFILE_ID);
  assert.equal(profile.spec, 'retribution_paladin');
  assert.equal(profile.race, 'human');
  assert.equal(profile.talents, '050050002-503-05233011201301351');
  assert.equal(Object.keys(profile.gear).length, 17);
  assert.deepEqual(profile.gear.main_hand, {
    item: 'destiny',
    itemId: 647,
    label: 'Destiny',
    enchant: 'weapon_crusader',
    nameZh: '命运',
    enchantZh: '武器 - 十字军',
    quality: 4,
  });
  assert.equal(profile.gear.off_hand.item, '');
  assert.equal(profile.name, '人类 惩戒骑·预团本');
  assert.equal(profile.specNameZh, '惩戒圣骑士');
  assert.equal(profile.raceNameZh, '人类');
  assert.equal(profile.gear.head.nameZh, '狮心头盔');
  assert.equal(profile.gear.head.enchantZh, '急速秘药');

  assert.deepEqual(
    profile.candidates.map((candidate) => candidate.itemId),
    [13348, 12969, 276403, 280018],
  );
  assert.ok(profile.candidates[0].label.includes('斩魔者'));
  assert.equal(profile.candidates[0].nameZh, '斩魔者');
  assert.equal(profile.candidates[0].enchantZh, '武器 - 十字军');
  assert.deepEqual(
    profile.candidates.map((candidate) => candidate.label),
    ['斩魔者', '横扫重锤', '血色碎骨者', '雷霆之蹄战锤'],
  );
  assert.equal(profile.candidates[1].nameZh, '横扫重锤');
  assert.equal(profile.candidates[1].quality, 3);
  assert.equal(profile.gear.main_hand.quality, 4);
  assert.equal(profile.candidates[0].slot, 'main_hand');
  assert.equal(profile.candidates[0].enchant, 'weapon_crusader');
  assert.equal(profile.candidates[0].dps, 912.65);
  assert.equal(profile.candidates[0].deltaPct, -1.76);

  assert.equal(profile.environment.iterations, 25000);
  assert.equal(profile.environment.seed, 1);
  assert.equal(profile.environment.fightDuration, 180);
  assert.equal(profile.environment.buffMode, 'raid');

  assert.equal(profile.lastSim?.mean, 928.99);
  assert.equal(profile.lastSim?.stdev, 54.55);
  assert.ok((profile.lastSim?.spells.length ?? 0) >= 10);
  assert.equal(profile.lastSim?.spells[0]?.nameZh, '近战平砍');
  assert.ok(profile.lastSim?.spells.some((spell) => spell.nameZh === '命令圣印'));
  assert.ok(profile.lastSim?.spells.some((spell) => spell.nameZh === '正义圣印'));
  assert.ok(profile.lastSim?.spells.some((spell) => spell.nameZh === '风怒图腾'));
  assert.ok(profile.lastSim?.spells.some((spell) => spell.nameZh === '奥特兰克神圣手榴弹'));
  assert.equal(profile.lastSim?.stats?.strength, 116);
});

test('computeGearStats sums item + enchant stats and the 8% melee hit cap', () => {
  const profile = createInitialState().profiles[0];
  const stats = computeGearStats(profile.gear);
  assert.equal(stats.itemCount, 16);
  assert.equal(stats.strength, 116);
  assert.equal(stats.agility, 16);
  assert.equal(stats.stamina, 86);
  assert.equal(stats.intellect, 96);
  assert.equal(stats.spellDamage, 150);
  assert.equal(stats.holyDamage, 20);
  assert.equal(stats.attackPower, 40);
  assert.equal(stats.hitRating, 60);
  assert.equal(stats.critRating, 98);
  assert.equal(stats.hasteRating, 0);
  assert.equal(stats.expertiseRating, 21);
  assert.equal(stats.expertisePct, 2.1);
  assert.equal(stats.meleeHitPct, 6);
  assert.equal(stats.meleeCritPct, 7);
  assert.equal(stats.meleeHitCapPct, 8);
  assert.equal(stats.meleeHitCapped, false);
  assert.equal(stats.source, 'gear');

  const withTalents = computeGearStats(profile.gear, { spec: profile.spec, talents: profile.talents });
  assert.equal(withTalents.meleeHitPct, 6);
  assert.equal(withTalents.talentMeleeHitPct, 3);
  assert.equal(withTalents.talentHitLabel, '精确 3/3');
  assert.equal(withTalents.totalMeleeHitPct, 9);
  assert.equal(withTalents.meleeHitCapped, true);
});

test('loadState creates the state file atomically when missing and keeps the default location override', async () => {
  await withTempState((env) => {
    const file = stateFilePath(env);
    assert.equal(file, env.WOWSIM_STATE_FILE);
    assert.equal(fs.existsSync(file), false);

    const first = loadState(env);
    assert.equal(fs.existsSync(file), true);
    assert.equal(first.updatedBy, 'init');

    const second = loadState(env);
    assert.deepEqual(second, first);
    // Only the state file remains — the temp file used for the atomic write is renamed away.
    assert.deepEqual(fs.readdirSync(path.dirname(file)), ['workspace-state.json']);
  });
});

test('parseStateJson rejects invalid JSON and wrong shapes', () => {
  assert.throws(() => parseStateJson('{not json'), /not valid JSON/);
  assert.throws(() => parseStateJson('{"version":1}'), /does not match/);
  assert.throws(() => parseStateJson('{"version":1,"activeProfileId":"x","profiles":[]}'), /does not match/);
});

test('equipItems updates the gear map, the setupSiml gear row and persists updatedBy', async () => {
  await withTempState((env) => {
    loadState(env);
    const state = equipItems(
      [{ slot: 'main_hand', item: 'seeping_willow', enchant: 'weapon_crusader' }],
      'chat',
      env,
    );
    assert.equal(state.updatedBy, 'chat');
    const profile = activeProfile(state);
    assert.equal(profile.gear.main_hand.item, 'seeping_willow');
    assert.equal(profile.gear.main_hand.itemId, 12969);
    assert.match(profile.setupSiml, /^  main_hand seeping_willow \+ weapon_crusader$/m);

    const reloaded = loadState(env);
    assert.equal(activeProfile(reloaded).gear.main_hand.item, 'seeping_willow');
    assert.equal(reloaded.updatedBy, 'chat');

    // null clears the enchant; the gear row drops the "+ enchant" part too.
    const cleared = equipItems([{ slot: 'main_hand', item: 'demonshear', enchant: null }], 'chat', env);
    assert.equal(activeProfile(cleared).gear.main_hand.enchant, undefined);
    assert.match(activeProfile(cleared).setupSiml, /^  main_hand demonshear$/m);
  });
});

test('equipItems rejects unknown items, wrong slots and empty input', async () => {
  await withTempState((env) => {
    loadState(env);
    assert.throws(() => equipItems([{ slot: 'main_hand', item: 'no_such_item_zzz' }], 'chat', env), /找不到/);
    assert.throws(() => equipItems([{ slot: 'off_hand', item: 'seeping_willow' }], 'chat', env), /不能装备到 off_hand/);
    assert.throws(() => equipItems([{ slot: 'hat' as never, item: 'destiny' }], 'chat', env), /未知装备部位/);
    assert.throws(() => equipItems([], 'chat', env), /至少一个/);
  });
});

test('updateEnvironment persists the environment and profileSiml applies it', async () => {
  await withTempState((env) => {
    loadState(env);
    const state = updateEnvironment(
      { iterations: 1000, seed: 7, fightDuration: 120, buffMode: 'solo' },
      'panel',
      env,
    );
    const profile = activeProfile(state);
    assert.deepEqual(profile.environment, { iterations: 1000, seed: 7, fightDuration: 120, buffMode: 'solo' });
    const siml = profileSiml(profile);
    assert.match(siml, /^\s+iterations 1000$/m);
    assert.match(siml, /^\s+fixed_rng_seed 7$/m);
    assert.match(siml, /^  duration 120$/m);
    assert.doesNotMatch(siml, /^raid_buffs:/m);
    assert.match(siml, /^gear:/m);

    assert.throws(() => updateEnvironment({ buffMode: 'group' as never }, 'panel', env), /solo/);
    assert.throws(() => updateEnvironment({ iterations: 0 }, 'panel', env), /positive integer/);
    assert.throws(() => updateEnvironment({}, 'panel', env), /没有可更新/);
  });
});

test('candidate pool: add (dedupe), apply, remove, replace and clear', async () => {
  await withTempState((env) => {
    loadState(env);
    const added = addCandidates(
      [{ label: '雷霆之怒', slot: 'main_hand', item: 'thunderfury', enchant: 'weapon_crusader' }],
      'chat',
      env,
    );
    const pool = activeProfile(added).candidates;
    assert.equal(pool.length, 5);
    const thunderfury = pool[4];
    assert.equal(thunderfury.itemId, 19019);
    assert.equal(thunderfury.item, 'thunderfury_blessed_blade_of_the_windseeker');
    assert.equal(thunderfury.dps, undefined);

    // The same slot/item/enchant merges instead of duplicating.
    const deduped = addCandidates(
      [{ slot: 'main_hand', item: 'thunderfury', enchant: 'weapon_crusader', notes: '重复加入' }],
      'chat',
      env,
    );
    assert.equal(activeProfile(deduped).candidates.length, 5);
    assert.equal(activeProfile(deduped).candidates[4].notes, '重复加入');

    const applied = applyCandidate(thunderfury.id, 'panel', env);
    assert.equal(activeProfile(applied).gear.main_hand.item, thunderfury.item);
    assert.match(activeProfile(applied).setupSiml, /^  main_hand thunderfury_blessed_blade_of_the_windseeker \+ weapon_crusader$/m);

    const removed = removeCandidate(thunderfury.id, 'panel', env);
    assert.equal(activeProfile(removed).candidates.length, 4);
    assert.throws(() => removeCandidate('missing', 'panel', env), /找不到候选/);

    const replaced = replaceCandidates(
      [{ slot: 'main_hand', item: 'demonshear', enchant: 'weapon_crusader' }],
      'chat',
      env,
    );
    assert.equal(activeProfile(replaced).candidates.length, 1);
    assert.equal(activeProfile(replaced).candidates[0].item, 'demonshear');

    const cleared = clearCandidates('chat', env);
    assert.equal(activeProfile(cleared).candidates.length, 0);
  });
});

test('profiles: create a copy, switch, rename, delete (never the last one)', async () => {
  await withTempState((env) => {
    loadState(env);
    const created = createProfile({ name: '测试配置' }, 'panel', env);
    assert.equal(created.profiles.length, 2);
    const copy = activeProfile(created);
    assert.notEqual(copy.id, DEFAULT_PROFILE_ID);
    assert.equal(copy.name, '测试配置');
    assert.equal(copy.gear.main_hand.item, 'destiny');
    assert.equal(copy.lastSim, undefined);
    // Candidates are cloned with the profile.
    assert.equal(copy.candidates.length, 4);

    const switched = switchProfile(DEFAULT_PROFILE_ID, 'panel', env);
    assert.equal(switched.activeProfileId, DEFAULT_PROFILE_ID);

    const renamed = renameProfile(copy.id, '重命名配置', 'panel', env);
    assert.equal(renamed.profiles.find((profile) => profile.id === copy.id)?.name, '重命名配置');

    const removed = deleteProfile(copy.id, 'panel', env);
    assert.equal(removed.profiles.length, 1);
    assert.equal(removed.activeProfileId, DEFAULT_PROFILE_ID);
    assert.throws(() => deleteProfile(DEFAULT_PROFILE_ID, 'panel', env), /至少保留一个/);
    assert.throws(() => switchProfile('missing-profile', 'panel', env), /找不到配置/);
  });
});

test('importSiml re-syncs gear from the SIML text and clears lastSim', async () => {
  await withTempState((env) => {
    loadState(env);
    const patched = FIXTURE.replace(/^  main_hand.*$/m, '  main_hand  seeping_willow + weapon_crusader');
    const state = importSiml(patched, { updatedBy: 'chat', env });
    const profile = activeProfile(state);
    assert.equal(profile.gear.main_hand.item, 'seeping_willow');
    assert.equal(profile.gear.main_hand.itemId, 12969);
    assert.equal(profile.gear.main_hand.enchant, 'weapon_crusader');
    assert.equal(profile.lastSim, undefined);
    assert.equal(profile.environment.iterations, 25000);
    assert.equal(profile.environment.fightDuration, 180);

    const text = profileSiml(profile);
    assert.match(text, /^  main_hand\s+seeping_willow \+ weapon_crusader$/m);

    const withNew = importSiml(patched, { name: '导入配置', createNew: true, env });
    assert.equal(withNew.profiles.length, 2);
    assert.equal(activeProfile(withNew).name, '导入配置');
    assert.equal(activeProfile(withNew).candidates.length, 0);

    assert.throws(() => importSiml('not siml', { env }), /siml 1/);
  });
});

test('gearMapFromSiml reads all 16 equipped rows of the fixture and fills the 17-slot map', () => {
  const map = gearMapFromSiml(FIXTURE);
  assert.equal(Object.keys(map).length, 17);
  const filled = Object.values(map).filter((entry) => entry.item !== '');
  assert.equal(filled.length, 16);
  assert.equal(map.head.item, 'lionheart_helm');
  assert.equal(map.head.itemId, 12640);
  assert.equal(map.off_hand.item, '');
});

test('getPanelSnapshot returns the active profile, gear stats and state file path', async () => {
  await withTempState((env) => {
    const snapshot = getPanelSnapshot(env);
    assert.equal(snapshot.activeProfile.id, DEFAULT_PROFILE_ID);
    assert.equal(snapshot.stats.strength, 116);
    assert.equal(snapshot.stateFile, env.WOWSIM_STATE_FILE);
  });
});

test('loadState hydrates an existing pre-localization state file in place', async () => {
  await withTempState((env) => {
    const file = stateFilePath(env);
    const state = createInitialState();
    const profile = state.profiles[0];

    // Simulate a state file saved before zhCN localization: no nameZh fields,
    // the old English default profile name and the old "<中文> <English>" labels.
    profile.name = 'Human 惩戒骑 · 预团本';
    delete profile.specNameZh;
    delete profile.raceNameZh;
    for (const slot of GEAR_SLOTS) {
      delete profile.gear[slot].nameZh;
      delete profile.gear[slot].enchantZh;
    }
    const oldLabels = ['斩魔者 Demonshear', '渗柳木 Seeping Willow', '血色碎骨者 Scarlet Bonebreaker', '雷霆之蹄战锤 Hammer of Thundering Hooves'];
    profile.candidates.forEach((candidate, index) => {
      candidate.label = oldLabels[index];
      delete candidate.nameZh;
      delete candidate.enchantZh;
    });
    for (const spell of profile.lastSim?.spells ?? []) delete spell.nameZh;
    fs.writeFileSync(file, JSON.stringify(state, null, 2), 'utf8');

    const loaded = loadState(env);
    const hydrated = loaded.profiles[0];
    assert.equal(hydrated.name, '人类 惩戒骑·预团本');
    assert.equal(hydrated.specNameZh, '惩戒圣骑士');
    assert.equal(hydrated.raceNameZh, '人类');
    assert.equal(hydrated.gear.main_hand.nameZh, '命运');
    assert.equal(hydrated.gear.main_hand.enchantZh, '武器 - 十字军');
    assert.equal(hydrated.gear.head.nameZh, '狮心头盔');
    assert.deepEqual(
      hydrated.candidates.map((candidate) => candidate.label),
      ['斩魔者', '横扫重锤', '血色碎骨者', '雷霆之蹄战锤'],
    );
    assert.equal(hydrated.candidates[0].nameZh, '斩魔者');
    assert.equal(hydrated.candidates[0].enchantZh, '武器 - 十字军');
    assert.equal(hydrated.lastSim?.spells[0]?.nameZh, '近战平砍');
    assert.ok(hydrated.lastSim?.spells.some((spell) => spell.nameZh === '命令圣印'));

    // The hydrated names are written back to the file without touching updatedBy.
    const onDisk = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(onDisk.profiles[0].name, '人类 惩戒骑·预团本');
    assert.equal(onDisk.profiles[0].gear.main_hand.nameZh, '命运');
    assert.equal(onDisk.updatedBy, 'init');
  });
});

test('hydrateCandidate renames a legacy 渗柳木 candidate (12969) to 横扫重锤', async () => {
  await withTempState((env) => {
    const file = stateFilePath(env);
    const state = createInitialState();
    const willow = state.profiles[0].candidates.find((candidate) => candidate.itemId === 12969);
    assert.ok(willow, 'expected the seeded Seeping Willow candidate');
    // Simulate a state file saved when Seeping Willow was named 渗柳木.
    willow.label = '渗柳木';
    willow.nameZh = '渗柳木';
    willow.quality = 3;
    fs.writeFileSync(file, JSON.stringify(state, null, 2), 'utf8');

    const hydrated = loadState(env).profiles[0].candidates.find((candidate) => candidate.itemId === 12969);
    assert.equal(hydrated?.label, '横扫重锤');
    assert.equal(hydrated?.nameZh, '横扫重锤');
    assert.equal(hydrated?.quality, 3);

    const onDisk = JSON.parse(fs.readFileSync(file, 'utf8'));
    const saved = onDisk.profiles[0].candidates.find((candidate: { itemId?: number }) => candidate.itemId === 12969);
    assert.equal(saved.label, '横扫重锤');
    assert.equal(saved.nameZh, '横扫重锤');
  });
});

test('hydrateProfile refreshes a stale cached lastSim.spells nameZh (17196: 渗柳木 -> 横扫重锤)', async () => {
  await withTempState((env) => {
    const file = stateFilePath(env);
    const state = createInitialState();
    state.profiles[0].lastSim = {
      mean: 928.99,
      stdev: 54.55,
      duration: 179.97,
      updatedAt: new Date().toISOString(),
      spells: [{ spellId: 17196, nameZh: '渗柳木', dps: 17.99, sharePct: 2.03 }],
    };
    fs.writeFileSync(file, JSON.stringify(state, null, 2), 'utf8');

    const hydrated = loadState(env).profiles[0].lastSim?.spells.find((spell) => spell.spellId === 17196);
    assert.equal(hydrated?.nameZh, '横扫重锤');

    const onDisk = JSON.parse(fs.readFileSync(file, 'utf8'));
    const saved = onDisk.profiles[0].lastSim.spells.find((spell: { spellId?: number }) => spell.spellId === 17196);
    assert.equal(saved.nameZh, '横扫重锤');
  });
});

test('runActiveSim runs wowsimcli on the active profile and stores lastSim', { skip: ENGINE_MISSING }, async () => {
  await withTempState(async (env) => {
    loadState(env);
    const state = await runActiveSim({ iterations: 60, seed: 1, updatedBy: 'chat', env });
    const profile = activeProfile(state);
    assert.ok(profile.lastSim, 'expected lastSim');
    assert.ok((profile.lastSim?.mean ?? 0) > 100);
    assert.ok((profile.lastSim?.stdev ?? 0) > 0);
    assert.ok(profile.lastSim?.updatedAt);
    assert.ok((profile.lastSim?.spells.length ?? 0) > 0);
    assert.ok(
      profile.lastSim?.spells.some((spell) => typeof spell.nameZh === 'string' && spell.nameZh.length > 0),
      'expected Chinese spell names on lastSim.spells',
    );
    assert.equal(profile.lastSim?.stats?.meleeHitCapPct, 8);
    // One-off overrides are not persisted into the environment.
    assert.equal(profile.environment.iterations, 25000);
    assert.equal(state.updatedBy, 'chat');
  });
});

test('importShareLink explains why an old spec-less link cannot be imported', { skip: ENGINE_MISSING }, async () => {
  await withTempState(async (env) => {
    loadState(env);
    await assert.rejects(
      () => importShareLink(FURY_SHARE_LINK, { updatedBy: 'chat', env }),
      /无法转换为 SIML|do not name a spec/,
    );
  });
});
