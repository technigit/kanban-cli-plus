import { randomUUID } from 'node:crypto';
import { intFlag, requirePositional, stringFlag, warnExtraPositionals, type Args } from '../args.js';
import { resolveTarget } from '../config.js';
import { CliError, EXIT, bold, dim, isJsonMode, print, printJson, printTable } from '../output.js';
import { resolveColumn, short } from '../resolve.js';
import { getStore } from '../store/index.js';
import type { Column } from '../store/types.js';

export async function columns(args: Args): Promise<void> {
  warnExtraPositionals(args, 0);
  const target = resolveTarget(stringFlag(args, 'board'));
  const data = await (await getStore(target.backend)).boardRead(target.id, target.password);
  const counts = new Map<string, number>();
  for (const card of data.cards) counts.set(card.column_id, (counts.get(card.column_id) ?? 0) + 1);

  const listed = data.columns.map((column) => ({
    id: column.id,
    name: column.name,
    position: column.position,
    cardCount: counts.get(column.id) ?? 0,
  }));

  if (isJsonMode()) return printJson({ columns: listed });
  printTable(listed.map((column) => [dim(short(column.id)), column.name, dim(String(column.cardCount))]));
}

export async function column(args: Args): Promise<void> {
  const action = args.positional[1];
  if (action === 'add') return addColumn(args);
  if (action === 'rename') return renameColumn(args);
  if (action === 'rm') return removeColumn(args);
  throw new CliError('usage', 'Usage: kbplus column <add|rename|rm> ...', EXIT.usage);
}

async function addColumn(args: Args): Promise<void> {
  const target = resolveTarget(stringFlag(args, 'board'));
  const name = requirePositional(args, 2, 'name');
  warnExtraPositionals(args, 2);
  const store = await getStore(target.backend);
  const data = await store.boardRead(target.id, target.password);
  const index = intFlag(args, 'position');
  const created: Column = { id: randomUUID(), board_id: target.id, name, position: 0 };

  let updates: { id: string; name: string; position: number }[];
  if (index === undefined) {
    created.position = Math.max(-1, ...data.columns.map((existing) => existing.position)) + 1;
    updates = [row(created)];
  } else {
    const ordered = data.columns.filter((existing) => existing.position >= 0).sort((a, b) => a.position - b.position);
    ordered.splice(Math.max(0, Math.min(index, ordered.length)), 0, created);
    updates = ordered.map((existing, position) => ({ ...row(existing), position }));
    created.position = updates.find((update) => update.id === created.id)!.position;
  }
  await store.boardSaveColumns(target.id, target.password, updates);

  if (isJsonMode()) return printJson({ ok: true, column: row(created) });
  print(`Added column ${bold(name)}.`);
}

async function renameColumn(args: Args): Promise<void> {
  const target = resolveTarget(stringFlag(args, 'board'));
  const current = requirePositional(args, 2, 'name');
  const next = requirePositional(args, 3, 'new-name');
  warnExtraPositionals(args, 3);
  const store = await getStore(target.backend);
  const data = await store.boardRead(target.id, target.password);
  const found = resolveColumn(data.columns, current);
  await store.boardSaveColumns(target.id, target.password, [{ ...row(found), name: next }]);

  if (isJsonMode()) return printJson({ ok: true, column: { ...row(found), name: next } });
  print(`Renamed ${found.name} to ${bold(next)}.`);
}

async function removeColumn(args: Args): Promise<void> {
  const target = resolveTarget(stringFlag(args, 'board'));
  const name = requirePositional(args, 2, 'name');
  warnExtraPositionals(args, 2);
  const store = await getStore(target.backend);
  const data = await store.boardRead(target.id, target.password);
  const found = resolveColumn(data.columns, name);
  await store.boardSaveColumns(target.id, target.password, [], [found.id]);

  if (isJsonMode()) return printJson({ ok: true, id: found.id });
  print(`Deleted column ${bold(found.name)} and its cards.`);
}

function row(column: Column): { id: string; name: string; position: number } {
  return { id: column.id, name: column.name, position: column.position };
}
