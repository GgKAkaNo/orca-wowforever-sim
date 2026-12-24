import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import { decodeShareLink, detectSpecName, linkKind, SPEC_JSON_FIELDS } from '../share-link.js';
import { jsonResult, toolError } from './response.js';

export { SPEC_JSON_FIELDS, detectSpecName, linkKind };

export async function decodeLink(
  link: string,
  options: { includeSiml?: boolean; spec?: string } = {},
): Promise<Record<string, unknown>> {
  const decoded = await decodeShareLink(link, { includeSiml: options.includeSiml, spec: options.spec });
  return decoded as unknown as Record<string, unknown>;
}

export function registerDecodeLinkTool(server: McpServer): void {
  server.registerTool(
    'wowsim_decode_link',
    {
      title: 'Decode a wowsims.com/forever share link',
      description:
        'Decode a wowsims.com/forever character or sim share URL (the part after #...) with `wowsimcli decodelink` and ' +
        'return the structured IndividualSimSettings / RaidSimSettings config. Set include_siml=true to also print ' +
        'IndividualSimSettings links as ready-to-edit SIML text.',
      inputSchema: {
        link: z.string().describe('Full wowsims.com/forever share URL, including the #... payload.'),
        include_siml: z
          .boolean()
          .optional()
          .describe('Also convert the decoded IndividualSimSettings to SIML text via `siml print -kind siml` (default false).'),
        spec: z
          .string()
          .optional()
          .describe('SIML spec to use when printing SIML, e.g. "retribution_paladin". Auto-detected from the decoded player when omitted.'),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        return jsonResult(await decodeLink(args.link, { includeSiml: args.include_siml === true, spec: args.spec }));
      } catch (error) {
        return toolError('wowsim_decode_link', error);
      }
    },
  );
}
