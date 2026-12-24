/**
 * Pure text helpers for editing a full-setup SIML script: sim/encounter
 * overrides, buff mode, gear rows and header fields. No I/O, no dependencies.
 */
import { GEAR_SLOTS, isGearSlot, type GearSlot } from './gear-slots.js';
import { validateNonNegativeInteger, validatePositiveInteger } from './validation.js';

export type BuffMode = 'solo' | 'raid';

export interface EnvironmentPatch {
  iterations?: number;
  seed?: number;
  fightDuration?: number;
  buffMode?: BuffMode;
}

function normalise(siml: string): string[] {
  return siml.replace(/\r\n/g, '\n').split('\n');
}

interface SectionRange {
  /** Line index of the `name:` header. */
  header: number;
  /** First line after the section body (top-level line or end of file). */
  end: number;
}

function findSection(lines: string[], name: string): SectionRange | null {
  const headerPattern = new RegExp(`^${name}:(\\s.*)?$`);
  const header = lines.findIndex((line) => headerPattern.test(line));
  if (header === -1) return null;
  let end = lines.length;
  for (let i = header + 1; i < lines.length; i++) {
    if (lines[i].length > 0 && !/^\s/.test(lines[i])) {
      end = i;
      break;
    }
  }
  return { header, end };
}

/**
 * Add or replace the `sim:` entries `iterations` and `fixed_rng_seed` in a
 * full-setup SIML text. Creates the `sim:` section when it is missing.
 */
export function applySimOverrides(siml: string, overrides: { iterations?: number; seed?: number }): string {
  const { iterations, seed } = overrides;
  if (iterations !== undefined) validatePositiveInteger(iterations, 'iterations');
  if (seed !== undefined) validateNonNegativeInteger(seed, 'seed');
  if (iterations === undefined && seed === undefined) return siml;

  const lines = normalise(siml);
  const range = findSection(lines, 'sim');

  if (!range) {
    const additions: string[] = [];
    if (iterations !== undefined) additions.push(`  iterations ${iterations}`);
    if (seed !== undefined) additions.push(`  fixed_rng_seed ${seed}`);
    const body = lines.join('\n').replace(/\s*$/, '');
    return `${body}\n\nsim:\n${additions.join('\n')}\n`;
  }

  const header = range.header;
  let end = range.end;
  const inline = lines[header].slice(4).trim();
  if (inline) {
    lines.splice(header, 1, 'sim:', `  ${inline}`);
    end += 1;
  }

  const setEntry = (key: string, value: number) => {
    const entryPattern = new RegExp(`^\\s+${key}\\s+\\S.*$`);
    for (let i = header + 1; i < end; i++) {
      if (entryPattern.test(lines[i])) {
        lines[i] = `  ${key} ${value}`;
        return;
      }
    }
    lines.splice(header + 1, 0, `  ${key} ${value}`);
    end += 1;
  };

  if (iterations !== undefined) setEntry('iterations', iterations);
  if (seed !== undefined) setEntry('fixed_rng_seed', seed);
  return lines.join('\n');
}

/** Set `duration <seconds>` inside the `encounter:` section (created when missing). */
export function setEncounterDuration(siml: string, seconds: number): string {
  validatePositiveInteger(seconds, 'fightDuration');
  const lines = normalise(siml);
  const range = findSection(lines, 'encounter');
  if (!range) {
    const body = lines.join('\n').replace(/\s*$/, '');
    return `${body}\n\nencounter:\n  duration ${seconds}\n`;
  }
  const header = range.header;
  let end = range.end;
  const inline = lines[header].slice('encounter:'.length).trim();
  if (inline) {
    lines.splice(header, 1, 'encounter:', `  ${inline}`);
    end += 1;
  }
  const entryPattern = /^\s+duration\s+\S+.*$/;
  for (let i = header + 1; i < end; i++) {
    if (entryPattern.test(lines[i])) {
      lines[i] = `  duration ${seconds}`;
      return lines.join('\n');
    }
  }
  lines.splice(header + 1, 0, `  duration ${seconds}`);
  return lines.join('\n');
}

/** Remove a top-level `name:` section and its indented body. */
export function removeSimlSection(siml: string, name: string): string {
  const lines = normalise(siml);
  const range = findSection(lines, name);
  if (!range) return siml;
  let stop = range.end;
  while (stop > range.header + 1 && lines[stop - 1].trim() === '') stop -= 1;
  lines.splice(range.header, stop - range.header);
  return lines.join('\n').replace(/\n{3,}/g, '\n\n');
}

const RAID_BUFF_SECTIONS = ['buffs', 'party_buffs', 'raid_buffs', 'debuffs'] as const;

