import { boolFlag, stringFlag, warnExtraPositionals, type Args } from '../args.js';
import { resolveTarget } from '../config.js';
import { isJsonMode, print, printJson } from '../output.js';
import { getStore } from '../store/index.js';

export async function share(args: Args): Promise<void> {
  warnExtraPositionals(args, 0);
  const target = resolveTarget(stringFlag(args, 'board'));
  const store = await getStore(target.backend);

  if (boolFlag(args, 'revoke')) {
    await store.boardRevokeViewToken(target.id, target.password);
    if (isJsonMode()) return printJson({ ok: true, revoked: true });
    return print('Share link revoked.');
  }

  const token = await store.boardViewToken(target.id, target.password);
  if (isJsonMode()) return printJson({ token, url: store.shareLocation(token) });
  print(store.shareLocation(token));
}
