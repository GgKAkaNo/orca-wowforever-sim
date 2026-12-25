/**
 * Typed contract between the Orca sidebar panel (panel/app.js) and the
 * trusted-worker (src/worker.ts). Types only — erased at runtime.
 */
import type { CatalogSearchResult } from '../../dist/catalog.js'
import type { GearSlot } from '../../dist/gear-slots.js'
import type { ItemTooltip, ItemTooltipInput } from '../../dist/item-tooltip.js'
import type { LastSim, SimProfile, WorkspaceState } from '../../dist/panel-state.js'
import type { RecommendSlotResult } from '../../dist/recommendations.js'
import type { FilterSpecialItemsInput, SpecialFilterResult, SpecialFilteredItem } from '../../dist/special-filter.js'
import type { GearStatsSummary } from '../../dist/stats-summary.js'

export type {
  CatalogSearchResult,
  FilterSpecialItemsInput,
  GearSlot,
  GearStatsSummary,
  ItemTooltip,
  ItemTooltipInput,
  LastSim,
  RecommendSlotResult,
  SimProfile,
  SpecialFilteredItem,
  SpecialFilterResult,
  WorkspaceState,
}

/** What every state-mutating panel request answers. */
export type PanelStateResult = {
  state: WorkspaceState
  activeProfile: SimProfile
  stats: GearStatsSummary
  stateFile: string
}

export type SearchCatalogInput = {
  query?: string
  slot?: string
  limit?: number
  kind?: 'items' | 'enchants' | 'all'
}

export type EquipItemInput = {
  slot: GearSlot
  item: string | number
  itemId?: number
  enchant?: string | number | null
}

export type UpdateEnvironmentInput = {
  iterations?: number
  seed?: number
  fightDuration?: number
  buffMode?: 'solo' | 'raid'
}

export type ManageProfileInput = {
  op: 'switch' | 'create' | 'rename' | 'delete'
  profileId?: string
  name?: string
  copyFromActive?: boolean
}

export type CandidateDraft = {
  label?: string
  slot: GearSlot
  item: string | number
  itemId?: number
  enchant?: string | number | null
  source?: string
  notes?: string
}

export type ManageCandidateInput = {
  op: 'add' | 'remove' | 'apply' | 'clear' | 'replace'
  candidate?: CandidateDraft
  candidates?: CandidateDraft[]
  candidateId?: string
}

export type ImportLinkInput = {
  link: string
  name?: string
  spec?: string
}

export type RunInput = {
  iterations?: number
  seed?: number
}

export type RecommendSlotItemsInput = {
  slot: string
  limit?: number
}

declare module 'orca' {
  interface PluginRequests {
    'sim.loadState': { input: Record<string, never>; output: PanelStateResult }
    'sim.importLink': { input: ImportLinkInput; output: PanelStateResult }
    'sim.searchCatalog': { input: SearchCatalogInput; output: CatalogSearchResult }
    'sim.recommendSlotItems': { input: RecommendSlotItemsInput; output: RecommendSlotResult }
    'sim.filterSpecialItems': { input: FilterSpecialItemsInput; output: SpecialFilterResult }
    'sim.getItemTooltip': { input: ItemTooltipInput; output: ItemTooltip | null }
    'sim.equipItem': { input: EquipItemInput; output: PanelStateResult }
    'sim.updateEnvironment': { input: UpdateEnvironmentInput; output: PanelStateResult }
    'sim.manageProfile': { input: ManageProfileInput; output: PanelStateResult }
    'sim.manageCandidate': { input: ManageCandidateInput; output: PanelStateResult }
    'sim.runSim': { input: RunInput; output: PanelStateResult }
    'sim.runCompare': { input: RunInput; output: PanelStateResult }
  }
  interface PluginPanelEvents {
    /** Posted when the shared state file changes (e.g. the chat MCP wrote to it). */
    'state.updated': WorkspaceState
  }
}
