/**
 * Thin wrapper around the locally installed `wowsimcli` engine.
 *
 * Everything in here is process plumbing: locating the binary, spawning it with
 * timeouts, and translating its CLI subcommands into typed JSON results.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { PACKAGE_ROOT } from './paths.js';

export { PACKAGE_ROOT };

function envNumber(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/** Default timeout for a simulation command (ms). Override with WOWSIMCLI_TIMEOUT_MS. */
export const SIM_TIMEOUT_MS = envNumber('WOWSIMCLI_TIMEOUT_MS', 300_000);
/** Timeout for quick metadata commands (`version`, `--help`, ...). */
export const QUICK_TIMEOUT_MS = 20_000;
/** Maximum number of stdout bytes we will buffer from a single invocation. */
export const MAX_OUTPUT_BYTES = 512 * 1024 * 1024;

export const INSTALL_HINT =
  'wowsimcli engine not found. Run `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/ensure-wowsimcli.ps1` ' +
  'to download the latest wowsims/forever release into bin/, or set WOWSIMCLI_PATH to an existing wowsimcli binary.';

export type CliSource = 'WOWSIMCLI_PATH' | 'package-bin' | 'cwd-bin' | 'PATH';

export interface CliLocation {
  path: string;
  source: CliSource;
}

export interface ResolveOptions {
  env?: NodeJS.ProcessEnv;
  cwd?: string;
  packageRoot?: string;
  platform?: NodeJS.Platform;
}

function isFile(candidate: string): boolean {
  try {
    return fs.statSync(candidate).isFile();
  } catch {
    return false;
  }
}

function cliFileName(platform: NodeJS.Platform = process.platform): string {
  return platform === 'win32' ? 'wowsimcli.exe' : 'wowsimcli';
}

/**
 * Locate the engine. Order: WOWSIMCLI_PATH, `<packageRoot>/bin/wowsimcli[.exe]`,
 * `<cwd>/bin/wowsimcli[.exe]`, then PATH.
 */
export function findWowSimCli(options: ResolveOptions = {}): CliLocation | null {
  const env = options.env ?? process.env;
  const cwd = options.cwd ?? process.cwd();
  const root = options.packageRoot ?? PACKAGE_ROOT;
  const exe = cliFileName(options.platform);

  const fromEnv = env.WOWSIMCLI_PATH?.trim();
  if (fromEnv) {
    const candidate = path.resolve(fromEnv);
    if (isFile(candidate)) return { path: candidate, source: 'WOWSIMCLI_PATH' };
  }

  const pkgBin = path.join(root, 'bin', exe);
  if (isFile(pkgBin)) return { path: pkgBin, source: 'package-bin' };

  const cwdBin = path.join(cwd, 'bin', exe);
  if (isFile(cwdBin)) return { path: cwdBin, source: 'cwd-bin' };

  const pathValue = env.PATH ?? env.Path ?? '';
  for (const dir of pathValue.split(path.delimiter)) {
    if (!dir) continue;
    const candidate = path.join(dir.replace(/^"|"$/g, ''), exe);
    if (isFile(candidate)) return { path: candidate, source: 'PATH' };
  }

  return null;
}

export class WowSimCliError extends Error {
  readonly exitCode?: number | null;
  readonly stderr?: string;
  readonly timedOut?: boolean;

  constructor(
    message: string,
    details: { exitCode?: number | null; stderr?: string; timedOut?: boolean; cause?: unknown } = {},
  ) {
    super(message);
    if (details.cause !== undefined) this.cause = details.cause;
    this.name = 'WowSimCliError';
    this.exitCode = details.exitCode;
    this.stderr = details.stderr;
    this.timedOut = details.timedOut;
  }
}

export interface RunOptions {
  /** Text piped to the process's stdin. */
  input?: string;
  cwd?: string;
  timeoutMs?: number;
  env?: NodeJS.ProcessEnv;
  /** Explicit binary path; otherwise resolved with findWowSimCli(). */
  cliPath?: string;
  maxOutputBytes?: number;
}

export interface RunResult {
  args: string[];
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  durationMs: number;
}

