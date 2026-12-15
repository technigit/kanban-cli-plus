import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readConfig, removeBoard, resolveTarget, saveBoard, slugify, uniqueAlias, writeConfig } from './config.js';
import { backendForBoard, envBackend, newBoardBackend, setBackendOverride } from './config.js';

function caught(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  throw new Error('expected a throw');
}

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'kanban-test-'));
  process.env.KANBAN_CONFIG_DIR = dir;
  delete process.env.KANBAN_BOARD;
  delete process.env.KANBAN_PASSWORD;
  delete process.env.KANBAN_BACKEND;
  setBackendOverride(undefined);
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  delete process.env.KANBAN_CONFIG_DIR;
  delete process.env.KANBAN_BOARD;
  delete process.env.KANBAN_PASSWORD;
  delete process.env.KANBAN_BACKEND;
  setBackendOverride(undefined);
});

const ID = '11111111-2222-3333-4444-555555555555';
const OTHER = '99999999-8888-7777-6666-555555555555';

describe('config file', () => {
  it('returns an empty config when nothing is saved', () => {
    expect(readConfig()).toEqual({ current: undefined, boards: {} });
  });

  it('round-trips through disk', () => {
    writeConfig({ current: 'work', boards: { work: { id: ID, password: 'hunter2' } } });
    expect(readConfig()).toEqual({ current: 'work', boards: { work: { id: ID, password: 'hunter2' } } });
  });

  it('drops the current alias when its board is removed', () => {
    saveBoard('work', { id: ID });
    saveBoard('side', { id: OTHER });
    removeBoard('side');
    expect(readConfig().current).toBe('work');
    expect(readConfig().boards).toEqual({ work: { id: ID } });
  });

  it('reports removing an unknown alias as not found', () => {
    expect(caught(() => removeBoard('ghost'))).toMatchObject({ exitCode: 4 });
  });
});

describe('resolveTarget', () => {
  it('falls back to the current board', () => {
    saveBoard('work', { id: ID, password: 'hunter2' });
    expect(resolveTarget()).toEqual({ id: ID, password: 'hunter2', alias: 'work', backend: 'remote' });
  });

  it('prefers the flag over KANBAN_BOARD and current', () => {
    saveBoard('work', { id: ID });
    saveBoard('side', { id: OTHER });
    process.env.KANBAN_BOARD = 'work';
    expect(resolveTarget('side').id).toBe(OTHER);
    expect(resolveTarget().id).toBe(ID);
  });

  it('accepts a raw uuid that is not saved', () => {
    saveBoard('work', { id: ID });
    expect(resolveTarget(OTHER)).toEqual({ id: OTHER, password: '', alias: undefined, backend: 'remote' });
  });

  it('lets KANBAN_PASSWORD override the stored password', () => {
    saveBoard('work', { id: ID, password: 'stored' });
    process.env.KANBAN_PASSWORD = 'from-env';
    expect(resolveTarget().password).toBe('from-env');
  });

  it('errors with a usage code when no board is selected', () => {
    expect(caught(() => resolveTarget())).toMatchObject({ code: 'no_board', exitCode: 2 });
  });

  it('errors with not found for an unknown alias', () => {
    saveBoard('work', { id: ID });
    expect(caught(() => resolveTarget('nope'))).toMatchObject({ exitCode: 4 });
  });
});

describe('backends', () => {
  it('defaults to the hosted backend', () => {
    expect(envBackend()).toBe('remote');
    expect(newBoardBackend()).toBe('remote');
  });

  it('reads KANBAN_BACKEND and rejects typos', () => {
    process.env.KANBAN_BACKEND = 'local';
    expect(envBackend()).toBe('local');
    process.env.KANBAN_BACKEND = 'sqlite';
    expect(caught(() => envBackend())).toMatchObject({ code: 'usage', exitCode: 2 });
  });

  it('lets --local override the environment for new boards', () => {
    setBackendOverride('local');
    process.env.KANBAN_BACKEND = 'remote';
    expect(newBoardBackend()).toBe('local');
  });

  it('remembers the backend on a saved board', () => {
    saveBoard('notes', { id: ID, backend: 'local' });
    expect(resolveTarget().backend).toBe('local');
    expect(backendForBoard(ID)).toBe('local');
  });

  it('treats a saved board without a backend as remote, even when KANBAN_BACKEND=local', () => {
    saveBoard('legacy', { id: ID });
    process.env.KANBAN_BACKEND = 'local';
    expect(resolveTarget().backend).toBe('remote');
    expect(backendForBoard(ID)).toBe('remote');
  });

  it('uses KANBAN_BACKEND for an unsaved uuid', () => {
    process.env.KANBAN_BACKEND = 'local';
    expect(resolveTarget(OTHER).backend).toBe('local');
    expect(backendForBoard(OTHER)).toBe('local');
  });

  it('lets --remote override a saved local entry', () => {
    saveBoard('notes', { id: ID, backend: 'local' });
    setBackendOverride('remote');
    expect(resolveTarget().backend).toBe('remote');
  });
});

describe('alias helpers', () => {
  it('slugifies board names', () => {
    expect(slugify('CLI Smoke Test!')).toBe('cli-smoke-test');
    expect(slugify('***')).toBe('board');
  });

  it('dedupes with a numeric suffix', () => {
    expect(uniqueAlias('work', {})).toBe('work');
    expect(uniqueAlias('work', { work: 1, 'work-2': 1 })).toBe('work-3');
  });
});
