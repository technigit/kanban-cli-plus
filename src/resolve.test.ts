import { describe, expect, it } from 'vitest';
import type { Card, Column } from './store/types.js';
import { parseDue, resolveCard, resolveColumn } from './resolve.js';

function caught(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  throw new Error('expected a throw');
}

function card(id: string, title: string): Card {
  return { id, column_id: 'c1', title, description: null, color: null, due_date: null, position: 0 };
}

const cards = [
  card('aaaa1111-0000-0000-0000-000000000001', 'Write docs'),
  card('aaaa2222-0000-0000-0000-000000000002', 'Write docs'),
  card('bbbb3333-0000-0000-0000-000000000003', 'Ship it'),
];

const columns: Column[] = [
  { id: 'k1', board_id: 'b', name: 'Backlog', position: -1 },
  { id: 'k2', board_id: 'b', name: 'To Do', position: 0 },
  { id: 'k3', board_id: 'b', name: 'Doing', position: 1 },
  { id: 'k4', board_id: 'b', name: 'Done', position: 2 },
];

describe('resolveCard', () => {
  it('matches a full uuid', () => {
    expect(resolveCard(cards, cards[2]!.id).title).toBe('Ship it');
  });

  it('matches a uuid prefix', () => {
    expect(resolveCard(cards, 'bbbb').title).toBe('Ship it');
  });

  it('matches an exact title case-insensitively', () => {
    expect(resolveCard(cards, 'ship IT').id).toBe(cards[2]!.id);
  });

  it('rejects an ambiguous prefix', () => {
    expect(caught(() => resolveCard(cards, 'aaaa'))).toMatchObject({ code: 'ambiguous', exitCode: 2 });
  });

  it('rejects an ambiguous title', () => {
    expect(caught(() => resolveCard(cards, 'Write docs'))).toMatchObject({ code: 'ambiguous', exitCode: 2 });
  });

  it('ignores prefixes shorter than 4 characters', () => {
    expect(caught(() => resolveCard(cards, 'bbb'))).toMatchObject({ code: 'card_not_found', exitCode: 4 });
  });
});

describe('resolveColumn', () => {
  it('prefers an exact name over a prefix', () => {
    expect(resolveColumn(columns, 'doi').name).toBe('Doing');
    expect(resolveColumn(columns, 'DONE').name).toBe('Done');
  });

  it('rejects an ambiguous prefix', () => {
    expect(caught(() => resolveColumn(columns, 'd'))).toMatchObject({ code: 'ambiguous', exitCode: 2 });
  });

  it('reports an unknown column as not found', () => {
    expect(caught(() => resolveColumn(columns, 'nope'))).toMatchObject({ code: 'column_not_found', exitCode: 4 });
  });
});

describe('parseDue', () => {
  const now = new Date('2026-08-02T15:30:00.000Z');

  it('handles relative forms', () => {
    expect(parseDue('today', now)).toBe('2026-08-02T00:00:00.000Z');
    expect(parseDue('tomorrow', now)).toBe('2026-08-03T00:00:00.000Z');
    expect(parseDue('+3d', now)).toBe('2026-08-05T00:00:00.000Z');
    expect(parseDue('+2w', now)).toBe('2026-08-16T00:00:00.000Z');
  });

  it('handles ISO dates and timestamps', () => {
    expect(parseDue('2026-08-14', now)).toBe('2026-08-14T00:00:00.000Z');
    expect(parseDue('2026-08-14T09:00:00.000Z', now)).toBe('2026-08-14T09:00:00.000Z');
  });

  it('rejects nonsense', () => {
    expect(caught(() => parseDue('next tuesday', now))).toMatchObject({ code: 'bad_date', exitCode: 2 });
  });
});
