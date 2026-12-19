import { randomUUID } from 'node:crypto';
import { boolFlag, intFlag, requirePositional, stringFlag, stringListFlag, warnExtraPositionals, type Args } from '../args.js';
import { resolveTarget } from '../config.js';
import {
  CliError,
  EXIT,
  bold,
  dim,
  isJsonMode,
  paint,
  resolveColor,
  colorQueryBucket,
  colorBucketName,
  print,
  printJson,
  printTable,
} from '../output.js';
import { parseDue, resolveCard, resolveColumn, short } from '../resolve.js';
import { getStore } from '../store/index.js';
import type { Card, Column } from '../store/types.js';

export async function ls(args: Args): Promise<void> {
  warnExtraPositionals(args, 0);
  const target = resolveTarget(stringFlag(args, 'board'));
  const data = await (await getStore(target.backend)).boardRead(target.id, target.password);
  const include = [...stringListFlag(args, 'column'), ...stringListFlag(args, 'columns')];
  const exclude = [...stringListFlag(args, 'except'), ...stringListFlag(args, 'exclude')];
  const match = stringFlag(args, 'match');
  const titleOnly = boolFlag(args, 'title-only');
  const descOnly = boolFlag(args, 'desc-only');
  const colorQuery = stringFlag(args, 'color');
  if (titleOnly && descOnly) throw new CliError('usage', 'Pass either --title-only or --desc-only, not both.', EXIT.usage);
  if ((titleOnly || descOnly) && match === undefined) {
    throw new CliError('usage', '--title-only/--desc-only requires --match.', EXIT.usage);
  }
  if (match !== undefined && match.trim() === '') {
    throw new CliError('usage', '--match must not be empty.', EXIT.usage);
  }
  const needle = match?.trim().toLowerCase();
  const wantedColor = colorQuery ? colorQueryBucket(colorQuery) : undefined;
  if (colorQuery && !wantedColor) {
    throw new CliError('usage', `Could not understand color '${colorQuery}'. Try a hex value like #ff8800 or a name like orange.`, EXIT.usage);
  }

  const sortedColumns = sortByPosition(data.columns);
  const includedIds = include.length > 0 ? new Set(include.map((name) => resolveColumn(data.columns, name).id)) : null;
  const excludedIds = new Set(exclude.map((name) => resolveColumn(data.columns, name).id));
  let columns = includedIds ? sortedColumns.filter((column) => includedIds.has(column.id)) : sortedColumns;
  if (excludedIds.size > 0) columns = columns.filter((column) => !excludedIds.has(column.id));
  const showEmpty = boolFlag(args, 'all') || include.length > 0;
  const names = new Map(data.columns.map((column) => [column.id, column.name]));
  const wanted = new Set(columns.map((column) => column.id));

  const matchesCard = (card: Card): boolean => {
    if (needle) {
      const inTitle = card.title.toLowerCase().includes(needle);
      const inDesc = (card.description ?? '').toLowerCase().includes(needle);
      const textMatch = titleOnly ? inTitle : descOnly ? inDesc : inTitle || inDesc;
      if (!textMatch) return false;
    }
    if (wantedColor) {
      if (colorBucketName(card.color) !== wantedColor) return false;
    }
    return true;
  };

  if (isJsonMode()) {
    return printJson({
      cards: sortByPosition(data.cards)
        .filter((card) => wanted.has(card.column_id) && matchesCard(card))
        .map((card) => ({ ...card, column: names.get(card.column_id) ?? null })),
    });
  }

  let printed = false;
  for (const column of columns) {
    const cards = sortByPosition(data.cards.filter((card) => card.column_id === column.id && matchesCard(card)));
    if (cards.length === 0 && !showEmpty) continue;
    if (printed) print();
    printed = true;
    print(bold(column.name));
    if (cards.length === 0) {
      print(dim('  (empty)'));
      continue;
    }
    printTable(
      cards.map((card) => {
        const bar = resolveColor(card.color) ? paint('❚', card.color) : ' ';
        const inTitle = needle ? card.title.toLowerCase().includes(needle) : false;
        const inDesc = needle ? (card.description ?? '').toLowerCase().includes(needle) : false;
        const suffix = needle && !descOnly && !inTitle && inDesc ? dim(' (matches description)') : '';
        return ['  ' + dim(short(card.id)), `${bar} ${card.title}${suffix}`, dim(dueLabel(card))];
      }),
    );
  }
  if (!printed) print(dim('No cards.'));
}

export async function add(args: Args): Promise<void> {
  const target = resolveTarget(stringFlag(args, 'board'));
  const title = requirePositional(args, 1, 'title');
  warnExtraPositionals(args, 1);
  const store = await getStore(target.backend);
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
  warnExtraPositionals(args, 2);
  const store = await getStore(target.backend);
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
  warnExtraPositionals(args, 1);
  const store = await getStore(target.backend);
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
  warnExtraPositionals(args, 1);
  const store = await getStore(target.backend);
  const data = await store.boardRead(target.id, target.password);
  const card = resolveCard(data.cards, cardRef);
  await store.boardSaveCards(target.id, target.password, [], [card.id]);

  if (isJsonMode()) return printJson({ ok: true, id: card.id });
  print(`Deleted ${bold(card.title)}.`);
}

export async function show(args: Args): Promise<void> {
  const target = resolveTarget(stringFlag(args, 'board'));
  const cardRef = requirePositional(args, 1, 'card');
  warnExtraPositionals(args, 1);
  const store = await getStore(target.backend);
  const data = await store.boardRead(target.id, target.password);
  const card = resolveCard(data.cards, cardRef);
  const columnName = data.columns.find((column) => column.id === card.column_id)?.name ?? null;

  if (isJsonMode()) return printJson({ card: { ...card, column: columnName } });

  const bar = resolveColor(card.color) ? paint('❚', card.color) : ' ';
  print(`${bar} ${bold(card.title)}`);
  print(`  id       ${card.id}`);
  print(`  column   ${columnName ?? dim('(none)')}`);
  print(`  due      ${card.due_date ? card.due_date.slice(0, 10) : dim('(none)')}`);
  print(`  color    ${card.color ?? dim('(none)')}`);
  print(`  desc     ${card.description ?? dim('(none)')}`);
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
