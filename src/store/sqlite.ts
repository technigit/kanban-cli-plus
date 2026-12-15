import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { configDir } from '../config.js';
import { CliError, EXIT } from '../output.js';
import {
  assertStatus,
  type BoardData,
  type BoardInfo,
  type BoardStore,
  type Card,
  type Column,
} from './types.js';

/**
 * Local backend: every board, column and card lives in one SQLite file,
 * defaulting to ~/.kanban/kanban.db (override with KANBAN_DB).
 */

const SCHEMA = `
CREATE TABLE boards (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  password_hash TEXT,
  created_at    TEXT NOT NULL,
  expires_at    TEXT,
  view_token    TEXT UNIQUE
);
CREATE TABLE columns (
  id       TEXT PRIMARY KEY,
  board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  name     TEXT NOT NULL,
  position INTEGER NOT NULL
);
CREATE INDEX columns_board ON columns (board_id, position);
CREATE TABLE cards (
  id          TEXT PRIMARY KEY,
  column_id   TEXT NOT NULL REFERENCES columns(id) ON DELETE CASCADE,
  title       TEXT NOT NULL,
  description TEXT,
  color       TEXT,
  due_date    TEXT,
  position    INTEGER NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX cards_column ON cards (column_id, position);
`;

type BoardRow = {
  id: string;
  name: string;
  password_hash: string | null;
  created_at: string;
  expires_at: string | null;
  view_token: string | null;
};

const DAY_MS = 24 * 60 * 60 * 1000;
const SCRYPT_KEYLEN = 32;
const SCHEMA_VERSION = 1;

let cached: { path: string; db: DatabaseSync } | undefined;

export function dbPath(): string {
  return process.env.KANBAN_DB ?? join(configDir(), 'kanban.db');
}

function db(): DatabaseSync {
  const path = dbPath();
  if (cached?.path === path) return cached.db;
  cached?.db.close();

  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const connection = new DatabaseSync(path);
  connection.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  migrate(connection);
  try {
    chmodSync(path, 0o600);
  } catch {
    // chmod is a no-op on Windows; the profile ACL protects the file there.
  }
  cached = { path, db: connection };
  return connection;
}

/** Closes the open handle so tests (or an embedder) can swap databases. */
export function closeLocalStore(): void {
  cached?.db.close();
  cached = undefined;
}

function migrate(connection: DatabaseSync): void {
  const row = connection.prepare('PRAGMA user_version').get() as { user_version: number } | undefined;
  const version = row?.user_version ?? 0;
  if (version >= SCHEMA_VERSION) return;

  transaction(connection, () => {
    connection.exec(SCHEMA);
    connection.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  });
}

function transaction<T>(connection: DatabaseSync, run: () => T): T {
  connection.exec('BEGIN IMMEDIATE');
  try {
    const result = run();
    connection.exec('COMMIT');
    return result;
  } catch (error) {
    try {
      connection.exec('ROLLBACK');
    } catch {
      // Already rolled back by SQLite.
    }
    throw error;
  }
}

function nowIso(): string {
  return new Date().toISOString();
}

