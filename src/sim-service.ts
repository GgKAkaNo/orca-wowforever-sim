/**
 * High-level simulation orchestration used by the MCP tools: write temporary
 * SIML/JSON files, apply overrides, call the engine, and summarize results.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { runSimRequestFile, runSimlSimRequest } from './cli-runner.js';
import {
  applyGearSlotToRequest,
  applySimlGearSlot,
  applyTextReplacements,
  buildComparison,
  type ComparisonCandidate,
  type ComparisonRow,
  type GearVariantInput,
} from './compare.js';
import {
  summarizeRaidSimResult,
  summarizeSimlSimResult,
  type SpellBreakdown,
  type SimSummary,
  type SummaryOptions,
} from './result-summary.js';
import { applySimOverrides } from './siml-edit.js';
import {
  InputValidationError,
  assertRaidSimRequest,
  assertSimlText,
  detectSimlMode,
  isRecord,
  validateNonNegativeInteger,
  validatePositiveInteger,
  type SimlMode,
} from './validation.js';

export { applySimOverrides };

async function withTempDir<T>(prefix: string, fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  try {
    return await fn(dir);
  } finally {
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
    } catch {
      /* best effort cleanup */
    }
  }
}

export interface SummaryFlags {
  includeBreakdown?: boolean;
  maxSpells?: number;
  includeRows?: boolean;
  includeTimeline?: boolean;
}

function summaryOptions(flags: SummaryFlags): SummaryOptions {
  const options: SummaryOptions = {};
  if (flags.includeBreakdown !== undefined) options.includeBreakdown = flags.includeBreakdown;
  if (flags.maxSpells !== undefined) options.maxSpells = flags.maxSpells;
  if (flags.includeRows !== undefined) options.includeRows = flags.includeRows;
  if (flags.includeTimeline !== undefined) options.includeTimeline = flags.includeTimeline;
  return options;
}

export interface RunSimlInput extends SummaryFlags {
  siml: string;
  /** `auto` (default) detects a full setup vs a bare rotation. */
  mode?: 'auto' | SimlMode;
  /** Character settings for a bare rotation: full-setup SIML text or IndividualSimSettings JSON. */
  settings?: string;
  iterations?: number;
  seed?: number;
  timeoutMs?: number;
}

export interface RunSimlResult extends SimSummary {
  mode: SimlMode;
}

/**
 * Run SIML text:
 *  - full setup (`x.siml`)  -> `wowsimcli sim --infile setup.siml`
 *  - bare rotation (`.apl.siml`) + `settings` -> `wowsimcli siml sim` (stdin JSON)
 */
