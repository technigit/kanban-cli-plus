import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  boardCheckPassword,
  boardCreate,
  boardDelete,
  boardRead,
  boardRename,
  boardRequiresPassword,
  boardRevokeViewToken,
  boardSaveCards,
  boardSaveColumns,
  boardSetPassword,
  boardViewToken,
  closeLocalStore,
  exportPath,
  readExport,
} from './sqlite.js';
import type { Card } from './types.js';

function caught(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  throw new Error('expected a throw');
}

async function caughtAsync(run: () => Promise<unknown>): Promise<unknown> {
  try {
    await run();
  } catch (error) {
    return error;
  }
  throw new Error('expected a throw');
}

function card(columnId: string, over: Partial<Card> = {}): Card {
  return {
    id: randomUUID(),
    column_id: columnId,
    title: 'A card',
    description: null,
    color: null,
    due_date: null,
    position: 0,
    ...over,
  };
}

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'kanban-sqlite-'));
  process.env.KANBAN_CONFIG_DIR = dir;
  delete process.env.KANBAN_DB;
  closeLocalStore();
});

afterEach(() => {
  closeLocalStore();
  vi.useRealTimers();
  rmSync(dir, { recursive: true, force: true });
  delete process.env.KANBAN_CONFIG_DIR;
  delete process.env.KANBAN_DB;
});

describe('boards', () => {
  it('creates the Backlog plus the requested columns and reads them back', async () => {
    const id = await boardCreate('Work', null, ['To Do', 'Doing', 'Done'], 0);
    const data = await boardRead(id, '');

    expect(data.board.name).toBe('Work');
    expect(data.board.requires_password).toBe(false);
    expect(data.board.expires_at).toBeNull();
    expect(data.columns.map((column) => [column.name, column.position])).toEqual([
      ['Backlog', -1],
      ['To Do', 0],
      ['Doing', 1],
      ['Done', 2],
    ]);
    expect(data.cards).toEqual([]);
  });

  it('sets an expiry only when days is positive', async () => {
    const expires = await boardRead(await boardCreate('Expiring', null, [], 7), '');
    expect(expires.board.expires_at).not.toBeNull();
    expect(Date.parse(expires.board.expires_at!)).toBeGreaterThan(Date.now());
  });

  it('treats an expired board as not found and drops it', async () => {
    vi.useFakeTimers({ now: new Date('2026-01-01T00:00:00Z') });
    const id = await boardCreate('Old', null, [], 2);
    expect(await boardRequiresPassword(id)).toBe(false);

    vi.setSystemTime(new Date('2026-01-04T00:00:00Z'));
    expect(await boardRequiresPassword(id)).toBeNull();
    expect(await caughtAsync(() => boardRead(id, ''))).toMatchObject({ code: 'not_found', exitCode: 4 });
  });

  it('renames and deletes a board', async () => {
    const id = await boardCreate('Before', null, [], 0);
    await boardRename(id, '', 'After');
    expect((await boardRead(id, '')).board.name).toBe('After');

    await boardDelete(id, '');
    expect(await caughtAsync(() => boardRead(id, ''))).toMatchObject({ code: 'not_found', exitCode: 4 });
  });

  it('keeps boards isolated from each other', async () => {
    const first = await boardCreate('First', null, ['To Do'], 0);
    const second = await boardCreate('Second', null, ['Done'], 0);
    const firstData = await boardRead(first, '');
    const secondData = await boardRead(second, '');
    expect(firstData.columns.map((column) => column.name)).toEqual(['Backlog', 'To Do']);
    expect(secondData.columns.map((column) => column.name)).toEqual(['Backlog', 'Done']);
  });
});

describe('passwords', () => {
  it('checks the stored hash and reports the right status strings', async () => {
    const id = await boardCreate('Secret', 'hunter2', [], 0);
    expect(await boardRequiresPassword(id)).toBe(true);
    expect(await boardCheckPassword(id, 'hunter2')).toBe('ok');
    expect(await boardCheckPassword(id, 'nope')).toBe('wrong_password');
    expect(await boardCheckPassword(id, '')).toBe('wrong_password');
    expect(await caughtAsync(() => boardRead(id, 'nope'))).toMatchObject({ code: 'wrong_password', exitCode: 3 });
  });

  it('cannot be read from the board row', async () => {
    const id = await boardCreate('Secret', 'hunter2', [], 0);
    expect(JSON.stringify(await boardRead(id, 'hunter2'))).not.toContain('hunter2');
  });

  it('reports a missing board as not found', async () => {
    expect(await boardRequiresPassword(randomUUID())).toBeNull();
    expect(await boardCheckPassword(randomUUID(), '')).toBe('not_found');
  });

  it('sets and clears the password', async () => {
    const id = await boardCreate('Secret', null, [], 0);
    await boardSetPassword(id, '', 'new-pass');
    expect(await boardCheckPassword(id, 'new-pass')).toBe('ok');
    expect(await caughtAsync(() => boardSetPassword(id, 'wrong', 'x'))).toMatchObject({ code: 'wrong_password' });

    await boardSetPassword(id, 'new-pass', '');
    expect(await boardRequiresPassword(id)).toBe(false);
    expect(await boardCheckPassword(id, '')).toBe('ok');
  });
});