function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const key = scryptSync(password, salt, SCRYPT_KEYLEN);
  return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`;
}

function passwordMatches(stored: string | null, attempt: string): boolean {
  if (stored === null) return true;
  const [scheme, saltHex, keyHex] = stored.split('$');
  if (scheme !== 'scrypt' || !saltHex || !keyHex) return false;
  const expected = Buffer.from(keyHex, 'hex');
  const actual = scryptSync(attempt, Buffer.from(saltHex, 'hex'), expected.length);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

function loadBoard(id: string): BoardRow | undefined {
  const row = db()
    .prepare('SELECT id, name, password_hash, created_at, expires_at, view_token FROM boards WHERE id = ?')
    .get(id) as BoardRow | undefined;
  if (!row) return undefined;
  if (row.expires_at !== null && Date.parse(row.expires_at) <= Date.now()) {
    db().prepare('DELETE FROM boards WHERE id = ?').run(id);
    return undefined;
  }
  return row;
}

/** Returns the board when the password is right, otherwise the status to report. */
function authorize(id: string, password: string): BoardRow | 'not_found' | 'wrong_password' {
  const board = loadBoard(id);
  if (!board) return 'not_found';
  return passwordMatches(board.password_hash, password) ? board : 'wrong_password';
}

function requireBoard(id: string, password: string): BoardRow {
  const result = authorize(id, password);
  if (result === 'not_found' || result === 'wrong_password') assertStatus(result);
  return result as BoardRow;
}

function toInfo(board: BoardRow): BoardInfo {
  return {
    id: board.id,
    created_at: board.created_at,
    name: board.name,
    expires_at: board.expires_at,
    requires_password: board.password_hash !== null,
  };
}

function columnsFor(boardId: string): Column[] {
  const rows = db()
    .prepare('SELECT id, board_id, name, position FROM columns WHERE board_id = ? ORDER BY position, name')
    .all(boardId) as unknown as Column[];
  return rows.map((row) => ({ id: row.id, board_id: row.board_id, name: row.name, position: row.position }));
}

function cardsFor(boardId: string): (Card & { created_at: string })[] {
  const rows = db()
    .prepare(
      `SELECT c.id, c.column_id, c.title, c.description, c.color, c.due_date, c.position, c.created_at
         FROM cards c JOIN columns col ON col.id = c.column_id
        WHERE col.board_id = ?
        ORDER BY c.position, c.title`,
    )
    .all(boardId) as unknown as (Card & { created_at: string })[];
  return rows.map((row) => ({
    id: row.id,
    column_id: row.column_id,
    title: row.title,
    description: row.description,
    color: row.color,
    due_date: row.due_date,
    position: row.position,
    created_at: row.created_at,
  }));
}

function snapshot(board: BoardRow): BoardData {
  return { board: toInfo(board), columns: columnsFor(board.id), cards: cardsFor(board.id) };
}

export function exportPath(token: string): string {
  return join(configDir(), 'exports', `${token}.json`);
}

export async function boardCreate(
  name: string,
  password: string | null,
  columns: string[],
  days: number,
): Promise<string> {
  const id = randomUUID();
  const created = nowIso();
  const expires = days > 0 ? new Date(Date.now() + days * DAY_MS).toISOString() : null;
  const connection = db();

  transaction(connection, () => {
    connection
      .prepare('INSERT INTO boards (id, name, password_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?)')
      .run(id, name, password ? hashPassword(password) : null, created, expires);

    const insertColumn = connection.prepare('INSERT INTO columns (id, board_id, name, position) VALUES (?, ?, ?, ?)');
    insertColumn.run(randomUUID(), id, 'Backlog', -1);
    columns.forEach((column, index) => insertColumn.run(randomUUID(), id, column, index));
  });

  return id;
}

export async function boardRead(id: string, password: string): Promise<BoardData> {
  return snapshot(requireBoard(id, password));
}

export async function boardRequiresPassword(id: string): Promise<boolean | null> {
  const board = loadBoard(id);
  return board ? board.password_hash !== null : null;
}

export async function boardCheckPassword(id: string, password: string): Promise<string> {
  const result = authorize(id, password);
  return typeof result === 'string' ? result : 'ok';
}

export async function boardSaveCards(
  id: string,
  password: string,
  cards: Card[],
  deleteIds: string[] = [],
): Promise<void> {
  requireBoard(id, password);
  const connection = db();
  const owned = new Set(
    (connection.prepare('SELECT id FROM columns WHERE board_id = ?').all(id) as unknown as { id: string }[]).map(
      (row) => row.id,
    ),
  );

  transaction(connection, () => {
    const upsert = connection.prepare(
      `INSERT INTO cards (id, column_id, title, description, color, due_date, position, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         column_id = excluded.column_id,
         title = excluded.title,
         description = excluded.description,
         color = excluded.color,
         due_date = excluded.due_date,
         position = excluded.position`,
    );
    for (const card of cards) {
      if (!owned.has(card.column_id)) {
        throw new CliError(
          'invalid_column',
          `Column ${card.column_id} does not belong to board ${id}.`,
          EXIT.runtime,
        );
      }
      const owner = connection
        .prepare(
          'SELECT col.board_id AS board_id FROM cards c JOIN columns col ON col.id = c.column_id WHERE c.id = ?',
        )
        .get(card.id) as { board_id: string } | undefined;
      if (owner && owner.board_id !== id) {
        throw new CliError('invalid_card', `Card ${card.id} belongs to another board.`, EXIT.runtime);
      }
      upsert.run(
        card.id,
        card.column_id,
        card.title,
        card.description,
        card.color,
        card.due_date,
        card.position,
        nowIso(),
      );
    }

    const remove = connection.prepare(
      'DELETE FROM cards WHERE id = ? AND column_id IN (SELECT id FROM columns WHERE board_id = ?)',
    );
    for (const cardId of deleteIds) remove.run(cardId, id);
  });
}

export async function boardSaveColumns(
  id: string,
  password: string,
  columns: { id: string; name: string; position: number }[],
  deleteIds: string[] = [],
): Promise<void> {
  requireBoard(id, password);
  const connection = db();

  transaction(connection, () => {
    const upsert = connection.prepare(
      `INSERT INTO columns (id, board_id, name, position) VALUES (?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET name = excluded.name, position = excluded.position`,
    );
    for (const column of columns) {
      const owner = connection.prepare('SELECT board_id FROM columns WHERE id = ?').get(column.id) as
        | { board_id: string }
        | undefined;
      if (owner && owner.board_id !== id) {
        throw new CliError('invalid_column', `Column ${column.id} belongs to another board.`, EXIT.runtime);
      }
      upsert.run(column.id, id, column.name, column.position);
    }

    const remove = connection.prepare('DELETE FROM columns WHERE id = ? AND board_id = ?');
    for (const columnId of deleteIds) remove.run(columnId, id);
  });
}

export async function boardRename(id: string, password: string, name: string): Promise<void> {
  requireBoard(id, password);
  db().prepare('UPDATE boards SET name = ? WHERE id = ?').run(name, id);
}

export async function boardDelete(id: string, password: string): Promise<void> {
  const board = requireBoard(id, password);
  if (board.view_token) rmSync(exportPath(board.view_token), { force: true });
  db().prepare('DELETE FROM boards WHERE id = ?').run(id);
}

export async function boardSetPassword(id: string, current: string, next: string): Promise<void> {
  requireBoard(id, current);
  db()
    .prepare('UPDATE boards SET password_hash = ? WHERE id = ?')
    .run(next ? hashPassword(next) : null, id);
}

export async function boardViewToken(id: string, password: string): Promise<string> {
  const board = requireBoard(id, password);
  const token = board.view_token ?? randomUUID();
  if (board.view_token !== token) db().prepare('UPDATE boards SET view_token = ? WHERE id = ?').run(token, id);

  const path = exportPath(token);
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const payload = { ...snapshot(board), exportedAt: nowIso() };
  writeFileSync(path, JSON.stringify(payload, null, 2) + '\n', { mode: 0o600 });
  return token;
}

export async function boardRevokeViewToken(id: string, password: string): Promise<void> {
  const board = requireBoard(id, password);
  if (!board.view_token) return;
  rmSync(exportPath(board.view_token), { force: true });
  db().prepare('UPDATE boards SET view_token = NULL WHERE id = ?').run(id);
}

export const store: BoardStore = {
  boardCreate,
  boardRead,
  boardRequiresPassword,
  boardCheckPassword,
  boardSaveCards,
  boardSaveColumns,
  boardRename,
  boardDelete,
  boardSetPassword,
  boardViewToken,
  boardRevokeViewToken,
  shareLocation: exportPath,
};

/** Reads a share export back; used by tests and by anyone importing a snapshot. */
export function readExport(token: string): BoardData {
  const raw = readFileSync(exportPath(token), 'utf8');
  return JSON.parse(raw) as BoardData;
}
