import { mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { CliError, EXIT } from './output.js';
import type { Backend } from './store/types.js';

export const SUPABASE_URL = process.env.KANBAN_SUPABASE_URL ?? 'https://cindvhajjvqrlznnchru.supabase.co';
export const SUPABASE_ANON_KEY =
  process.env.KANBAN_SUPABASE_ANON_KEY ??
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNpbmR2aGFqanZxcmx6bm5jaHJ1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3MzMzMzQxODYsImV4cCI6MjA0ODkxMDE4Nn0.puvogpOwMu38o-c-jqwpq2u6kTe9gd_MTrFBNi4Lr-M';

export const WEB_URL = 'https://kanbanthing.com';

/** A saved board. `backend` is absent on entries written before local boards existed, which means remote. */
export type BoardEntry = { id: string; password?: string; backend?: Backend };
export type Config = { current?: string; boards: Record<string, BoardEntry> };
export type Target = { id: string; password: string; alias?: string; backend: Backend };

let backendOverride: Backend | undefined;

/** Set from the global --local / --remote flags. */
export function setBackendOverride(backend: Backend | undefined): void {
  backendOverride = backend;
}

/** The backend KANBAN_BACKEND asks for, defaulting to the hosted server. */
export function envBackend(): Backend {
  const raw = process.env.KANBAN_BACKEND?.trim().toLowerCase();
  if (!raw) return 'remote';
  if (raw === 'local' || raw === 'remote') return raw;
  throw new CliError('usage', `KANBAN_BACKEND must be 'local' or 'remote', not '${raw}'.`, EXIT.usage);
}

/** The backend a new `create` should use: flag, then env, then remote. */
export function newBoardBackend(): Backend {
  return backendOverride ?? envBackend();
}

/** The backend an existing id should use: flag, then the saved entry, then env. */
export function backendForBoard(id: string): Backend {
  if (backendOverride) return backendOverride;
  const saved = Object.values(readConfig().boards).find((entry) => entry.id === id);
  if (saved) return saved.backend ?? 'remote';
  return envBackend();
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID.test(value);
}

export function configDir(): string {
  return process.env.KANBAN_CONFIG_DIR ?? join(homedir(), '.kanban');
}

export function configPath(): string {
  return join(configDir(), 'config.json');
}

export function readConfig(): Config {
  let raw: string;
  try {
    raw = readFileSync(configPath(), 'utf8');
  } catch {
    return { boards: {} };
  }
  try {
    const parsed = JSON.parse(raw) as Config;
    return { current: parsed.current, boards: parsed.boards ?? {} };
  } catch {
    throw new CliError('bad_config', `Config at ${configPath()} is not valid JSON.`, EXIT.runtime);
  }
}

export function writeConfig(config: Config): void {
  mkdirSync(configDir(), { recursive: true, mode: 0o700 });
  writeFileSync(configPath(), JSON.stringify(config, null, 2) + '\n', { mode: 0o600 });
}

export function saveBoard(alias: string, entry: BoardEntry, makeCurrent = true): void {
  const config = readConfig();
  config.boards[alias] = entry;
  if (makeCurrent) config.current = alias;
  writeConfig(config);
}

export function removeBoard(alias: string): void {
  const config = readConfig();
  if (!config.boards[alias]) throw new CliError('not_found', `No saved board aliased '${alias}'.`, EXIT.notFound);
  delete config.boards[alias];
  if (config.current === alias) config.current = Object.keys(config.boards)[0];
  writeConfig(config);
  if (Object.keys(config.boards).length === 0) rmSync(configPath(), { force: true });
}

/** Picks the board a command targets: --board flag, then KANBAN_BOARD, then the saved current alias. */
export function resolveTarget(boardFlag?: string): Target {
  const config = readConfig();
  const ref = boardFlag ?? process.env.KANBAN_BOARD ?? config.current;
  if (!ref) {
    throw new CliError(
      'no_board',
      'No board selected. Run `kbplus login <board-id>` or pass --board <alias|uuid>.',
      EXIT.usage,
    );
  }

  const saved = config.boards[ref];
  if (saved) {
    return {
      id: saved.id,
      password: process.env.KANBAN_PASSWORD ?? saved.password ?? '',
      alias: ref,
      backend: backendOverride ?? saved.backend ?? 'remote',
    };
  }

  if (isUuid(ref)) {
    const byId = Object.entries(config.boards).find(([, entry]) => entry.id === ref);
    return {
      id: ref,
      password: process.env.KANBAN_PASSWORD ?? byId?.[1].password ?? '',
      alias: byId?.[0],
      backend: backendOverride ?? byId?.[1].backend ?? envBackend(),
    };
  }

  throw new CliError('not_found', `No saved board aliased '${ref}'.`, EXIT.notFound);
}

export function slugify(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return slug || 'board';
}

export function uniqueAlias(base: string, taken: Record<string, unknown>): string {
  if (!(base in taken)) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base}-${n}`;
    if (!(candidate in taken)) return candidate;
  }
}

export function boardUrl(id: string, backend: Backend = 'remote'): string {
  return backend === 'local' ? `kanban://local/${id}` : `${WEB_URL}/board?id=${id}`;
}

export function shareUrl(token: string): string {
  return `${WEB_URL}/board?view=${token}`;
}
