#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { parseArgs, type Args } from './args.js';
import { boolFlag } from './args.js';
import { setBackendOverride } from './config.js';
import { CliError, EXIT, bold, configureOutput, dim, isJsonMode, print, printJson, warn } from './output.js';
import { activeBackend, setActiveBackend } from './store/index.js';
import { notifyIfOutdated } from './update.js';
import { boards, login, logout, use } from './commands/auth.js';
import { board, create, password, remove, rename } from './commands/board.js';
import { add, edit, ls, mv, rm, show } from './commands/cards.js';
import { column, columns } from './commands/columns.js';
import { share } from './commands/share.js';

const VERSION = (JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string })
  .version;

type Command = { run: (args: Args) => Promise<void>; usage: string; summary: string };

const GLOBAL_FLAGS = new Set(['json', 'no-color', 'help', 'version', 'board', 'local', 'remote']);
const ALLOWED_FLAGS: Record<string, Set<string>> = {
  login: new Set(['alias', 'password']),
  logout: new Set(),
  boards: new Set(),
  use: new Set(),
  create: new Set(['columns', 'days', 'no-expiry', 'password', 'alias']),
  board: new Set(),
  ls: new Set(['column', 'columns', 'except', 'exclude', 'match', 'title-only', 'desc-only', 'color', 'all']),
  show: new Set(),
  add: new Set(['column', 'desc', 'due', 'color']),
  mv: new Set(['position']),
  edit: new Set(['title', 'desc', 'due', 'color']),
  rm: new Set(),
  columns: new Set(),
  column: new Set(['position']),
  rename: new Set(),
  password: new Set(['set', 'remove']),
  share: new Set(['revoke']),
  delete: new Set(['yes']),
  version: new Set(),
  help: new Set(),
};

function assertAllowedFlags(name: string, args: Args): void {
  const allowed = ALLOWED_FLAGS[name];
  if (!allowed) return;
  for (const flag of Object.keys(args.flags)) {
    if (GLOBAL_FLAGS.has(flag) || allowed.has(flag)) continue;
    throw new CliError('usage', `Unknown flag --${flag} for '${name}'. Run \`kbplus help ${name}\`.`, EXIT.usage);
  }
}

const COMMANDS: Record<string, Command> = {
  login: {
    run: login,
    usage: 'login <board-id|board-url> [--alias <name>] [--password <pw>]',
    summary: 'Save a board so later commands can use it.',
  },
  logout: { run: logout, usage: 'logout [alias]', summary: 'Forget a saved board (defaults to the current one).' },
  boards: { run: boards, usage: 'boards', summary: 'List saved boards, marking the current one.' },
  use: { run: use, usage: 'use <alias>', summary: 'Make a saved board the current one.' },
  create: {
    run: create,
    usage: 'create <name> [--columns "To Do,Doing,Done"] [--days 60|--no-expiry] [--password <pw>] [--alias <name>]',
    summary: 'Create a board and save it. Hosted boards expire after --days (1-60); local boards never expire unless --days is set.',
  },
  board: { run: board, usage: 'board', summary: 'Show the current board: name, expiry, columns and card counts.' },
  ls: {
    run: ls,
    usage:
      'ls [--column <name>] [--columns <a,b>] [--except <a,b>] [--match <text>] [--title-only|--desc-only] [--color <name|hex>] [--all]',
    summary: 'List cards grouped by column. Select/exclude columns and filter by text/color; --all shows empty columns.',
  },
  show: { run: show, usage: 'show <card>', summary: 'Show full details for one card.' },
  add: {
    run: add,
    usage: 'add <title> [--column <name>] [--desc <text>] [--due <date>] [--color <hex>]',
    summary: 'Append a card to a column (default: the first column after Backlog).',
  },
  mv: { run: mv, usage: 'mv <card> <column> [--position <n>]', summary: 'Move a card to another column.' },
  edit: {
    run: edit,
    usage: 'edit <card> [--title <t>] [--desc <d>] [--due <date>] [--color <c>]',
    summary: 'Change a card. Pass an empty value to clear a field.',
  },
  rm: { run: rm, usage: 'rm <card>', summary: 'Delete a card.' },
  columns: { run: columns, usage: 'columns', summary: 'List columns with card counts.' },
  column: {
    run: column,
    usage: 'column add <name> [--position <n>] | column rename <name> <new> | column rm <name>',
    summary: 'Manage columns. Removing a column also deletes its cards.',
  },
  rename: { run: rename, usage: 'rename <name>', summary: 'Rename the board.' },
  password: { run: password, usage: 'password [--set <pw>] [--remove]', summary: 'Set or remove the board password.' },
  share: { run: share, usage: 'share [--revoke]', summary: 'Print or rotate the read-only share link.' },
  delete: { run: remove, usage: 'delete [--yes]', summary: 'Permanently delete the board.' },
  version: { run: version, usage: 'version', summary: 'Print the installed version.' },
  help: { run: help, usage: 'help [command]', summary: 'Show this help, or help for one command.' },
};

