import { boolFlag, intFlag, requirePositional, stringFlag, warnExtraPositionals, type Args } from '../args.js';
import {
  boardUrl,
  newBoardBackend,
  readConfig,
  removeBoard,
  resolveTarget,
  saveBoard,
  slugify,
  uniqueAlias,
} from '../config.js';
import { CliError, EXIT, bold, dim, isJsonMode, print, printJson, printTable } from '../output.js';
import { confirm, promptHidden } from '../prompt.js';
import { getStore } from '../store/index.js';

export async function create(args: Args): Promise<void> {
  const name = requirePositional(args, 1, 'name');
  warnExtraPositionals(args, 1);
  const extraColumns = (stringFlag(args, 'columns') ?? '')
    .split(',')
    .map((column) => column.trim())
    .filter(Boolean);
  const backend = newBoardBackend();
  const days = resolveDays(args, backend);
  const password = stringFlag(args, 'password') ?? null;

  const id = await (await getStore(backend)).boardCreate(name, password, extraColumns, days);
  const alias = stringFlag(args, 'alias') ?? uniqueAlias(slugify(name), readConfig().boards);
  saveBoard(alias, password ? { id, password, backend } : { id, backend });

  if (isJsonMode()) {
    return printJson({ id, name, alias, backend, url: boardUrl(id, backend), columns: ['Backlog', ...extraColumns] });
  }
  print(`Created ${bold(name)}`);
  print(`  id       ${id}`);
  print(`  alias    ${alias}`);
  print(`  backend  ${backend}`);
  print(`  url      ${boardUrl(id, backend)}`);
}

/** `--days` sets an expiry; local boards default to never, hosted boards to 60 days. */
function resolveDays(args: Args, backend: 'local' | 'remote'): number {
  const noExpiry = boolFlag(args, 'no-expiry');
  const explicit = intFlag(args, 'days');
  if (noExpiry && explicit !== undefined) {
    throw new CliError('usage', 'Pass either --days or --no-expiry, not both.', EXIT.usage);
  }
  if (noExpiry) {
    if (backend === 'remote') {
      throw new CliError('usage', 'Hosted boards always expire; --no-expiry only applies to local boards.', EXIT.usage);
    }
    return 0;
  }
  const days = explicit ?? (backend === 'local' ? 0 : 60);
  if (days < 0 || !Number.isInteger(days)) {
    throw new CliError('usage', '--days must be a non-negative integer.', EXIT.usage);
  }
  if (backend === 'remote' && (days < 1 || days > 60)) {
    throw new CliError('usage', 'Hosted boards expire after 1-60 days.', EXIT.usage);
  }
  return days;
}

export async function board(args: Args): Promise<void> {
  warnExtraPositionals(args, 0);
  const target = resolveTarget(stringFlag(args, 'board'));
  const data = await (await getStore(target.backend)).boardRead(target.id, target.password);
  const counts = new Map(data.columns.map((column) => [column.id, 0]));
  for (const card of data.cards) counts.set(card.column_id, (counts.get(card.column_id) ?? 0) + 1);

  if (isJsonMode()) {
    return printJson({
      id: data.board.id,
      name: data.board.name,
      backend: target.backend,
      createdAt: data.board.created_at,
      expiresAt: data.board.expires_at,
      requiresPassword: data.board.requires_password,
      url: boardUrl(data.board.id, target.backend),
      cardCount: data.cards.length,
      columns: data.columns.map((column) => ({
        id: column.id,
        name: column.name,
        position: column.position,
        cardCount: counts.get(column.id) ?? 0,
      })),
    });
  }

  print(bold(data.board.name));
  print(`  id       ${data.board.id}`);
  print(`  backend  ${target.backend}`);
  print(`  expires  ${data.board.expires_at ? data.board.expires_at.slice(0, 10) : 'never'}`);
  print(`  password ${data.board.requires_password ? 'yes' : 'no'}`);
  print(`  url      ${boardUrl(data.board.id, target.backend)}`);
  print();
  printTable(data.columns.map((column) => [column.name, dim(String(counts.get(column.id) ?? 0))]));
}

export async function rename(args: Args): Promise<void> {
  const target = resolveTarget(stringFlag(args, 'board'));
  const name = requirePositional(args, 1, 'name');
  warnExtraPositionals(args, 1);
  await (await getStore(target.backend)).boardRename(target.id, target.password, name);

  if (isJsonMode()) return printJson({ ok: true, id: target.id, name });
  print(`Renamed to ${bold(name)}.`);
}

export async function password(args: Args): Promise<void> {
  warnExtraPositionals(args, 0);
  const target = resolveTarget(stringFlag(args, 'board'));
  const remove = boolFlag(args, 'remove');
  const set = stringFlag(args, 'set');
  if (remove && set !== undefined) {
    throw new CliError('usage', 'Pass either --set <pw> or --remove, not both.', EXIT.usage);
  }

  let next = remove ? '' : set;
  if (next === undefined) {
    if (!process.stdin.isTTY) throw new CliError('usage', 'Pass --set <pw> or --remove.', EXIT.usage);
    next = await promptHidden('New password (empty to remove): ');
  }

  await (await getStore(target.backend)).boardSetPassword(target.id, target.password, next);
  if (target.alias) {
    saveBoard(
      target.alias,
      next ? { id: target.id, password: next, backend: target.backend } : { id: target.id, backend: target.backend },
      false,
    );
  }

  if (isJsonMode()) return printJson({ ok: true, id: target.id, requiresPassword: next !== '' });
  print(next ? 'Password updated.' : 'Password removed.');
}

export async function remove(args: Args): Promise<void> {
  warnExtraPositionals(args, 0);
  const target = resolveTarget(stringFlag(args, 'board'));
  const store = await getStore(target.backend);
  if (!boolFlag(args, 'yes')) {
    if (!process.stdin.isTTY) {
      throw new CliError('confirm_required', 'Refusing to delete without --yes.', EXIT.usage);
    }
    const data = await store.boardRead(target.id, target.password);
    if (!(await confirm(`Permanently delete '${data.board.name}' and all its cards?`))) {
      throw new CliError('cancelled', 'Cancelled.', EXIT.usage);
    }
  }

  await store.boardDelete(target.id, target.password);
  for (const [alias, entry] of Object.entries(readConfig().boards)) {
    if (entry.id === target.id) removeBoard(alias);
  }

  if (isJsonMode()) return printJson({ ok: true, id: target.id });
  print('Board deleted.');
}
