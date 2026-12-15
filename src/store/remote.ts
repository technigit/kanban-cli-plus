import { SUPABASE_ANON_KEY, SUPABASE_URL, shareUrl } from '../config.js';
import { CliError, EXIT } from '../output.js';
import { assertStatus, type BoardData, type BoardStore, type Card } from './types.js';

/** POSTs to a PostgREST RPC endpoint and returns its JSON result. */
export async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(args),
    });
  } catch (cause) {
    throw new CliError('network', `Could not reach ${SUPABASE_URL}: ${(cause as Error).message}`, EXIT.runtime);
  }

  const body = await response.text();
  if (!response.ok) {
    throw new CliError('rpc_failed', `${fn} failed (HTTP ${response.status}): ${body.slice(0, 300)}`, EXIT.runtime);
  }
  return (body ? JSON.parse(body) : null) as T;
}

export function boardCreate(name: string, password: string | null, columns: string[], days: number): Promise<string> {
  return rpc('board_create', {
    name_param: name,
    password_param: password,
    extra_columns: columns,
    days_param: days,
  });
}

export async function boardRead(id: string, password: string): Promise<BoardData> {
  const data = await rpc<{ status: string } & Partial<BoardData>>('board_read', {
    board_id_param: id,
    password_attempt: password,
    include_history: false,
  });
  assertStatus(data.status);
  return { board: data.board!, columns: data.columns ?? [], cards: data.cards ?? [] };
}

export function boardRequiresPassword(id: string): Promise<boolean | null> {
  return rpc('board_requires_password', { board_id_param: id });
}

export function boardCheckPassword(id: string, password: string): Promise<string> {
  return rpc('board_check_password', { board_id_param: id, password_attempt: password });
}

export async function boardSaveCards(id: string, password: string, cards: Card[], deleteIds: string[] = []): Promise<void> {
  assertStatus(
    await rpc<string>('board_save_cards', {
      board_id_param: id,
      password_attempt: password,
      cards_param: cards,
      delete_ids: deleteIds,
    }),
  );
}

export async function boardSaveColumns(
  id: string,
  password: string,
  columns: { id: string; name: string; position: number }[],
  deleteIds: string[] = [],
): Promise<void> {
  assertStatus(
    await rpc<string>('board_save_columns', {
      board_id_param: id,
      password_attempt: password,
      columns_param: columns,
      delete_ids: deleteIds,
    }),
  );
}

export async function boardRename(id: string, password: string, name: string): Promise<void> {
  assertStatus(await rpc<string>('board_rename', { board_id_param: id, password_attempt: password, new_name: name }));
}

export async function boardDelete(id: string, password: string): Promise<void> {
  assertStatus(await rpc<string>('board_delete', { board_id_param: id, password_attempt: password }));
}

export async function boardSetPassword(id: string, current: string, next: string): Promise<void> {
  assertStatus(
    await rpc<string>('board_set_password', {
      board_id_param: id,
      current_password: current,
      new_password: next,
    }),
  );
}

export async function boardViewToken(id: string, password: string): Promise<string> {
  const data = await rpc<{ status: string; view_token?: string }>('board_view_token', {
    board_id_param: id,
    password_attempt: password,
  });
  assertStatus(data.status);
  return data.view_token!;
}

export async function boardRevokeViewToken(id: string, password: string): Promise<void> {
  assertStatus(await rpc<string>('board_revoke_view_token', { board_id_param: id, password_attempt: password }));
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
  shareLocation: shareUrl,
};
