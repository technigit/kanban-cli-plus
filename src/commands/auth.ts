import { requirePositional, stringFlag, warnExtraPositionals, type Args } from '../args.js';
import { backendForBoard, boardUrl, isUuid, readConfig, removeBoard, saveBoard, slugify, uniqueAlias, writeConfig } from '../config.js';
import { CliError, EXIT, bold, dim, isJsonMode, print, printJson, printTable } from '../output.js';
import { promptHidden } from '../prompt.js';
import { assertStatus, getStore } from '../store/index.js';

const UUID_ANYWHERE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/** Accepts a raw uuid or any kanbanthing.com board URL and returns the board uuid. */
export function extractBoardId(input: string): string {
  if (isUuid(input)) return input;
  const match = UUID_ANYWHERE.exec(input);
  if (match) return match[0];
  throw new CliError('usage', `'${input}' is not a board id or board URL.`, EXIT.usage);
}

export async function login(args: Args): Promise<void> {
  const id = extractBoardId(requirePositional(args, 1, 'board-id|board-url'));
  warnExtraPositionals(args, 1);
  const backend = backendForBoard(id);
  const store = await getStore(backend);

  const requiresPassword = await store.boardRequiresPassword(id);
  if (requiresPassword === null) throw new CliError('not_found', `No board with id ${id}.`, EXIT.notFound);

  let password = stringFlag(args, 'password') ?? process.env.KANBAN_PASSWORD ?? '';
  if (requiresPassword && !password) {
    if (!process.stdin.isTTY) {
      throw new CliError(
        'password_required',
        'This board is password protected. Pass --password <pw> or set KANBAN_PASSWORD.',
        EXIT.auth,
      );
    }
    password = await promptHidden('Board password: ');
  }

  assertStatus(await store.boardCheckPassword(id, password));
  const { board } = await store.boardRead(id, password);

  const config = readConfig();
  const alias = stringFlag(args, 'alias') ?? uniqueAlias(slugify(board.name), config.boards);
  saveBoard(alias, requiresPassword ? { id, password, backend } : { id, backend });

  if (isJsonMode()) return printJson({ ok: true, alias, id, name: board.name, backend, url: boardUrl(id, backend) });
  print(`Logged in to ${bold(board.name)} as '${alias}'.`);
}

export async function logout(args: Args): Promise<void> {
  const config = readConfig();
  const alias = args.positional[1] ?? config.current;
  warnExtraPositionals(args, 1);
  if (!alias) throw new CliError('no_board', 'No saved boards.', EXIT.notFound);
  removeBoard(alias);

  if (isJsonMode()) return printJson({ ok: true, alias });
  print(`Removed '${alias}'.`);
}

export async function boards(args: Args): Promise<void> {
  warnExtraPositionals(args, 0);
  const config = readConfig();
  const entries = Object.entries(config.boards).map(([alias, entry]) => ({
    alias,
    id: entry.id,
    current: alias === config.current,
    backend: entry.backend ?? 'remote',
    hasPassword: entry.password !== undefined,
  }));

  if (isJsonMode()) return printJson({ boards: entries, current: config.current ?? null });
  if (entries.length === 0) return print('No saved boards. Run `kbplus login <board-id>`.');
  printTable(
    entries.map((entry) => [
      entry.current ? '*' : ' ',
      entry.alias,
      dim(entry.id),
      dim(entry.backend),
      entry.hasPassword ? dim('password') : '',
    ]),
  );
}

export async function use(args: Args): Promise<void> {
  const alias = requirePositional(args, 1, 'alias');
  warnExtraPositionals(args, 1);
  const config = readConfig();
  if (!config.boards[alias]) throw new CliError('not_found', `No saved board aliased '${alias}'.`, EXIT.notFound);
  config.current = alias;
  writeConfig(config);

  if (isJsonMode()) return printJson({ ok: true, current: alias, id: config.boards[alias]!.id });
  print(`Now using '${alias}'.`);
}