export async function runSimlScript(input: RunSimlInput): Promise<RunSimlResult> {
  const siml = assertSimlText(input.siml);
  let mode: SimlMode;
  if (input.mode === 'setup' || input.mode === 'rotation') {
    mode = input.mode;
  } else if (input.settings !== undefined && input.settings.trim() !== '') {
    mode = 'rotation';
  } else {
    mode = detectSimlMode(siml);
  }

  if (mode === 'setup') {
    const effective = applySimOverrides(siml, { iterations: input.iterations, seed: input.seed });
    return await withTempDir('wowforever-sim-setup-', async (dir) => {
      const file = path.join(dir, 'setup.siml');
      fs.writeFileSync(file, effective, 'utf8');
      const { result, warnings } = await runSimRequestFile(file, { timeoutMs: input.timeoutMs });
      const summary = summarizeRaidSimResult(result, summaryOptions(input));
      if (warnings.length > 0) {
        summary.warnings = [...(summary.warnings ?? []), ...warnings];
      }
      return { ...summary, mode };
    });
  }

  if (!input.settings || input.settings.trim() === '') {
    throw new InputValidationError(
      'This SIML text is a bare rotation (no settings/gear sections). Pass `settings` with a full setup SIML or an IndividualSimSettings JSON object for the character, or use a full setup `siml` script instead.',
    );
  }
  if (input.iterations !== undefined) validatePositiveInteger(input.iterations, 'iterations');
  if (input.seed !== undefined) validateNonNegativeInteger(input.seed, 'seed');

  const settingsText = input.settings.trim();
  const settingsIsJson = settingsText.startsWith('{');
  if (settingsIsJson) {
    try {
      JSON.parse(settingsText);
    } catch (error) {
      throw new InputValidationError(`\`settings\` looks like JSON but does not parse: ${(error as Error).message}`);
    }
  } else {
    assertSimlText(settingsText);
  }

  return await withTempDir('wowforever-sim-rotation-', async (dir) => {
    const rotationPath = path.join(dir, 'rotation.apl.siml');
    fs.writeFileSync(rotationPath, siml, 'utf8');
    const settingsPath = path.join(dir, settingsIsJson ? 'settings.json' : 'settings.siml');
    fs.writeFileSync(settingsPath, settingsText, 'utf8');

    const request: Record<string, unknown> = {
      siml,
      path: rotationPath,
      settingsFile: settingsPath,
    };
    if (input.iterations !== undefined) request.iterations = input.iterations;
    if (input.seed !== undefined) request.seed = input.seed;
    if (input.includeTimeline) request.timeline = true;

    const raw = await runSimlSimRequest(request, { timeoutMs: input.timeoutMs });
    const summary = summarizeSimlSimResult(raw, summaryOptions(input));
    return { ...summary, mode };
  });
}

export interface RunJsonInput extends SummaryFlags {
  /** RaidSimRequest protojson, as an object or JSON text. */
  request: unknown;
  iterations?: number;
  seed?: number;
  timeoutMs?: number;
}

/**
 * Normalize a RaidSimRequest before it is handed to `wowsimcli sim`.
 * Returns notes about defaults that were filled in.
 */
export function prepareRaidSimRequest(
  request: Record<string, unknown>,
  overrides: { iterations?: number; seed?: number },
): string[] {
  const notes: string[] = [];
  const simOptions = request.simOptions as Record<string, unknown>;

  if (overrides.iterations !== undefined) {
    validatePositiveInteger(overrides.iterations, 'iterations');
    simOptions.iterations = overrides.iterations;
  } else {
    const current = Number(simOptions.iterations ?? 0);
    const precision = simOptions.precision;
    const usesPrecision = precision !== undefined && precision !== null && Number(precision) !== 0;
    if (!usesPrecision && (!Number.isFinite(current) || current <= 0)) {
      simOptions.iterations = 1000;
      notes.push('simOptions.iterations was missing or 0; defaulted to 1000 iterations.');
    }
  }

  if (overrides.seed !== undefined) {
    validateNonNegativeInteger(overrides.seed, 'seed');
    simOptions.randomSeed =
      overrides.seed > Number.MAX_SAFE_INTEGER ? String(overrides.seed) : overrides.seed;
  }
  return notes;
}

export async function runJsonRequest(input: RunJsonInput): Promise<SimSummary> {
  const request = cloneJson(assertRaidSimRequest(input.request));
  const notes = prepareRaidSimRequest(request, { iterations: input.iterations, seed: input.seed });
  return await withTempDir('wowforever-sim-json-', async (dir) => {
    const file = path.join(dir, 'request.json');
    fs.writeFileSync(file, JSON.stringify(request), 'utf8');
    const { result, warnings } = await runSimRequestFile(file, { timeoutMs: input.timeoutMs });
    const summary = summarizeRaidSimResult(result, summaryOptions(input));
    const allWarnings = [...notes, ...warnings];
    if (allWarnings.length > 0) summary.warnings = [...(summary.warnings ?? []), ...allWarnings];
    return summary;
  });
}

export type BaseFormat = 'siml' | 'json';

