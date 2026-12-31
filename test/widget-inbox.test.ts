import { describe, expect, it } from 'vitest';
import { buildRegistry } from '../src/display';
import type { Entry, Item, TypeDefinition } from '../src/marfa';
import { INBOX_LIMIT, inboxItems } from '../src/widget-inbox';

function type(id: string, extra: Partial<TypeDefinition> = {}): TypeDefinition {
  return { id, fields: {}, version: 1, ...extra };
}

function entry(
  id: string,
  typeId: string,
  properties: Record<string, unknown>,
  name: string | null = null,
): Entry {
  const item = {
    id,
    type: typeId,
    properties,
    display: { name, preview: null },
    state: 'active',
    updated_at: '2026-12-12T10:00:00.000Z',
  } as unknown as Item;
  return { item, metadata: { tags: [] } } as unknown as Entry;
}

const registry = buildRegistry([
  type('core.note', { label: 'Note', display_hints: { title_field: 'title', body_field: 'body' } }),
  type('core.bookmark', { label: 'Bookmark', display_hints: { title_field: 'title' } }),
]);

describe('the inbox widget rows', () => {
  it("carries the server's name, and Untitled where there is none", () => {
    const rows = inboxItems(
      [entry('a', 'core.note', {}, 'Groceries'), entry('x', 'user.gadget', {})],
      registry,
    );
    expect(rows.map((row) => [row.title, row.typeLabel])).toEqual([
      ['Groceries', 'Note'],
      ['Untitled', 'Gadget'],
    ]);
  });

  it('carries a bookmark link and no link for a note', () => {
    const rows = inboxItems(
      [
        entry('b', 'core.bookmark', { title: 'Docs', url: 'https://docs.marfa.so' }),
        entry('n', 'core.note', { body: 'javascript:alert(1)' }),
      ],
      registry,
    );
    expect(rows[0]?.url).toBe('https://docs.marfa.so');
    expect(rows[1]?.url).toBeUndefined();
  });

  it('refuses a link that is not http or https', () => {
    const [row] = inboxItems(
      [entry('b', 'core.bookmark', { title: 'Odd', url: 'javascript:alert(1)' })],
      registry,
    );
    expect(row?.url).toBeUndefined();
  });

  it('keeps at most the widget limit, in the order the server gave', () => {
    const entries = Array.from({ length: INBOX_LIMIT + 5 }, (_, n) =>
      entry(`id-${String(n)}`, 'core.note', { body: `Note ${String(n)}` }),
    );
    const rows = inboxItems(entries, registry);
    expect(rows).toHaveLength(12);
    expect(rows.map((row) => row.id)).toEqual(entries.slice(0, 12).map(({ item }) => item.id));
  });

  it('answers no rows for no items', () => {
    expect(inboxItems([], registry)).toEqual([]);
  });
});
