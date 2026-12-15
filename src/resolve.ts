import type { Card, Column } from './store/types.js';
import { CliError, EXIT } from './output.js';

/** Finds a card by full uuid, uuid prefix (4+ chars) or exact case-insensitive title. */
export function resolveCard(cards: Card[], query: string): Card {
  const exact = cards.find((card) => card.id === query);
  if (exact) return exact;

  if (query.length >= 4) {
    const byPrefix = cards.filter((card) => card.id.startsWith(query.toLowerCase()));
    if (byPrefix.length === 1) return byPrefix[0]!;
    if (byPrefix.length > 1) throw ambiguous('card', query, byPrefix.map((card) => `${short(card.id)} ${card.title}`));
  }

  const needle = query.toLowerCase();
  const byTitle = cards.filter((card) => card.title.toLowerCase() === needle);
  if (byTitle.length === 1) return byTitle[0]!;
  if (byTitle.length > 1) throw ambiguous('card', query, byTitle.map((card) => `${short(card.id)} ${card.title}`));

  throw new CliError('card_not_found', `No card matching '${query}'.`, EXIT.notFound);
}

/** Finds a column by exact case-insensitive name, else by unique case-insensitive prefix. */
export function resolveColumn(columns: Column[], query: string): Column {
  const needle = query.toLowerCase();
  const exact = columns.filter((column) => column.name.toLowerCase() === needle);
  if (exact.length === 1) return exact[0]!;
  if (exact.length > 1) throw ambiguous('column', query, exact.map((column) => column.name));

  const byPrefix = columns.filter((column) => column.name.toLowerCase().startsWith(needle));
  if (byPrefix.length === 1) return byPrefix[0]!;
  if (byPrefix.length > 1) throw ambiguous('column', query, byPrefix.map((column) => column.name));

  throw new CliError('column_not_found', `No column matching '${query}'.`, EXIT.notFound);
}

/** Parses `2026-08-14`, `today`, `tomorrow`, `+3d`, `+2w` or a full ISO timestamp into an ISO string. */
export function parseDue(input: string, now = new Date()): string {
  const value = input.trim().toLowerCase();

  if (value === 'today') return addDays(now, 0);
  if (value === 'tomorrow') return addDays(now, 1);

  const relative = /^\+(\d+)([dw])$/.exec(value);
  if (relative) return addDays(now, Number(relative[1]) * (relative[2] === 'w' ? 7 : 1));

  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const date = new Date(`${value}T00:00:00.000Z`);
    if (Number.isNaN(date.getTime())) throw badDate(input);
    return date.toISOString();
  }

  const parsed = new Date(input);
  if (Number.isNaN(parsed.getTime())) throw badDate(input);
  return parsed.toISOString();
}

function addDays(from: Date, days: number): string {
  const date = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate() + days));
  return date.toISOString();
}

function badDate(input: string): CliError {
  return new CliError('bad_date', `Could not read '${input}' as a date. Try 2026-08-14, today, tomorrow, +3d, +2w.`, EXIT.usage);
}

function ambiguous(kind: string, query: string, matches: string[]): CliError {
  return new CliError('ambiguous', `'${query}' matches ${matches.length} ${kind}s: ${matches.join(', ')}`, EXIT.usage);
}

export function short(id: string): string {
  return id.slice(0, 8);
}
