import { describe, expect, it } from 'vitest';
import { buildRegistry, changedProperties, parseTags } from '../src/display';
import type { Item, NamedItem, TypeDefinition } from '../src/marfa';

function type(id: string, extra: Partial<TypeDefinition> = {}): TypeDefinition {
  return { id, fields: {}, version: 1, ...extra };
}

function item(typeId: string, properties: Record<string, unknown>): Item {
  return {
    id: 'i1',
    type: typeId,
    properties,
    state: 'active',
    version: 1,
    schema_version: 1,
    source: 'raycast',
    read_only: false,
    read_only_reason: null,
    fingerprint: null,
    restored_at: null,
    web_url: 'https://marfa.example/i/i1',
    app_url: 'marfa://instance/i1',
    last_activity_at: '2026-09-27T10:00:00.000Z',
    trashed_at: null,
    occurred_at: '2026-09-27T10:00:00.000Z',
    created_at: '2026-09-27T10:00:00.000Z',
    updated_at: '2026-09-27T10:00:00.000Z',
  };
}

const registry = buildRegistry([
  type('core.note', { label: 'Note', display_hints: { title_field: 'title', body_field: 'body' } }),
  type('app.journal', { label: 'Journal', parent: 'core.note' }),
  type('core.bookmark', { label: 'Bookmark', display_hints: { title_field: 'title' } }),
  type('core.email', {
    label: 'Email',
    display_hints: { title_field: 'subject', body_field: 'text' },
  }),
  type('system.key', { label: 'Key' }),
]);

function named(
  typeId: string,
  properties: Record<string, unknown>,
  name: string | null,
  preview: string | null,
): NamedItem {
  return { ...item(typeId, properties), display: { name, preview } };
}

describe('the registry names a row', () => {
  it('shows the name and the preview the server answers', () => {
    const note = named('core.note', { body: '## Groceries\neggs' }, 'Groceries', 'eggs');
    expect(registry.titleOf(note)).toBe('Groceries');
    expect(registry.subtitleOf(note)).toBe('eggs');
  });

  it('calls an item nothing names Untitled, whatever its type', () => {
    for (const typeId of ['core.note', 'core.bookmark', 'vendor.thing']) {
      expect(registry.titleOf(named(typeId, {}, null, null))).toBe('Untitled');
    }
  });

  it('shows no subtitle where there is no preview, or it is the name', () => {
    expect(registry.subtitleOf(named('core.note', {}, 'Plan', null))).toBeUndefined();
    expect(registry.subtitleOf(named('core.bookmark', {}, 'Plan', 'Plan'))).toBeUndefined();
  });

  it('leaves a first line that repeats a title out of the subtitle', () => {
    const titled = { title: 'Groceries', body: 'Groceries\neggs' };
    expect(registry.subtitleOf(named('core.note', titled, 'Groceries', 'Groceries eggs'))).toBe(
      'eggs',
    );
    // Named by its first line, which the server left out: the second is the text's own.
    const untitled = { body: 'Yes\nYes we can' };
    expect(registry.subtitleOf(named('core.note', untitled, 'Yes', 'Yes we can'))).toBe(
      'Yes we can',
    );
  });

  it('treats a type declared beneath the note as a note', () => {
    expect(registry.isNote('app.journal')).toBe(true);
    expect(registry.isNote('core.bookmark')).toBe(false);
  });

  it("reads the body by the type's hint, and labels a type the registry does not hold", () => {
    expect(registry.bodyOf(item('core.email', { subject: 'Invoice', text: 'Attached' }))).toBe(
      'Attached',
    );
    expect(registry.label('vendor.thing')).toBe('Thing');
  });

  it('survives a parent chain that loops', () => {
    const looped = buildRegistry([type('a.x', { parent: 'a.y' }), type('a.y', { parent: 'a.x' })]);
    expect(looped.isNote('a.x')).toBe(false);
  });

  it('offers every type but the system ones as a filter, by label', () => {
    expect(registry.filterable().map((t) => t.id)).toEqual([
      'core.bookmark',
      'core.email',
      'app.journal',
      'core.note',
    ]);
  });
});

describe('an edit sends only what changed', () => {
  it('drops unchanged properties', () => {
    expect(changedProperties({ body: 'a', title: 't' }, { body: 'a' })).toEqual({});
    expect(changedProperties({ body: 'a', title: 't' }, { body: 'b' })).toEqual({ body: 'b' });
    expect(changedProperties({}, { body: '' })).toEqual({ body: '' });
  });
});

describe('tags as typed', () => {
  it('are trimmed, deduplicated and kept in order', () => {
    expect(parseTags(' reading, later ,reading,, ')).toEqual(['reading', 'later']);
    expect(parseTags(undefined)).toEqual([]);
  });
});