function resolveBaseFormat(base: unknown, declared: 'auto' | BaseFormat | undefined): BaseFormat {
  if (declared === 'siml' || declared === 'json') return declared;
  if (typeof base === 'string') {
    return base.trimStart().startsWith('{') ? 'json' : 'siml';
  }
  if (isRecord(base)) return 'json';
  throw new InputValidationError('`base` must be SIML text or a RaidSimRequest JSON object.');
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export interface CompareGearInput extends SummaryFlags {
  base: unknown;
  baseFormat?: 'auto' | BaseFormat;
  baseLabel?: string;
  variants: GearVariantInput[];
  iterations?: number;
  seed?: number;
  timeoutMs?: number;
}

export interface CompareGearResult {
  base: {
    label: string;
    format: BaseFormat;
    dps: number;
    dpsStdev: number;
    iterations: number;
    durationSeconds: number;
    /** Only present when `includeBreakdown` is true. */
    spells?: SpellBreakdown[];
    spellsTotal?: number;
  };
  rows: ComparisonRow[];
  notes: string[];
  warnings: string[];
}

function variantLabel(variant: GearVariantInput, index: number): string {
  if (typeof variant.label === 'string' && variant.label.trim()) return variant.label.trim();
  if (variant.slot !== undefined && typeof variant.item === 'string' && variant.item.trim()) {
    return `${variant.slot}: ${variant.item.trim()}`;
  }
  if (variant.slot !== undefined) {
    const id = typeof variant.item === 'number' ? variant.item : variant.item_id;
    if (id !== undefined) return `${variant.slot}: item ${id}`;
  }
  return `variant ${index + 1}`;
}

function requireVariantItemString(variant: GearVariantInput, label: string): string {
  if (typeof variant.item !== 'string' || !variant.item.trim()) {
    throw new InputValidationError(
      `Variant "${label}": a SIML gear change needs \`item\` as a string, e.g. "seeping_willow + weapon_crusader".`,
    );
  }
  return variant.item;
}

/**
 * Compare candidate gear/weapon variants against a base SIML setup or
 * RaidSimRequest JSON. Runs are sequential and share the same seed/iterations.
 */
export async function compareGear(input: CompareGearInput): Promise<CompareGearResult> {
  if (!Array.isArray(input.variants) || input.variants.length === 0) {
    throw new InputValidationError('`variants` must be a non-empty array of candidate changes.');
  }
  if (input.iterations !== undefined) validatePositiveInteger(input.iterations, 'iterations');
  if (input.seed !== undefined) validateNonNegativeInteger(input.seed, 'seed');

  const format = resolveBaseFormat(input.base, input.baseFormat);
  const baseLabel = input.baseLabel?.trim() || 'base';
  const notes: string[] = [];
  const warnings: string[] = [];

  const baseSummaryOptions = summaryOptions({ ...input, includeBreakdown: input.includeBreakdown === true });
  const baseSummary = await withTempDir('wowforever-sim-compare-base-', async (dir) => {
    if (format === 'siml') {
      const baseText = assertSimlText(input.base);
      const effective = applySimOverrides(baseText, { iterations: input.iterations, seed: input.seed });
      const file = path.join(dir, 'setup.siml');
      fs.writeFileSync(file, effective, 'utf8');
      const { result, warnings: runWarnings } = await runSimRequestFile(file, { timeoutMs: input.timeoutMs });
      warnings.push(...runWarnings);
      return summarizeRaidSimResult(result, baseSummaryOptions);
    }
    const baseRequest = cloneJson(assertRaidSimRequest(input.base));
    const notesForBase = prepareRaidSimRequest(baseRequest, { iterations: input.iterations, seed: input.seed });
    notes.push(...notesForBase);
    const file = path.join(dir, 'request.json');
    fs.writeFileSync(file, JSON.stringify(baseRequest), 'utf8');
    const { result, warnings: runWarnings } = await runSimRequestFile(file, { timeoutMs: input.timeoutMs });
    warnings.push(...runWarnings);
    return summarizeRaidSimResult(result, baseSummaryOptions);
  });

  const candidates: ComparisonCandidate[] = [];
  for (let index = 0; index < input.variants.length; index++) {
    const rawVariant: unknown = input.variants[index];
    const label = variantLabel(rawVariant as GearVariantInput, index);
    try {
      if (!isRecord(rawVariant)) throw new InputValidationError('Each variant must be an object.');
      const variant = rawVariant as unknown as GearVariantInput;

      let summary: SimSummary;
      if (format === 'siml') {
        summary = await withTempDir('wowforever-sim-compare-', async (dir) => {
          let text: string;
          if (typeof variant.siml === 'string') {
            text = assertSimlText(variant.siml);
          } else {
            text = assertSimlText(input.base);
            text = applyTextReplacements(text, variant.replace);
            if (variant.slot !== undefined) {
              text = applySimlGearSlot(text, variant.slot, requireVariantItemString(variant, label));
            }
          }
          text = applySimOverrides(text, { iterations: input.iterations, seed: input.seed });
          const file = path.join(dir, 'setup.siml');
          fs.writeFileSync(file, text, 'utf8');
          const { result, warnings: runWarnings } = await runSimRequestFile(file, { timeoutMs: input.timeoutMs });
          warnings.push(...runWarnings.map((w) => `${label}: ${w}`));
          return summarizeRaidSimResult(result, summaryOptions({ ...input, includeBreakdown: false }));
        });
      } else {
        summary = await withTempDir('wowforever-sim-compare-', async (dir) => {
          let request: Record<string, unknown>;
          if (variant.json !== undefined) {
            request = cloneJson(assertRaidSimRequest(variant.json));
          } else {
            request = cloneJson(assertRaidSimRequest(input.base));
            if (variant.replace && variant.replace.length > 0) {
              const edited = applyTextReplacements(JSON.stringify(request, null, 2), variant.replace);
              try {
                request = assertRaidSimRequest(edited);
              } catch (error) {
                throw new InputValidationError(`Variant "${label}": replacements produced invalid JSON (${(error as Error).message}).`);
              }
            }
            if (variant.slot !== undefined) {
              const rawId = typeof variant.item === 'number' ? variant.item : variant.item_id ?? variant.item;
              const itemId = typeof rawId === 'string' && rawId.trim() !== '' ? Number(rawId) : rawId;
              applyGearSlotToRequest(request, variant.slot, itemId as number, { enchant: variant.enchant });
            }
          }
          prepareRaidSimRequest(request, { iterations: input.iterations, seed: input.seed });
          const file = path.join(dir, 'request.json');
          fs.writeFileSync(file, JSON.stringify(request), 'utf8');
          const { result, warnings: runWarnings } = await runSimRequestFile(file, { timeoutMs: input.timeoutMs });
          warnings.push(...runWarnings.map((w) => `${label}: ${w}`));
          return summarizeRaidSimResult(result, { includeBreakdown: false });
        });
      }

      candidates.push({ label, dps: summary.dps.mean, dpsStdev: summary.dps.stdev, iterations: summary.iterations });
    } catch (error) {
      candidates.push({ label, error: (error as Error).message });
    }
  }

  notes.push('Runs are sequential; every run uses the same iterations and seed (common random numbers) when provided.');

  const baseResult: CompareGearResult['base'] = {
      label: baseLabel,
      format,
      dps: baseSummary.dps.mean,
      dpsStdev: baseSummary.dps.stdev,
      iterations: baseSummary.iterations,
      durationSeconds: baseSummary.durationSeconds,
  };
  if (baseSummary.spells) baseResult.spells = baseSummary.spells;
  if (baseSummary.spellsTotal !== undefined) baseResult.spellsTotal = baseSummary.spellsTotal;

  return {
    base: baseResult,
    rows: buildComparison(
      {
        label: baseLabel,
        dps: baseSummary.dps.mean,
        dpsStdev: baseSummary.dps.stdev,
        iterations: baseSummary.iterations,
      },
      candidates,
    ),
    notes,
    warnings,
  };
}
