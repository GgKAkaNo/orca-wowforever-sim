/**
 * Orca trusted-worker for the 无限服模拟 (wowforever-sim) sidebar panel.
 *
 * Shares the workspace state file and the item catalog with the MCP server
 * (via the compiled shared library in ../dist). It:
 *  - watches the state directory and posts `state.updated` when the chat MCP
 *    writes new state (fs.watch, debounced);
 *  - answers the panel's sim.* requests (load/equip/search/profiles/
 *    candidates/environment/runSim/runCompare/importLink), spawning the local
 *    wowsimcli.exe for simulations.
 */
import * as fs from 'node:fs'
import * as path from 'node:path'

import type { OrcaWorkerApi } from 'orca/worker'

import { searchCatalog } from '../../dist/catalog.js'
import { buildItemTooltip } from '../../dist/item-tooltip.js'
import { recommendSlotItems } from '../../dist/recommendations.js'
import { filterSpecialItems } from '../../dist/special-filter.js'
import {
  activeProfile,
  addCandidates,
  applyCandidate,
  clearCandidates,
  createProfile,
  deleteProfile,
  equipItems,
  getPanelSnapshot,
  importShareLink,
  loadState,
  removeCandidate,
  renameProfile,
  replaceCandidates,
  runActiveSim,
  runCandidateCompare,
  stateFilePath,
  switchProfile,
  updateEnvironment,
} from '../../dist/panel-state.js'
import { InputValidationError } from '../../dist/validation.js'

import type {
  CandidateDraft,
  EquipItemInput,
  FilterSpecialItemsInput,
  ManageCandidateInput,
  ManageProfileInput,
  PanelStateResult,
} from './protocol'

let cleanup: (() => void) | null = null
let lastPosted = ''

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Give validation failures the host `invalid_params` code; everything else is `action_failed`. */
function wrapError(error: unknown): Error {
  const wrapped = new Error(errorMessage(error)) as Error & { code?: string }
  if (error instanceof InputValidationError) wrapped.code = 'invalid_params'
  return wrapped
}

function payload(): PanelStateResult {
  const snapshot = getPanelSnapshot()
  return {
    state: snapshot.state,
    activeProfile: snapshot.activeProfile,
    stats: snapshot.stats,
    stateFile: snapshot.stateFile,
  }
}

