import { afterEach, describe, expect, it, vi } from 'vitest';
import { boardRead, boardSaveCards, rpc } from './remote.js';
import { assertStatus } from './types.js';

function caught(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  throw new Error('expected a throw');
}

function mockFetch(body: unknown, status = 200) {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => vi.unstubAllGlobals());

describe('rpc', () => {
  it('posts named args to the function endpoint with the anon key', async () => {
    const fetchMock = mockFetch('ok');
    await rpc('board_rename', { board_id_param: 'b', new_name: 'x' });

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/\/rest\/v1\/rpc\/board_rename$/);
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).apikey).toBeTruthy();
    expect(JSON.parse(init.body as string)).toEqual({ board_id_param: 'b', new_name: 'x' });
  });

  it('turns a non-2xx response into a runtime error', async () => {
    mockFetch({ message: 'boom' }, 500);
    await expect(rpc('board_rename', {})).rejects.toMatchObject({ code: 'rpc_failed', exitCode: 1 });
  });

  it('turns a network failure into a runtime error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('ECONNREFUSED'); }));
    await expect(rpc('board_rename', {})).rejects.toMatchObject({ code: 'network', exitCode: 1 });
  });
});

describe('assertStatus', () => {
  it('passes ok through', () => {
    expect(() => assertStatus('ok')).not.toThrow();
  });

  it('maps wrong_password to exit 3', () => {
    expect(caught(() => assertStatus('wrong_password'))).toMatchObject({ code: 'wrong_password', exitCode: 3 });
  });

  it('maps not_found to exit 4', () => {
    expect(caught(() => assertStatus('not_found'))).toMatchObject({ code: 'not_found', exitCode: 4 });
  });

  it('maps anything else to exit 1', () => {
    expect(caught(() => assertStatus('weird'))).toMatchObject({ code: 'rpc_status', exitCode: 1 });
  });
});

describe('board wrappers', () => {
  it('returns the payload when board_read says ok', async () => {
    mockFetch({ status: 'ok', board: { name: 'B' }, columns: [], cards: [] });
    await expect(boardRead('b', '')).resolves.toMatchObject({ board: { name: 'B' } });
  });

  it('raises an auth error when board_read says wrong_password', async () => {
    mockFetch({ status: 'wrong_password' });
    await expect(boardRead('b', 'nope')).rejects.toMatchObject({ exitCode: 3 });
  });

  it('sends cards and delete ids as named args', async () => {
    const fetchMock = mockFetch('ok');
    await boardSaveCards('b', 'pw', [], ['card-1']);
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(init.body as string)).toEqual({
      board_id_param: 'b',
      password_attempt: 'pw',
      cards_param: [],
      delete_ids: ['card-1'],
    });
  });
});
