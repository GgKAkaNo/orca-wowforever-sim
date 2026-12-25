import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { assert, mountWorker, test } from 'orca/testing'

import * as main from './worker'

// Point the shared state at a throwaway file so tests never touch the real workspace state.
const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wowforever-panel-test-'))
const stateFile = path.join(stateDir, 'workspace-state.json')
process.env.WOWSIM_STATE_FILE = stateFile

function freshState(): void {
  try {
    fs.rmSync(stateFile, { force: true })
  } catch {
    /* ignore */
  }
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function hasExplicitUndefined(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(hasExplicitUndefined)
  if (value && typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>).some(
      ([, entry]) => entry === undefined || hasExplicitUndefined(entry)
    )
  }
  return false
}

test('sim.loadState returns the seeded default Retribution Paladin profile', async () => {
  freshState()
  const worker = await mountWorker(main)
  const result = await worker.request('sim.loadState', {})
  assert.equal(result.state.version, 1)
  assert.equal(result.state.activeProfileId, 'retribution-prebis')
  assert.equal(result.state.profiles.length, 1)
  assert.equal(result.activeProfile.spec, 'retribution_paladin')
  assert.equal(result.activeProfile.specNameZh, '惩戒圣骑士')
  assert.equal(result.activeProfile.raceNameZh, '人类')
  assert.equal(result.activeProfile.gear.main_hand.item, 'destiny')
  assert.equal(result.activeProfile.gear.main_hand.nameZh, '命运')
  assert.equal(result.activeProfile.gear.main_hand.enchantZh, '武器 - 十字军')
  assert.equal(result.activeProfile.candidates.length, 4)
  assert.deepEqual(
    result.activeProfile.candidates.map((candidate) => candidate.label),
    ['斩魔者', '横扫重锤', '血色碎骨者', '雷霆之蹄战锤']
  )
  assert.ok(result.activeProfile.lastSim, 'expected a seeded lastSim')
  assert.equal(result.activeProfile.lastSim?.mean, 928.99)
  assert.equal(result.stats.meleeHitCapPct, 8)
  assert.equal(result.stats.strength, 116)
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('sim.searchCatalog resolves Chinese aliases and enchant slots', async () => {
  freshState()
  const worker = await mountWorker(main)
  const byAlias = await worker.request('sim.searchCatalog', { query: '横扫重锤' })
  assert.equal(byAlias.items[0].id, 12969)
  assert.equal(byAlias.items[0].simlName, 'seeping_willow')
  assert.equal(byAlias.items[0].nameZh, '横扫重锤')

  // The legacy community alias 渗柳木 still resolves to the same item.
  const legacy = await worker.request('sim.searchCatalog', { query: '渗柳木' })
  assert.equal(legacy.items[0].id, 12969)
  assert.equal(legacy.items[0].nameZh, '横扫重锤')

  const weapons = await worker.request('sim.searchCatalog', { slot: 'main_hand', query: 'hammer', limit: 3 })
  assert.ok(weapons.items.length > 0)
  for (const item of weapons.items) {
    assert.ok((item.slots ?? [item.slot]).includes('main_hand'))
  }

  const enchants = await worker.request('sim.searchCatalog', {
    slot: 'main_hand',
    kind: 'enchants',
    query: 'crusader',
  })
  assert.equal(enchants.enchants[0].simlName, 'weapon_crusader')
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('sim.getItemTooltip builds localized tooltips with live set counts', async () => {
  freshState()
  const worker = await mountWorker(main)

  const willow = await worker.request('sim.getItemTooltip', { itemId: 12969, enchant: 'weapon_crusader' })
  assert.equal(willow?.nameZh, '横扫重锤')
  assert.equal(willow?.quality, 3)
  assert.equal(willow?.slotZh, '主手')
  assert.equal(willow?.subclassZh, '双手锤')
  assert.equal(willow?.weapon?.dmgMin, 155)
  assert.equal(willow?.weapon?.dmgMax, 233)
  assert.equal(willow?.weapon?.speed, 3.6)
  assert.equal(willow?.weapon?.dps, 53.9)
  assert.equal(willow?.equipLines?.[0], '击中时可能：横扫重锤（约 2.1 PPM）')
  assert.equal(willow?.enchantZh, '附魔：武器 - 十字军')
  assert.equal(willow?.sourceText, '来源：黑石塔 · 比斯巨兽')

  // The seeded profile wears six Soulforge pieces -> 魂铸护甲 (6/8).
  const chest = await worker.request('sim.getItemTooltip', { itemId: 226973 })
  assert.equal(chest?.armor, 684)
  assert.equal(chest?.setEquipped, 6)
  assert.equal(chest?.setTotal, 8)
  assert.equal(chest?.setLine, '魂铸护甲 (6/8)')
  assert.deepEqual(chest?.baseStats, ['+16 力量', '+17 耐力', '+17 智力'])

  // Swapping the chest for a Lightforge piece updates the set count on the next call.
  await worker.request('sim.equipItem', { slot: 'chest', item: 'lightforge_breastplate' })
  const afterSwap = await worker.request('sim.getItemTooltip', { itemId: 226973 })
  assert.equal(afterSwap?.setEquipped, 5)
  assert.equal(afterSwap?.setLine, '魂铸护甲 (5/8)')

  // Unknown items come back as a minimal name-only tooltip; empty input is null.
  const unknown = await worker.request('sim.getItemTooltip', { item: 'no_such_item_zzz' })
  assert.equal(unknown?.nameZh, 'no_such_item_zzz')
  assert.equal(unknown?.id, 0)
  const empty = await worker.request('sim.getItemTooltip', {})
  assert.equal(empty, null)

  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('sim.equipItem updates the gear map, setupSiml and persists the state', async () => {
  freshState()
  const worker = await mountWorker(main)
  const result = await worker.request('sim.equipItem', {
    slot: 'main_hand',
    item: 'seeping_willow',
    enchant: 'weapon_crusader',
  })
  assert.equal(result.activeProfile.gear.main_hand.item, 'seeping_willow')
  assert.equal(result.activeProfile.gear.main_hand.itemId, 12969)
  assert.equal(result.activeProfile.gear.main_hand.nameZh, '横扫重锤')
  assert.equal(result.activeProfile.gear.main_hand.enchant, 'weapon_crusader')
  assert.equal(result.activeProfile.gear.main_hand.enchantZh, '武器 - 十字军')
  assert.match(result.activeProfile.setupSiml, /^  main_hand seeping_willow \+ weapon_crusader$/m)
  assert.equal(result.state.updatedBy, 'panel')

  // The chat side reads the same file: the change is visible to a fresh load.
  const reloaded = await worker.request('sim.loadState', {})
  assert.equal(reloaded.activeProfile.gear.main_hand.item, 'seeping_willow')
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('sim.equipItem rejects unknown items and wrong slots', async () => {
  freshState()
  const worker = await mountWorker(main)
  await assert.rejects(
    () => worker.request('sim.equipItem', { slot: 'main_hand', item: 'no_such_item_zzz' }),
    /找不到/
  )
  await assert.rejects(
    () => worker.request('sim.equipItem', { slot: 'off_hand', item: 'seeping_willow' }),
    /不能装备到 off_hand/
  )
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('sim.updateEnvironment, sim.manageProfile and sim.manageCandidate edit the shared state', async () => {
  freshState()
  const worker = await mountWorker(main)

  const env = await worker.request('sim.updateEnvironment', { iterations: 1000, buffMode: 'solo' })
  assert.equal(env.activeProfile.environment.iterations, 1000)
  assert.equal(env.activeProfile.environment.buffMode, 'solo')

  const created = await worker.request('sim.manageProfile', { op: 'create', name: '测试配置' })
  assert.equal(created.state.profiles.length, 2)
  assert.equal(created.activeProfile.name, '测试配置')

  const added = await worker.request('sim.manageCandidate', {
    op: 'add',
    candidate: { label: '雷霆之怒', slot: 'main_hand', item: 'thunderfury', enchant: 'weapon_crusader' },
  })
  const pool = added.activeProfile.candidates
  assert.equal(pool.length, 5)
  const id = pool[4].id

  const applied = await worker.request('sim.manageCandidate', { op: 'apply', candidateId: id })
  assert.equal(applied.activeProfile.gear.main_hand.itemId, 19019)

  const removed = await worker.request('sim.manageCandidate', { op: 'remove', candidateId: id })
  assert.equal(removed.activeProfile.candidates.length, 4)

  const cleared = await worker.request('sim.manageCandidate', { op: 'clear' })
  assert.equal(cleared.activeProfile.candidates.length, 0)
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('state.updated is posted when another writer changes the state file', async () => {
  freshState()
  const worker = await mountWorker(main)
  await worker.request('sim.loadState', {})
  await wait(200)

  const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'))
  state.profiles[0].name = 'AI 改的配置名'
  state.updatedBy = 'chat'
  fs.writeFileSync(stateFile, `${JSON.stringify(state, null, 2)}\n`, 'utf8')

  await wait(600)
  const posted = worker.posts.filter((entry) => entry.event === 'state.updated')
  assert.ok(posted.length > 0, 'expected a state.updated event')
  const last = posted[posted.length - 1].payload as { profiles: Array<{ name: string }> }
  assert.equal(last.profiles[0].name, 'AI 改的配置名')
  await worker.deactivate()
})

test('sim.recommendSlotItems returns P1 spec-aware recommendations with current item first', async () => {
  freshState()
  const worker = await mountWorker(main)
  const rec = await worker.request('sim.recommendSlotItems', { slot: 'main_hand', limit: 8 })
  assert.equal(rec.mode, 'recommended')
  assert.ok(rec.items.length >= 6)
  assert.equal(rec.items[0].tag, '当前')
  assert.equal(rec.items[0].id, 647) // Destiny in the seeded default profile
  assert.ok(rec.items.every((item) => item.ilvl <= 75))
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('sim.filterSpecialItems filters terrain items without classifying 12930 as 森林与草地', async () => {
  freshState()
  const worker = await mountWorker(main)

  const forest = await worker.request('sim.filterSpecialItems', { mode: 'area', areaType: 1, limit: 200 })
  const forestIds = forest.items.map((item) => item.id)
  assert.equal(forest.mode, 'area')
  assert.ok(forestIds.includes(19120), 'expected 19120 卫兵队长符文 in 森林与草地')
  assert.ok(forestIds.includes(270225), 'expected 270225 守卫队长的宝石 in 森林与草地')
  assert.ok(!forestIds.includes(12930), '12930 石楠之环 must not be in 森林与草地')
  assert.equal(forest.areaOptions.length, 17)
  assert.equal(forest.mobOptions.length, 8)
  assert.equal(forest.areaOptions[0].labelZh, '森林与草地')

  const swamp = await worker.request('sim.filterSpecialItems', { mode: 'area', areaType: 5, limit: 200 })
  assert.ok(
    swamp.items.some((item) => item.id === 12930),
    'expected 12930 石楠之环 in 沼泽'
  )

  assert.ok(!hasExplicitUndefined(forest))
  assert.ok(!hasExplicitUndefined(swamp))
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('sim.filterSpecialItems filters mob types, slot groups and faction using the active profile race', async () => {
  freshState()
  const worker = await mountWorker(main)

  const undead = await worker.request('sim.filterSpecialItems', { mode: 'mob', mobType: 8, limit: 200 })
  assert.equal(undead.mode, 'mob')
  assert.equal(undead.items.find((item) => item.id === 6695)?.matchKind, 'stat')
  const rotcleaver = undead.items.find((item) => item.id === 278217)
  assert.equal(rotcleaver?.matchKind, 'effect')
  assert.ok(rotcleaver?.badges.includes('特效'))
  assert.ok(undead.mobOptions[7].labelZh === '亡灵' && undead.mobOptions[7].count > 0)

  const weapons = await worker.request('sim.filterSpecialItems', {
    mode: 'mob',
    mobType: 8,
    slotGroup: 'weapon',
    limit: 200,
  })
  assert.ok(weapons.items.length > 0)
  for (const item of weapons.items) {
    assert.ok(['main_hand', 'off_hand', 'ranged', 'weapon'].includes(item.slot), `${item.id} slot ${item.slot}`)
  }
  assert.ok(weapons.items.some((item) => item.id === 278217))

  const trinkets = await worker.request('sim.filterSpecialItems', {
    mode: 'area',
    areaType: 1,
    slotGroup: 'trinket',
    limit: 200,
  })
  assert.ok(trinkets.items.length > 0)
  for (const item of trinkets.items) assert.equal(item.slot, 'trinket')

  const armor = await worker.request('sim.filterSpecialItems', {
    mode: 'area',
    areaType: 1,
    slotGroup: 'armor',
    limit: 200,
  })
  assert.ok(armor.items.length > 0)
  for (const item of armor.items) {
    assert.ok(!['trinket', 'main_hand', 'off_hand', 'ranged', 'weapon'].includes(item.slot), `${item.id} slot ${item.slot}`)
  }

  // Seeded profile is human (Alliance): Alliance quest rewards stay, Horde ones are hidden.
  const faction = await worker.request('sim.filterSpecialItems', {
    mode: 'area',
    areaType: 1,
    hideWrongFaction: true,
    limit: 200,
  })
  const factionIds = faction.items.map((item) => item.id)
  assert.ok(factionIds.includes(270275))
  assert.ok(!factionIds.includes(19120))
  assert.ok(!factionIds.includes(270225))

  // Orca IPC rejects explicit undefined values — every returned object must be JSON-clean.
  for (const result of [undead, weapons, trinkets, armor, faction]) {
    assert.ok(!hasExplicitUndefined(result), 'returned JSON object contains an explicit undefined property')
    assert.ok(!JSON.stringify(result).includes('undefined'))
  }
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})