export default function activate(orca: OrcaWorkerApi): void {
  const file = stateFilePath()
  const dir = path.dirname(file)
  const baseName = path.basename(file)

  try {
    fs.mkdirSync(dir, { recursive: true })
  } catch (error) {
    orca.log(`wowforever-sim: 无法创建状态目录 ${dir}: ${errorMessage(error)}`)
  }
  try {
    loadState()
  } catch (error) {
    orca.log(`wowforever-sim: 状态文件暂时不可读: ${errorMessage(error)}`)
  }

  let debounce: ReturnType<typeof setTimeout> | undefined
  let watcher: fs.FSWatcher | null = null

  const postState = (): void => {
    try {
      const state = loadState()
      const text = JSON.stringify(state)
      if (text === lastPosted) return
      lastPosted = text
      orca.panels.post('state.updated', state)
    } catch (error) {
      orca.log(`wowforever-sim: 无法读取状态: ${errorMessage(error)}`)
    }
  }

  // Watch the directory (not the file): atomic writes replace the file via rename.
  try {
    watcher = fs.watch(dir, (_event, filename) => {
      if (filename && path.basename(String(filename)) !== baseName) return
      if (debounce) clearTimeout(debounce)
      debounce = setTimeout(postState, 150)
    })
    watcher.on('error', (error) => orca.log(`wowforever-sim: 状态监听出错: ${error.message}`))
  } catch (error) {
    orca.log(`wowforever-sim: 无法监听 ${dir}: ${errorMessage(error)}`)
  }

  cleanup = () => {
    if (debounce) clearTimeout(debounce)
    debounce = undefined
    try {
      watcher?.close()
    } catch {
      /* already closed */
    }
    watcher = null
  }

  orca.panels.handle('sim.loadState', async () => payload())

  orca.panels.handle('sim.searchCatalog', async (input) =>
    searchCatalog({ query: input.query, slot: input.slot, limit: input.limit, kind: input.kind })
  )

  orca.panels.handle('sim.recommendSlotItems', async (input) => {
    try {
      const profile = activeProfile(loadState())
      const slot = String(input?.slot ?? '').trim()
      const current = slot && profile.gear ? profile.gear[slot as keyof typeof profile.gear] : undefined
      return recommendSlotItems({
        slot,
        spec: profile.spec,
        race: profile.race,
        currentItemId: current?.itemId,
        currentItem: current?.item || undefined,
        limit: input?.limit,
      })
    } catch (error) {
      throw wrapError(error)
    }
  })

  orca.panels.handle('sim.filterSpecialItems', async (input) => {
    try {
      const profile = activeProfile(loadState())
      const action = (input ?? {}) as FilterSpecialItemsInput
      const request: FilterSpecialItemsInput = { mode: action.mode }
      if (action.areaType !== undefined) request.areaType = action.areaType
      if (action.mobType !== undefined) request.mobType = action.mobType
      if (action.slotGroup !== undefined) request.slotGroup = action.slotGroup
      if (action.includeEffectMatches !== undefined) request.includeEffectMatches = action.includeEffectMatches
      if (action.hideWrongFaction !== undefined) request.hideWrongFaction = action.hideWrongFaction
      if (action.hideWrongFaction === true) request.race = profile.race
      if (action.query !== undefined) request.query = action.query
      if (action.limit !== undefined) request.limit = action.limit
      return filterSpecialItems(request)
    } catch (error) {
      throw wrapError(error)
    }
  })

  orca.panels.handle('sim.getItemTooltip', async (input) => {
    try {
      const profile = activeProfile(loadState())
      return buildItemTooltip(input ?? {}, profile.gear)
    } catch (error) {
      throw wrapError(error)
    }
  })

  orca.panels.handle('sim.equipItem', async (input) => {
    try {
      const equip = input as EquipItemInput
      equipItems(
        [{ slot: equip.slot, item: equip.item, itemId: equip.itemId, enchant: equip.enchant }],
        'panel'
      )
      return payload()
    } catch (error) {
      throw wrapError(error)
    }
  })

  orca.panels.handle('sim.updateEnvironment', async (input) => {
    try {
      updateEnvironment(
        {
          iterations: input.iterations,
          seed: input.seed,
          fightDuration: input.fightDuration,
          buffMode: input.buffMode,
        },
        'panel'
      )
      return payload()
    } catch (error) {
      throw wrapError(error)
    }
  })

  orca.panels.handle('sim.manageProfile', async (input) => {
    try {
      const action = input as ManageProfileInput
      switch (action.op) {
        case 'switch':
          switchProfile(requireId(action.profileId, 'switch'), 'panel')
          break
        case 'create':
          createProfile({ name: action.name, copyFromActive: action.copyFromActive }, 'panel')
          break
        case 'rename':
          renameProfile(action.profileId, action.name ?? '', 'panel')
          break
        case 'delete':
          deleteProfile(requireId(action.profileId, 'delete'), 'panel')
          break
        default:
          throw new InputValidationError(`未知 op：${String((action as { op?: unknown }).op)}`)
      }
      return payload()
    } catch (error) {
      throw wrapError(error)
    }
  })

  orca.panels.handle('sim.manageCandidate', async (input) => {
    try {
      const action = input as ManageCandidateInput
      switch (action.op) {
        case 'add': {
          const list: CandidateDraft[] = action.candidates?.length
            ? action.candidates
            : action.candidate
              ? [action.candidate]
              : []
          addCandidates(list, 'panel')
          break
        }
        case 'remove':
          removeCandidate(requireId(action.candidateId, 'remove'), 'panel')
          break
        case 'apply':
          applyCandidate(requireId(action.candidateId, 'apply'), 'panel')
          break
        case 'clear':
          clearCandidates('panel')
          break
        case 'replace':
          replaceCandidates(action.candidates ?? [], 'panel')
          break
        default:
          throw new InputValidationError(`未知 op：${String((action as { op?: unknown }).op)}`)
      }
      return payload()
    } catch (error) {
      throw wrapError(error)
    }
  })

  orca.panels.handle('sim.importLink', async (input) => {
    try {
      await importShareLink(input.link, {
        name: input.name,
        spec: input.spec,
        updatedBy: 'panel',
      })
      return payload()
    } catch (error) {
      throw wrapError(error)
    }
  })

  orca.panels.handle('sim.runSim', async (input) => {
    try {
      await runActiveSim({
        iterations: input.iterations,
        seed: input.seed,
        updatedBy: 'panel',
        timeoutMs: 300_000,
      })
      return payload()
    } catch (error) {
      throw wrapError(error)
    }
  })

  orca.panels.handle('sim.runCompare', async (input) => {
    try {
      await runCandidateCompare({
        iterations: input.iterations,
        seed: input.seed,
        updatedBy: 'panel',
        timeoutMs: 600_000,
      })
      return payload()
    } catch (error) {
      throw wrapError(error)
    }
  })
}

function requireId(value: string | undefined, op: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new InputValidationError(`${op} 需要 id。`)
  }
  return value
}

export async function deactivate(): Promise<void> {
  cleanup?.()
  cleanup = null
  lastPosted = ''
}