/**
 * Apply the profile environment to a copy of its setup SIML: iterations, RNG
 * seed, fight duration and buff mode (`solo` strips the external buff sections).
 */
export function applyEnvironmentToSiml(siml: string, env: EnvironmentPatch): string {
  let text = siml;
  if (env.iterations !== undefined || env.seed !== undefined) {
    text = applySimOverrides(text, { iterations: env.iterations, seed: env.seed });
  }
  if (env.fightDuration !== undefined) text = setEncounterDuration(text, env.fightDuration);
  if (env.buffMode === 'solo') {
    for (const section of RAID_BUFF_SECTIONS) text = removeSimlSection(text, section);
  }
  return text;
}

/** "destiny + weapon_crusader" -> { item: "destiny", enchant: "weapon_crusader" } */
export function splitGearValue(value: string): { item: string; enchant?: string } {
  const cleaned = value.split('//')[0].trim();
  const plus = cleaned.indexOf('+');
  if (plus === -1) return { item: cleaned };
  const item = cleaned.slice(0, plus).trim();
  const enchant = cleaned.slice(plus + 1).trim();
  return enchant ? { item, enchant } : { item };
}

/** { item, enchant? } -> "destiny + weapon_crusader" */
export function formatGearValue(entry: { item: string; enchant?: string }): string {
  const item = (entry.item || '').trim();
  const enchant = (entry.enchant || '').trim();
  if (!enchant) return item;
  return `${item} + ${enchant}`;
}

export interface ParsedGearRow {
  item: string;
  enchant?: string;
}

/** Read the slot rows of the `gear:` section of a full-setup SIML text. */
export function parseGearRows(setupSiml: string): Partial<Record<GearSlot, ParsedGearRow>> {
  const lines = normalise(setupSiml);
  const range = findSection(lines, 'gear');
  const rows: Partial<Record<GearSlot, ParsedGearRow>> = {};
  if (!range) return rows;
  const slotPattern = new RegExp(`^\\s*(${GEAR_SLOTS.join('|')})(?:\\s+(.*))?$`);
  for (let i = range.header + 1; i < range.end; i++) {
    const match = slotPattern.exec(lines[i]);
    if (!match) continue;
    const slot = match[1];
    if (!isGearSlot(slot)) continue;
    const value = (match[2] ?? '').trim();
    if (!value) continue;
    rows[slot] = splitGearValue(value);
  }
  return rows;
}

export interface ParsedSimlFields {
  spec?: string;
  race?: string;
  talents?: string;
  iterations?: number;
  seed?: number;
  fightDuration?: number;
}

function parseNumber(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/** Pull spec / race / talents / sim settings / encounter duration out of a setup SIML. */
export function parseSimlFields(setupSiml: string): ParsedSimlFields {
  const lines = normalise(setupSiml);
  const fields: ParsedSimlFields = {};

  const specLine = lines.find((line) => /^\s*spec\s+\S+/.test(line));
  if (specLine) fields.spec = specLine.trim().split(/\s+/)[1];

  const talentsLine = lines.find((line) => /^\s*talents\s+/.test(line));
  if (talentsLine) {
    const match = /\btalents\s+"?([^"\s]+)"?/.exec(talentsLine);
    if (match) fields.talents = match[1];
  }

  const settings = findSection(lines, 'settings');
  if (settings) {
    for (let i = settings.header + 1; i < settings.end; i++) {
      const match = /^\s+race\s+(\S+)\s*$/.exec(lines[i]);
      if (match) {
        fields.race = match[1];
        break;
      }
    }
  }

  const sim = findSection(lines, 'sim');
  if (sim) {
    for (let i = sim.header + 1; i < sim.end; i++) {
      const iter = /^\s+iterations\s+(\d+)\s*$/.exec(lines[i]);
      if (iter) fields.iterations = parseNumber(iter[1]);
      const seed = /^\s+fixed_rng_seed\s+(\d+)\s*$/.exec(lines[i]);
      if (seed) fields.seed = parseNumber(seed[1]);
    }
    // Inline form: `sim: iterations 25000`
    const inlineIter = /^sim:\s*iterations\s+(\d+)\s*$/.exec(lines[sim.header]);
    if (inlineIter && fields.iterations === undefined) fields.iterations = parseNumber(inlineIter[1]);
  }

  const encounter = findSection(lines, 'encounter');
  if (encounter) {
    for (let i = encounter.header + 1; i < encounter.end; i++) {
      const match = /^\s+duration\s+(\d+)\s*$/.exec(lines[i]);
      if (match) {
        fields.fightDuration = parseNumber(match[1]);
        break;
      }
    }
  }

  return fields;
}