describe('cards', () => {
  it('inserts new cards and updates existing ones', async () => {
    const id = await boardCreate('Cards', null, [], 0);
    const { columns } = await boardRead(id, '');
    const toDo = columns.find((column) => column.name === 'Backlog')!;

    const first = card(toDo.id, { title: 'First', position: 0 });
    await boardSaveCards(id, '', [first]);
    await boardSaveCards(id, '', [{ ...first, title: 'Renamed', position: 3 }]);

    const { cards } = await boardRead(id, '');
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ id: first.id, title: 'Renamed', position: 3 });
  });

  it('deletes only the requested cards', async () => {
    const id = await boardCreate('Cards', null, [], 0);
    const backlog = (await boardRead(id, '')).columns[0]!;
    const keep = card(backlog.id, { title: 'Keep' });
    const drop = card(backlog.id, { title: 'Drop' });
    await boardSaveCards(id, '', [keep, drop]);

    await boardSaveCards(id, '', [], [drop.id]);
    expect((await boardRead(id, '')).cards.map((current) => current.title)).toEqual(['Keep']);
  });

  it('rejects a column that belongs to another board', async () => {
    const first = await boardCreate('First', null, [], 0);
    const second = await boardCreate('Second', null, [], 0);
    const foreign = (await boardRead(second, '')).columns[0]!;

    expect(await caughtAsync(() => boardSaveCards(first, '', [card(foreign.id)]))).toMatchObject({
      code: 'invalid_column',
      exitCode: 1,
    });
  });

  it('refuses to overwrite a card owned by another board', async () => {
    const first = await boardCreate('First', null, [], 0);
    const second = await boardCreate('Second', null, [], 0);
    const secondBacklog = (await boardRead(second, '')).columns[0]!;
    const outsider = card(secondBacklog.id, { title: 'Theirs' });
    await boardSaveCards(second, '', [outsider]);

    const firstBacklog = (await boardRead(first, '')).columns[0]!;
    expect(await caughtAsync(() => boardSaveCards(first, '', [{ ...outsider, column_id: firstBacklog.id }]))).toMatchObject(
      { code: 'invalid_card', exitCode: 1 },
    );
  });

  it('does not delete another board card by id', async () => {
    const first = await boardCreate('First', null, [], 0);
    const second = await boardCreate('Second', null, [], 0);
    const secondBacklog = (await boardRead(second, '')).columns[0]!;
    const theirs = card(secondBacklog.id);
    await boardSaveCards(second, '', [theirs]);

    await boardSaveCards(first, '', [], [theirs.id]);
    expect((await boardRead(second, '')).cards).toHaveLength(1);
  });
});

describe('columns', () => {
  it('renames a column and deletes its cards when removed', async () => {
    const id = await boardCreate('Columns', null, ['Temp'], 0);
    const temp = (await boardRead(id, '')).columns.find((column) => column.name === 'Temp')!;

    await boardSaveColumns(id, '', [{ ...temp, name: 'Renamed' }]);
    expect((await boardRead(id, '')).columns.map((column) => column.name)).toEqual(['Backlog', 'Renamed']);

    await boardSaveCards(id, '', [card(temp.id)]);
    await boardSaveColumns(id, '', [], [temp.id]);
    const after = await boardRead(id, '');
    expect(after.columns.map((column) => column.name)).toEqual(['Backlog']);
    expect(after.cards).toEqual([]);
  });

  it('rejects a column id owned by another board', async () => {
    const first = await boardCreate('First', null, [], 0);
    const second = await boardCreate('Second', null, [], 0);
    const theirs = (await boardRead(second, '')).columns[0]!;
    expect(await caughtAsync(() => boardSaveColumns(first, '', [{ ...theirs, name: 'Stolen' }]))).toMatchObject({
      code: 'invalid_column',
    });
  });
});

describe('share tokens', () => {
  it('mints one token, exports a snapshot and revokes it', async () => {
    const id = await boardCreate('Shared', null, [], 0);
    const backlog = (await boardRead(id, '')).columns[0]!;
    await boardSaveCards(id, '', [card(backlog.id, { title: 'Visible' })]);

    const token = await boardViewToken(id, '');
    expect(await boardViewToken(id, '')).toBe(token);
    expect(existsSync(exportPath(token))).toBe(true);
    expect(readExport(token).cards.map((current) => current.title)).toEqual(['Visible']);

    await boardRevokeViewToken(id, '');
    expect(existsSync(exportPath(token))).toBe(false);
    const next = await boardViewToken(id, '');
    expect(next).not.toBe(token);
  });

  it('requires the password to mint a token', async () => {
    const id = await boardCreate('Shared', 'pw', [], 0);
    expect(await caughtAsync(() => boardViewToken(id, 'nope'))).toMatchObject({ code: 'wrong_password' });
  });
});

it('puts the database inside the config directory', async () => {
  await boardCreate('Where', null, [], 0);
  expect(existsSync(join(dir, 'kanban.db'))).toBe(true);
  expect(caught(() => readExport('missing'))).toMatchObject({ code: 'ENOENT' });
});
