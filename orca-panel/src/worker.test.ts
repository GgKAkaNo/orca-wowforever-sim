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
  assert.equal(willow?.sourceText, '来源：Blackrock Spire · The Beast')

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
