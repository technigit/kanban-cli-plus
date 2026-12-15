import { randomUUID } from 'node:crypto';
import { boolFlag, intFlag, requirePositional, stringFlag, type Args } from '../args.js';
import { resolveTarget } from '../config.js';
import { CliError, EXIT, bold, dim, isJsonMode, print, printJson, printTable } from '../output.js';
import { parseDue, resolveCard, resolveColumn, short } from '../resolve.js';
import { getStore } from '../store/index.js';
import type { Card, Column } from '../store/types.js';

export async function ls(args: Args): Promise<void> {
  const target = resolveTarget(stringFlag(args, 'board'));
  const data = await getStore(target.backend).boardRead(target.id, target.password);
  const filter = stringFlag(args, 'column');
  const columns = filter ? [resolveColumn(data.columns, filter)] : sortByPosition(data.columns);
  const showEmpty = boolFlag(args, 'all') || filter !== undefined;

  if (isJsonMode()) {
    const names = new Map(data.columns.map((column) => [column.id, column.name]));
    const wanted = new Set(columns.map((column) => column.id));
    return printJson({
      cards: sortByPosition(data.cards)
        .filter((card) => wanted.has(card.column_id))
        .map((card) => ({ ...card, column: names.get(card.column_id) ?? null })),
    });
  }

  let printed = false;
  for (const column of columns) {
    const cards = sortByPosition(data.cards.filter((card) => card.column_id === column.id));
    if (cards.length === 0 && !showEmpty) continue;
    if (printed) print();
    printed = true;
    print(bold(column.name));
    if (cards.length === 0) {
      print(dim('  (empty)'));
      continue;
    }
    printTable(cards.map((card) => ['  ' + dim(short(card.id)), card.title, dim(dueLabel(card))]));
  }
  if (!printed) print(dim('No cards.'));
}

export async function add(args: Args): Promise<void> {
  const target = resolveTarget(stringFlag(args, 'board'));
  const title = requirePositional(args, 1, 'title');
  const store = getStore(target.backend);
  const data = await store.boardRead(target.id, target.password);
  const columnName = stringFlag(args, 'column');
  const column = columnName ? resolveColumn(data.columns, columnName) : defaultColumn(data.columns);
  const due = stringFlag(args, 'due');

  const card: Card = {
    id: randomUUID(),
    column_id: column.id,
    title,
    description: stringFlag(args, 'desc') || null,
    color: stringFlag(args, 'color') || null,
    due_date: due ? parseDue(due) : null,
    position: nextPosition(data.cards, column.id),
  };
  await store.boardSaveCards(target.id, target.password, [card]);

  if (isJsonMode()) return printJson({ ok: true, card: { ...card, column: column.name } });
  print(`Added ${dim(short(card.id))} ${bold(title)} to ${column.name}.`);
}

export async function mv(args: Args): Promise<void> {
  const target = resolveTarget(stringFlag(args, 'board'));
  const cardRef = requirePositional(args, 1, 'card');
  const columnRef = requirePositional(args, 2, 'column');
  const store = getStore(target.backend);
  const data = await store.boardRead(target.id, target.password);
  const card = resolveCard(data.cards, cardRef);
  const column = resolveColumn(data.columns, columnRef);
  const index = intFlag(args, 'position');

  let updates: Card[];
  if (index === undefined) {
    updates = [{ ...toRow(card), column_id: column.id, position: nextPosition(data.cards, column.id) }];
  } else {
    const destination = sortByPosition(data.cards.filter((other) => other.column_id === column.id && other.id !== card.id));
    destination.splice(Math.max(0, Math.min(index, destination.length)), 0, card);
    updates = destination.map((other, position) => ({ ...toRow(other), column_id: column.id, position }));
  }
  await store.boardSaveCards(target.id, target.password, updates);

  const moved = updates.find((update) => update.id === card.id)!;
  if (isJsonMode()) return printJson({ ok: true, card: { ...moved, column: column.name } });
  print(`Moved ${bold(card.title)} to ${column.name}.`);
}

export async function edit(args: Args): Promise<void> {
  const target = resolveTarget(stringFlag(args, 'board'));
  const cardRef = requirePositional(args, 1, 'card');
  const store = getStore(target.backend);
  const data = await store.boardRead(target.id, target.password);
  const card = resolveCard(data.cards, cardRef);

  const title = stringFlag(args, 'title');
  const description = stringFlag(args, 'desc');
  const color = stringFlag(args, 'color');
  const due = stringFlag(args, 'due');
  if (title === undefined && description === undefined && color === undefined && due === undefined) {
    throw new CliError('usage', 'Pass at least one of --title, --desc, --due, --color.', EXIT.usage);
  }

  const updated: Card = {
    ...toRow(card),
    title: title ?? card.title,
    description: description === undefined ? card.description : description || null,
    color: color === undefined ? card.color : color || null,
    due_date: due === undefined ? card.due_date : due ? parseDue(due) : null,
  };
  await store.boardSaveCards(target.id, target.password, [updated]);

  const columnName = data.columns.find((column) => column.id === updated.column_id)?.name ?? null;
  if (isJsonMode()) return printJson({ ok: true, card: { ...updated, column: columnName } });
  print(`Updated ${dim(short(updated.id))} ${bold(updated.title)}.`);
}

export async function rm(args: Args): Promise<void> {
  const target = resolveTarget(stringFlag(args, 'board'));
  const cardRef = requirePositional(args, 1, 'card');
  const store = getStore(target.backend);
  const data = await store.boardRead(target.id, target.password);
  const card = resolveCard(data.cards, cardRef);
  await store.boardSaveCards(target.id, target.password, [], [card.id]);

  if (isJsonMode()) return printJson({ ok: true, id: card.id });
  print(`Deleted ${bold(card.title)}.`);
}

function toRow(card: Card): Card {
  return {
    id: card.id,
    column_id: card.column_id,
    title: card.title,
    description: card.description,
    color: card.color,
    due_date: card.due_date,
    position: card.position,
  };
}

function sortByPosition<T extends { position: number }>(items: T[]): T[] {
  return [...items].sort((a, b) => a.position - b.position);
}

function nextPosition(cards: Card[], columnId: string): number {
  const positions = cards.filter((card) => card.column_id === columnId).map((card) => card.position);
  return positions.length === 0 ? 0 : Math.max(...positions) + 1;
}

/** The leftmost column after Backlog, falling back to Backlog itself. */
function defaultColumn(columns: Column[]): Column {
  const sorted = sortByPosition(columns);
  if (sorted.length === 0) throw new CliError('no_columns', 'This board has no columns.', EXIT.notFound);
  return sorted.find((column) => column.position >= 0) ?? sorted[0]!;
}

function dueLabel(card: Card): string {
  return card.due_date ? `due ${card.due_date.slice(0, 10)}` : '';
}
