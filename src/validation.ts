/**
 * Input validation helpers shared by the MCP tools and the unit tests.
 * Dependency-free (no zod) so the Orca worker can import it too.
 */
export {
  GEAR_SLOTS,
  GEAR_SLOT_LABELS,
  ITEM_SLOT_INDEX,
  isGearSlot,
  type GearSlot,
} from './gear-slots.js';

export class InputValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InputValidationError';
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Validate a wowsims share link. The engine only looks at the part after the
 * first `#`: an empty or missing payload cannot be decoded.
 */
export function validateShareLink(link: unknown): string {
  if (typeof link !== 'string') {
    throw new InputValidationError('`link` must be a string: a wowsims.com/forever share URL.');
  }
  const trimmed = link.trim();
  if (!trimmed) {
    throw new InputValidationError('`link` is empty: paste the full wowsims.com/forever share URL (it includes the #... payload).');
  }
  const hashIndex = trimmed.indexOf('#');
  if (hashIndex === -1) {
    throw new InputValidationError(
      'The share link has no `#...` payload. Copy the complete URL from the sim page (e.g. https://wowsims.com/forever/#...).',
    );
  }
  if (trimmed.indexOf('#', hashIndex + 1) !== -1) {
    throw new InputValidationError('The share link contains more than one `#`; the link is malformed.');
  }
  const payload = trimmed.slice(hashIndex + 1);
  if (!payload) {
    throw new InputValidationError('The share link has an empty `#` payload; copy the complete URL from the sim page.');
  }
  if (!/^[A-Za-z0-9+/=_-]+$/.test(payload)) {
    throw new InputValidationError('The share link payload is not valid base64 (it should not contain spaces or quotes).');
  }
  if (payload.length < 8) {
    throw new InputValidationError('The share link payload is too short to be a wowsims export.');
  }
  return trimmed;
}

function firstMeaningfulLine(text: string): string {
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed && !trimmed.startsWith('//')) return trimmed;
  }
  return '';
}

/** Basic structural sanity check of SIML text before it is handed to the engine. */
export function assertSimlText(text: unknown): string {
  if (typeof text !== 'string') {
    throw new InputValidationError('`siml` must be a string containing SIML text.');
  }
  const body = text.replace(/^\uFEFF/, '').trim();
  if (!body) {
    throw new InputValidationError('`siml` is empty.');
  }
  if (firstMeaningfulLine(body) !== 'siml 1') {
    throw new InputValidationError(
      'SIML text must begin with `siml 1` (optionally after // comments), then a `spec <name>` line such as `spec retribution_paladin`.',
    );
  }
  if (!/^\s*spec\s+[A-Za-z_][A-Za-z0-9_]*\s*$/m.test(body)) {
    throw new InputValidationError(
      'SIML text is missing a `spec` line (for example `spec retribution_paladin`).',
    );
  }
  return text;
}

export type SimlMode = 'setup' | 'rotation';

const SETUP_SECTION_PATTERN = /^(?:settings|gear|talents|consumables|buffs|party_buffs|raid_buffs|debuffs|encounter|sim|simple|batch|item_swap):\s*/m;
const TALENTS_LINE_PATTERN = /^talents\s+"?[0-9A-Fa-f-]+"?\s*$/m;

/**
 * Decide whether SIML text is a full setup (`x.siml`: carries the character —
 * settings/gear/talents/...) or a bare rotation (`x.apl.siml`: priority list,
 * prepull and groups only).
 */
export function detectSimlMode(text: string): SimlMode {
  if (SETUP_SECTION_PATTERN.test(text) || TALENTS_LINE_PATTERN.test(text)) return 'setup';
  return 'rotation';
}

/** Positive-integer validation used for `iterations` and `seed`. */
export function validatePositiveInteger(value: unknown, name: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || !Number.isInteger(value) || value <= 0) {
    throw new InputValidationError(`\`${name}\` must be a positive integer.`);
  }
  return value;
}

export function validateNonNegativeInteger(value: unknown, name: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || !Number.isInteger(value) || value < 0) {
    throw new InputValidationError(`\`${name}\` must be a non-negative integer.`);
  }
  return value;
}

/**
 * Validate the shape of a RaidSimRequest (protojson). The engine requires
 * `simOptions`; `raid` and `encounter` are filled with empty defaults when
 * missing, but without a raid there is nothing to simulate.
 */
export function assertRaidSimRequest(value: unknown): Record<string, unknown> {
  let request: unknown = value;
  if (typeof value === 'string') {
    const text = value.trim();
    if (!text) throw new InputValidationError('`request` is an empty string.');
    try {
      request = JSON.parse(text);
    } catch (error) {
      throw new InputValidationError(`\`request\` is not valid JSON: ${(error as Error).message}`);
    }
  }
  if (!isRecord(request)) {
    throw new InputValidationError('`request` must be a RaidSimRequest object (protojson, camelCase field names).');
  }
  if (!isRecord(request.simOptions)) {
    throw new InputValidationError(
      'A RaidSimRequest needs `simOptions` (for example {"iterations": 1000, "randomSeed": 1}).',
    );
  }
  if (request.simOptions.iterations !== undefined && request.simOptions.iterations !== null) {
    const iterations = Number(request.simOptions.iterations);
    if (!Number.isInteger(iterations) || iterations < 0) {
      throw new InputValidationError('`simOptions.iterations` must be a non-negative integer.');
    }
  }
  if (!isRecord(request.raid)) {
    throw new InputValidationError('A RaidSimRequest needs a `raid` object (with at least parties[].players[]).');
  }
  const parties = (request.raid as Record<string, unknown>).parties;
  if (!Array.isArray(parties) || parties.length === 0) {
    throw new InputValidationError('`raid.parties` must be a non-empty array of parties.');
  }
  return request;
}

/** First player object inside a RaidSimRequest (`raid.parties[].players[]`). */
export function firstPlayerOf(request: Record<string, unknown>): Record<string, unknown> | null {
  const raid = request.raid;
  if (!isRecord(raid) || !Array.isArray(raid.parties)) return null;
  for (const party of raid.parties) {
    if (!isRecord(party) || !Array.isArray(party.players)) continue;
    for (const player of party.players) {
      if (isRecord(player)) return player;
    }
  }
  return null;
}
