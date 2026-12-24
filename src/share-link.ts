/**
 * wowsims.com/forever share-link decoding (shared by the MCP tool and the
 * Orca sidebar worker): `wowsimcli decodelink` + optional SIML printing.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { decodeLinkCommand, simlPrintFromJson } from './cli-runner.js';
import { isRecord, validateShareLink } from './validation.js';

export type LinkKind = 'individual' | 'raid';

/** A link that contains `/raid/` decodes to RaidSimSettings, anything else to IndividualSimSettings. */
export function linkKind(link: string): LinkKind {
  return link.includes('/raid/') ? 'raid' : 'individual';
}

/** camelCase spec oneof keys of a protojson Player -> SIML `spec` names. */
export const SPEC_JSON_FIELDS: Record<string, string> = {
  balanceDruid: 'balance_druid',
  feralCatDruid: 'feral_cat_druid',
  feralBearDruid: 'feral_bear_druid',
  restorationDruid: 'restoration_druid',
  hunter: 'hunter',
  mage: 'mage',
  holyPaladin: 'holy_paladin',
  protectionPaladin: 'protection_paladin',
  retributionPaladin: 'retribution_paladin',
  dpsPriest: 'dps_priest',
  healerPriest: 'healer_priest',
  rogue: 'rogue',
  elementalShaman: 'elemental_shaman',
  enhancementShaman: 'enhancement_shaman',
  restorationShaman: 'restoration_shaman',
  warlock: 'warlock',
  dpsWarrior: 'dps_warrior',
  protectionWarrior: 'protection_warrior',
};

/** The SIML spec name held by an IndividualSimSettings protojson, if any. */
export function detectSpecName(settings: unknown): string | null {
  if (!isRecord(settings) || !isRecord(settings.player)) return null;
  const player = settings.player;
  for (const [jsonKey, specName] of Object.entries(SPEC_JSON_FIELDS)) {
    if (jsonKey in player) return specName;
  }
  return null;
}

export interface DecodeShareLinkResult {
  ok: true;
  kind: LinkKind;
  link: string;
  config: unknown;
  siml?: string;
  simlError?: string;
  notes?: string[];
}

export interface DecodeShareLinkOptions {
  includeSiml?: boolean;
  spec?: string;
  timeoutMs?: number;
}

/** Decode a share link with the engine and (optionally) print it as SIML. */
export async function decodeShareLink(link: string, options: DecodeShareLinkOptions = {}): Promise<DecodeShareLinkResult> {
  const validated = validateShareLink(link);
  const kind = linkKind(validated);
  const decoded = await decodeLinkCommand(validated, { timeoutMs: options.timeoutMs });

  const payload: DecodeShareLinkResult = {
    ok: true,
    kind,
    link: validated,
    config: decoded.config,
  };

  if (!options.includeSiml) return payload;

  if (kind !== 'individual') {
    payload.notes = [
      'Raid links decode to RaidSimSettings; SIML conversion (`siml print -kind siml`) only accepts IndividualSimSettings, so it was skipped.',
    ];
    return payload;
  }

  const spec = options.spec?.trim() || detectSpecName(decoded.config);
  if (!spec) {
    payload.notes = [
      'The decoded settings do not name a spec (older export format). Pass `spec` (e.g. "retribution_paladin") to print SIML.',
    ];
    return payload;
  }

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wowforever-sim-decode-'));
  try {
    const file = path.join(dir, 'settings.json');
    fs.writeFileSync(file, JSON.stringify(decoded.config), 'utf8');
    const printed = await simlPrintFromJson(file, { spec, timeoutMs: options.timeoutMs });
    payload.siml = printed.siml;
    if (printed.warnings) payload.notes = [printed.warnings];
  } catch (error) {
    payload.simlError = error instanceof Error ? error.message : String(error);
    payload.notes = ['The link decoded, but printing it as SIML failed (see simlError).'];
  } finally {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      /* best effort */
    }
  }

  return payload;
}
