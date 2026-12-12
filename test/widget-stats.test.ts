import { describe, expect, it } from 'vitest';
import type { Overview } from '../src/marfa';
import { statRows } from '../src/widget-stats';

function overview(extra: Partial<Overview> = {}): Overview {
  return {
    instance: { name: 'Marfa', version: '1' },
    credential: { kind: 'key' },
    ...extra,
  };
}

describe('the instance stats widget rows', () => {
  it('counts active, archived and trashed items, and the types in use', () => {
    const rows = statRows(
      { active: 1280, archived: 3, trashed: 1 },
      overview({
        types: [
          { id: 'core.note', count: 900 },
          { id: 'core.bookmark', count: 380 },
          { id: 'core.task', count: 0 },
        ],
      }),
    );
    expect(rows.map(({ id, value }) => [id, value])).toEqual([
      ['active', '1,280'],
      ['archived', '3'],
      ['trashed', '1'],
      ['types', '2'],
    ]);
  });

  it('reads a state the server left out as none', () => {
    const rows = statRows({ active: 4 }, overview());
    expect(rows.map(({ id, value }) => [id, value])).toEqual([
      ['active', '4'],
      ['archived', '0'],
      ['trashed', '0'],
      ['types', '0'],
    ]);
  });

  it('adds the most used tag with its count', () => {
    const rows = statRows(
      { active: 5 },
      overview({
        tags: [
          { tag: 'work', count: 40 },
          { tag: 'read', count: 7 },
        ],
      }),
    );
    expect(rows.at(-1)).toMatchObject({ id: 'top-tag', title: 'Top tag: work', value: '40' });
  });

  it('adds no tag row when no tag is used', () => {
    expect(statRows({ active: 5 }, overview({ tags: [] })).map((row) => row.id)).not.toContain(
      'top-tag',
    );
  });

  it('marks the types count as a floor when the server cut the list', () => {
    const types = Array.from({ length: 50 }, (_, n) => ({ id: `app.t${String(n)}`, count: 1 }));
    const rows = statRows({ active: 50 }, overview({ types, truncated: { types: 63 } }));
    expect(rows.find((row) => row.id === 'types')?.value).toBe('50+');
  });

  it('keeps the exact count when the cut list ends in unused types', () => {
    const types = [
      { id: 'core.note', count: 2 },
      { id: 'core.task', count: 0 },
    ];
    const rows = statRows({ active: 2 }, overview({ types, truncated: { types: 80 } }));
    expect(rows.find((row) => row.id === 'types')?.value).toBe('1');
  });

  it('names every row so each can carry an action', () => {
    const rows = statRows({}, overview({ tags: [{ tag: 'a', count: 1 }] }));
    expect(new Set(rows.map((row) => row.id)).size).toBe(rows.length);
  });
});
