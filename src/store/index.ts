import { CliError, EXIT } from '../output.js';
import type { Backend, BoardStore } from './types.js';
import { store as remote } from './remote.js';

export * from './types.js';

let active: Backend | undefined;
let localStore: BoardStore | undefined;
let loadLocal: () => Promise<BoardStore> = async () => (await import('./sqlite.js')).store;

/** Returns the store for a backend and remembers it for post-command work like the update check. */
export async function getStore(backend: Backend): Promise<BoardStore> {
  active = backend;
  if (backend === 'remote') return remote;
  if (localStore) return localStore;
  try {
    localStore = await loadLocal();
    return localStore;
  } catch (error) {
    const err = error as NodeJS.ErrnoException;
    const msg = err instanceof Error ? err.message : String(error);
    if (err.code === 'ERR_UNKNOWN_BUILTIN_MODULE' || err.code === 'ERR_MODULE_NOT_FOUND' || msg.includes('node:sqlite')) {
      throw new CliError(
        'runtime',
        'Local SQLite boards require Node 24+ (built-in node:sqlite). Upgrade Node, or use a hosted board (--remote / KANBAN_BACKEND=remote).',
        EXIT.runtime,
      );
    }
    throw error;
  }
}

/** Records the backend chosen before a command needs a store (e.g. `kanban boards --local`). */
export function setActiveBackend(backend: Backend): void {
  active = backend;
}

/** The backend the last command talked to; used to keep local runs fully offline. */
export function activeBackend(): Backend {
  return active ?? 'remote';
}

/** Test hook: override or reset the local store loader. */
export function _setLocalLoaderForTest(loader?: () => Promise<BoardStore>): void {
  localStore = undefined;
  loadLocal = loader ?? (async () => (await import('./sqlite.js')).store);
}
