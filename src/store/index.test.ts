import { afterEach, describe, expect, it } from 'vitest';
import { _setLocalLoaderForTest, getStore } from './index.js';

describe('getStore', () => {
  afterEach(() => {
    _setLocalLoaderForTest();
  });

  it('returns the remote store without loading local', async () => {
    _setLocalLoaderForTest(async () => {
      throw new Error('local loader should not be called');
    });
    const store = await getStore('remote');
    expect(typeof store.boardRead).toBe('function');
  });

  it('maps missing node:sqlite to a clear runtime error', async () => {
    const err = Object.assign(new Error('No such built-in module: node:sqlite'), {
      code: 'ERR_UNKNOWN_BUILTIN_MODULE',
    });
    _setLocalLoaderForTest(async () => {
      throw err;
    });
    await expect(getStore('local')).rejects.toMatchObject({
      code: 'runtime',
      exitCode: 1,
      message: expect.stringContaining('Local SQLite boards require Node 24+'),
    });
  });
});