async function version(args: Args): Promise<void> {
  const { warnExtraPositionals } = await import('./args.js');
  warnExtraPositionals(args, 0);
  if (isJsonMode()) return printJson({ version: VERSION });
  print(VERSION);
}

async function help(args: Args): Promise<void> {
  const { warnExtraPositionals } = await import('./args.js');
  const name = args.positional[1];
  if (name) {
    const command = COMMANDS[name];
    if (!command) throw new CliError('usage', `Unknown command '${name}'.`, EXIT.usage);
    warnExtraPositionals(args, 1);
    print(`Usage: kbplus ${command.usage}`);
    print();
    print(`  ${command.summary}`);
    return;
  }
  warnExtraPositionals(args, 0);

  print('kbplus - drive a KanbanThing board from the terminal');
  print();
  print('Usage: kbplus <command> [args] [flags]');
  print();
  print(bold('Commands'));
  for (const command of Object.values(COMMANDS)) print(`  ${command.usage}`);
  print();
  print(bold('Global flags'));
  print('  --json              print one JSON object to stdout and nothing else');
  print('  --board <ref>       target a saved alias or a board uuid');
  print('  --local, --remote   force the local SQLite or the hosted backend (local requires Node 24+)');
  print('  --no-color          disable ANSI colour');
  print('  --help, --version');
  print();
  print(bold('Environment'));
  print('  KANBAN_BOARD, KANBAN_PASSWORD, KANBAN_CONFIG_DIR, KANBAN_NO_UPDATE_CHECK');
  print('  KANBAN_BACKEND=local|remote, KANBAN_DB (local database path)');
  print('  KANBAN_SUPABASE_URL, KANBAN_SUPABASE_ANON_KEY (self-hosting)');
  print();
  print(dim('Hosted boards work on Node 20+. Local SQLite requires Node 24+.'));
  print(dim('Docs: https://github.com/tronschell/kanban-cli'));
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  configureOutput(argv.includes('--json'), argv.includes('--no-color'));

  const args = parseArgs(argv);
  const forced = backendFlag(args);
  setBackendOverride(forced);
  if (forced) setActiveBackend(forced);
  const name = args.positional[0];

  if (!name) return args.flags.version === true ? version(args) : help(args);

  const command = COMMANDS[name];
  if (!command) throw new CliError('usage', `Unknown command '${name}'. Run \`kbplus help\`.`, EXIT.usage);
  if (args.flags.help === true) return help({ positional: ['help', name], flags: {} });
  assertAllowedFlags(name, args);

  await command.run(args);
}

function backendFlag(args: Args): 'local' | 'remote' | undefined {
  const local = boolFlag(args, 'local');
  const remote = boolFlag(args, 'remote');
  if (local && remote) throw new CliError('usage', 'Pass either --local or --remote, not both.', EXIT.usage);
  return local ? 'local' : remote ? 'remote' : undefined;
}

try {
  await main();
  await notifyIfOutdated(VERSION, activeBackend());
} catch (thrown) {
  const error =
    thrown instanceof CliError
      ? thrown
      : new CliError('internal', thrown instanceof Error ? thrown.message : String(thrown), EXIT.runtime);
  if (isJsonMode()) process.stderr.write(JSON.stringify({ error: { code: error.code, message: error.message } }) + '\n');
  else warn(error.message);
  process.exitCode = error.exitCode;
}
