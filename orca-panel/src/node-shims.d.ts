// Node typings are not part of Orca's plugin tsconfig; declare the few APIs
// the trusted-worker uses (same approach as keeper-codex-usage).

declare const process: {
  env: Record<string, string | undefined>
  platform: string
  pid: number
}

declare namespace NodeJS {
  interface ProcessEnv {
    [key: string]: string | undefined
  }
}

declare module 'node:fs' {
  export interface FSWatcher {
    close(): void
    on(event: string, listener: (...args: any[]) => void): this
  }
  export function mkdirSync(path: string, options?: { recursive?: boolean }): string | undefined
  export function mkdtempSync(prefix: string): string
  export function rmSync(path: string, options?: { force?: boolean; recursive?: boolean }): void
  export function existsSync(path: string): boolean
  export function readFileSync(path: string, encoding: 'utf8'): string
  export function writeFileSync(path: string, data: string, encoding?: 'utf8'): void
  export function renameSync(oldPath: string, newPath: string): void
  export function watch(
    path: string,
    listener: (eventType: string, filename: string | null) => void
  ): FSWatcher
}

declare module 'node:os' {
  export function homedir(): string
  export function tmpdir(): string
}

declare module 'node:path' {
  export function join(...parts: string[]): string
  export function dirname(path: string): string
  export function basename(path: string): string
  export function resolve(...parts: string[]): string
}
