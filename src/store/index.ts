import type { Backend, BoardStore } from './types.js';
import { store as remote } from './remote.js';
import { store as local } from './sqlite.js';

export * from './types.js';

let active: Backend | undefined;

/** Returns the store for a backend and remembers it for post-command work like the update check. */
export function getStore(backend: Backend): BoardStore {
  active = backend;
  return backend === 'local' ? local : remote;
}

/** Records the backend chosen before a command needs a store (e.g. `kanban boards --local`). */
export function setActiveBackend(backend: Backend): void {
  active = backend;
}

/** The backend the last command talked to; used to keep local runs fully offline. */
export function activeBackend(): Backend {
  return active ?? 'remote';
}
