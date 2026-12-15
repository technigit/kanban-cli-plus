import { CliError, EXIT } from '../output.js';

export type Backend = 'local' | 'remote';

export type Card = {
  id: string;
  column_id: string;
  title: string;
  description: string | null;
  color: string | null;
  due_date: string | null;
  position: number;
};

export type Column = { id: string; board_id: string; name: string; position: number };

export type BoardInfo = {
  id: string;
  created_at: string;
  name: string;
  expires_at: string | null;
  requires_password: boolean;
};

export type BoardData = { board: BoardInfo; columns: Column[]; cards: Card[] };

/**
 * The 12 operations the commands need. The remote implementation maps them
 * onto PostgREST RPC calls; the local one onto SQLite. Both must behave the same
 * way, including the status strings `assertStatus` understands.
 */
export type BoardStore = {
  boardCreate(name: string, password: string | null, columns: string[], days: number): Promise<string>;
  boardRead(id: string, password: string): Promise<BoardData>;
  boardRequiresPassword(id: string): Promise<boolean | null>;
  boardCheckPassword(id: string, password: string): Promise<string>;
  boardSaveCards(id: string, password: string, cards: Card[], deleteIds?: string[]): Promise<void>;
  boardSaveColumns(
    id: string,
    password: string,
    columns: { id: string; name: string; position: number }[],
    deleteIds?: string[],
  ): Promise<void>;
  boardRename(id: string, password: string, name: string): Promise<void>;
  boardDelete(id: string, password: string): Promise<void>;
  boardSetPassword(id: string, current: string, next: string): Promise<void>;
  boardViewToken(id: string, password: string): Promise<string>;
  boardRevokeViewToken(id: string, password: string): Promise<void>;
  /** Where a share token lives: a hosted URL remotely, a JSON file locally. */
  shareLocation(token: string): string;
};

/** Turns an RPC status string into success or the matching CliError. */
export function assertStatus(status: string): void {
  if (status === 'ok') return;
  if (status === 'wrong_password') {
    throw new CliError(
      'wrong_password',
      'Wrong password for this board. Pass --password or set KANBAN_PASSWORD.',
      EXIT.auth,
    );
  }
  if (status === 'not_found') throw new CliError('not_found', 'Board not found or expired.', EXIT.notFound);
  throw new CliError('rpc_status', `Unexpected status from server: ${status}`, EXIT.runtime);
}