/** Run `wowsimcli <args>` and capture stdout/stderr as UTF-8. */
export async function runWowSimCli(args: string[], options: RunOptions = {}): Promise<RunResult> {
  const cliPath = options.cliPath ?? findWowSimCli({ env: options.env })?.path;
  if (!cliPath) {
    throw new WowSimCliError(INSTALL_HINT);
  }

  const timeoutMs = options.timeoutMs ?? QUICK_TIMEOUT_MS;
  const maxOutputBytes = options.maxOutputBytes ?? MAX_OUTPUT_BYTES;
  const started = Date.now();

  return await new Promise<RunResult>((resolve, reject) => {
    let child;
    try {
      child = spawn(cliPath, args, {
        cwd: options.cwd ?? PACKAGE_ROOT,
        env: options.env ?? process.env,
        shell: false,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    } catch (error) {
      reject(new WowSimCliError(`Failed to start ${cliPath}: ${(error as Error).message}`, { cause: error }));
      return;
    }

    const outChunks: Buffer[] = [];
    const errChunks: Buffer[] = [];
    let outBytes = 0;
    let settled = false;
    let timedOut = false;
    let overflowed = false;
    let timer: NodeJS.Timeout | undefined;
    let killTimer: NodeJS.Timeout | undefined;

    const finish = (result: RunResult) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (killTimer) clearTimeout(killTimer);
      resolve(result);
    };

    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (killTimer) clearTimeout(killTimer);
      reject(error);
    };

    if (timeoutMs > 0) {
      timer = setTimeout(() => {
        timedOut = true;
        child.kill();
        killTimer = setTimeout(() => {
          try {
            child.kill('SIGKILL');
          } catch {
            /* already gone */
          }
        }, 3_000);
        killTimer.unref?.();
      }, timeoutMs);
      timer.unref?.();
    }

    child.stdout.on('data', (chunk: Buffer) => {
      outBytes += chunk.length;
      if (outBytes > maxOutputBytes) {
        overflowed = true;
        child.kill();
        return;
      }
      outChunks.push(chunk);
    });
    child.stderr.on('data', (chunk: Buffer) => errChunks.push(chunk));

    child.on('error', (error) => {
      fail(new WowSimCliError(`Failed to run ${cliPath}: ${error.message}`, { cause: error }));
    });

    child.on('close', (code, signal) => {
      const stdout = Buffer.concat(outChunks).toString('utf8');
      const stderr = Buffer.concat(errChunks).toString('utf8');
      if (overflowed) {
        fail(
          new WowSimCliError(
            `wowsimcli output exceeded ${maxOutputBytes} bytes and was aborted (args: ${args.join(' ')}).`,
            { exitCode: code, stderr },
          ),
        );
        return;
      }
      finish({
        args,
        exitCode: code,
        signal,
        stdout,
        stderr,
        timedOut,
        durationMs: Date.now() - started,
      });
    });

    if (options.input !== undefined) {
      child.stdin.on('error', () => {
        /* the child may exit before reading all stdin */
      });
      child.stdin.end(options.input);
    } else {
      child.stdin.end();
    }
  });
}

function firstNonEmptyLine(text: string): string {
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed) return trimmed;
  }
  return '';
}

/** Run a command and throw a descriptive WowSimCliError when it fails. */
async function runChecked(args: string[], options: RunOptions = {}, label = args[0] ?? 'wowsimcli'): Promise<RunResult> {
  const result = await runWowSimCli(args, options);
  if (result.timedOut) {
    throw new WowSimCliError(`wowsimcli ${label} timed out after ${options.timeoutMs ?? QUICK_TIMEOUT_MS} ms.`, {
      exitCode: result.exitCode,
      stderr: result.stderr,
      timedOut: true,
    });
  }
  if (result.exitCode !== 0) {
    const detail = firstNonEmptyLine(result.stderr) || firstNonEmptyLine(result.stdout) || 'no error output';
    throw new WowSimCliError(`wowsimcli ${label} failed (exit ${result.exitCode}): ${detail}`, {
      exitCode: result.exitCode,
      stderr: result.stderr,
    });
  }
  return result;
}

function parseJsonOutput(stdout: string, label: string): unknown {
  const text = stdout.trim();
  if (!text) {
    throw new WowSimCliError(`wowsimcli ${label} produced no JSON output.`);
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new WowSimCliError(
      `wowsimcli ${label} did not return valid JSON: ${(error as Error).message}. First 300 chars: ${text.slice(0, 300)}`,
      { cause: error },
    );
  }
}

export interface CommandOptions {
  timeoutMs?: number;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  cliPath?: string;
}

