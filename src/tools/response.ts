/**
 * Helpers that shape MCP tool responses: a JSON text block for clients that
 * read text, plus `structuredContent` for clients that consume objects.
 */
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';

import { WowSimCliError } from '../cli-runner.js';
import { SimRunError } from '../result-summary.js';
import { InputValidationError } from '../validation.js';

export function jsonResult(payload: Record<string, unknown>, isError = false): CallToolResult {
  const result: CallToolResult = {
    content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
    structuredContent: payload,
  };
  if (isError) result.isError = true;
  return result;
}

export interface ToolErrorPayload {
  ok: false;
  error: {
    tool: string;
    type: 'validation' | 'engine' | 'sim' | 'internal';
    message: string;
    exitCode?: number | null;
    timedOut?: boolean;
    stderr?: string;
  };
}

function truncate(text: string, max = 4000): string {
  return text.length <= max ? text : `${text.slice(0, max)}\n...[truncated]`;
}

export function errorPayload(tool: string, error: unknown): ToolErrorPayload {
  if (error instanceof InputValidationError) {
    return { ok: false, error: { tool, type: 'validation', message: error.message } };
  }
  if (error instanceof WowSimCliError) {
    const detail: ToolErrorPayload['error'] = { tool, type: 'engine', message: error.message };
    if (error.exitCode !== undefined) detail.exitCode = error.exitCode;
    if (error.timedOut) detail.timedOut = true;
    if (error.stderr && error.stderr.trim()) detail.stderr = truncate(error.stderr.trim());
    return { ok: false, error: detail };
  }
  if (error instanceof SimRunError) {
    return { ok: false, error: { tool, type: 'sim', message: error.message } };
  }
  const message = error instanceof Error ? error.message : String(error);
  return { ok: false, error: { tool, type: 'internal', message } };
}

export function toolError(tool: string, error: unknown): CallToolResult {
  return jsonResult(errorPayload(tool, error) as unknown as Record<string, unknown>, true);
}