/** `wowsimcli version` -> e.g. "v1.0.129". */
export async function getVersion(options: CommandOptions = {}): Promise<string> {
  const result = await runChecked(['version'], { ...options, timeoutMs: options.timeoutMs ?? QUICK_TIMEOUT_MS }, 'version');
  return result.stdout.trim();
}

/** Parse the top-level command list out of `wowsimcli --help`. */
export function parseHelpCommands(helpText: string): string[] {
  const commands: string[] = [];
  let inCommands = false;
  for (const line of helpText.split(/\r?\n/)) {
    if (/^Available Commands:\s*$/.test(line)) {
      inCommands = true;
      continue;
    }
    if (!inCommands) continue;
    if (!line.trim()) break;
    const match = /^\s{2}([\w-]+)\s{2,}/.exec(line);
    if (match && match[1] && match[1] !== 'help') commands.push(match[1]);
  }
  return commands;
}

export async function getHelpCommands(options: CommandOptions = {}): Promise<string[]> {
  const result = await runChecked(['--help'], { ...options, timeoutMs: options.timeoutMs ?? QUICK_TIMEOUT_MS }, '--help');
  return parseHelpCommands(result.stdout);
}

export interface DecodeLinkResult {
  raw: string;
  config: unknown;
}

/**
 * `wowsimcli decodelink <link>` (note: the real subcommand is `decodelink`,
 * without a hyphen) prints the decoded IndividualSimSettings / RaidSimSettings
 * as protojson.
 */
export async function decodeLinkCommand(link: string, options: CommandOptions = {}): Promise<DecodeLinkResult> {
  const result = await runChecked(['decodelink', link], { ...options, timeoutMs: options.timeoutMs ?? QUICK_TIMEOUT_MS }, 'decodelink');
  return { raw: result.stdout.trim(), config: parseJsonOutput(result.stdout, 'decodelink') };
}

export interface SimResultEnvelope {
  result: unknown;
  /** Warning lines the engine printed on stderr (it still exits 0). */
  warnings: string[];
}

/** `wowsimcli sim --infile <file>` -> RaidSimResult protojson (+ stderr warnings). */
export async function runSimRequestFile(infile: string, options: CommandOptions = {}): Promise<SimResultEnvelope> {
  const result = await runChecked(
    ['sim', '--infile', infile],
    { ...options, timeoutMs: options.timeoutMs ?? SIM_TIMEOUT_MS },
    'sim',
  );
  return {
    result: parseJsonOutput(result.stdout, 'sim'),
    warnings: result.stderr
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0),
  };
}

/**
 * `wowsimcli siml sim` reads one JSON request on stdin and writes one concise
 * JSON result (dps, spells, rows, character) on stdout.
 */
export async function runSimlSimRequest(request: Record<string, unknown>, options: CommandOptions = {}): Promise<unknown> {
  const result = await runChecked(
    ['siml', 'sim'],
    { ...options, input: JSON.stringify(request), timeoutMs: options.timeoutMs ?? SIM_TIMEOUT_MS },
    'siml sim',
  );
  return parseJsonOutput(result.stdout, 'siml sim');
}

/** `wowsimcli siml parse -json <file>` -> the SIML file as protojson. */
export async function simlParseJson(simlPath: string, options: CommandOptions = {}): Promise<unknown> {
  const result = await runChecked(
    ['siml', 'parse', '-json', simlPath],
    { ...options, timeoutMs: options.timeoutMs ?? QUICK_TIMEOUT_MS },
    'siml parse',
  );
  return parseJsonOutput(result.stdout, 'siml parse');
}

/**
 * `wowsimcli siml print -kind siml [-spec <field>] <file.json>` -> SIML text.
 * A full setup needs `-spec` (e.g. retribution_paladin); without the field the
 * engine cannot write the `spec` line.
 */
export async function simlPrintFromJson(
  jsonPath: string,
  options: CommandOptions & { spec?: string } = {},
): Promise<{ siml: string; warnings: string }> {
  const args = ['siml', 'print', '-kind', 'siml'];
  if (options.spec) args.push('-spec', options.spec);
  args.push(jsonPath);
  const result = await runChecked(
    args,
    { ...options, timeoutMs: options.timeoutMs ?? QUICK_TIMEOUT_MS },
    'siml print',
  );
  return { siml: result.stdout, warnings: result.stderr.trim() };
}
