import { describe, expect, it } from 'vitest';
import {
  isValidTimeZone,
  namespaceLabel,
  namespaceOf,
  requiredFieldNames,
  resolveSchemaFields,
  toTitleCase,
} from '../src/schema-fields';
import { schema } from './fixtures';

const field = (over: Record<string, unknown> = {}) => ({ type: 'string', ...over }) as never;

describe('requiredFieldNames', () => {
  it('reads the per-field flag, which is what a current server sends', () => {
    const registry = [
      schema('core.event', {
        fields: { title: field({ required: true }), description: field() },
      }),
    ];
    expect([...requiredFieldNames(registry, 'core.event')]).toEqual(['title']);
  });

  it('inherits a required field from a parent', () => {
    // A subtype with new fields is the ordinary case; its own declaration alone would miss what it inherits.
    const registry = [
      schema('acme.deal', { fields: { deal_name: field({ required: true }) } }),
      schema('acme.deal.enterprise', {
        parent: 'acme.deal',
        fields: { seats: field({ type: 'number', required: true }) },
      }),
    ];
    expect([...requiredFieldNames(registry, 'acme.deal.enterprise')].sort()).toEqual([
      'deal_name',
      'seats',
    ]);
  });

  it('says nothing about a type it has never heard of', () => {
    expect([...requiredFieldNames([], 'acme.unknown')]).toEqual([]);
    expect([...requiredFieldNames(undefined, 'acme.unknown')]).toEqual([]);
  });
});

describe('resolveSchemaFields', () => {
  it('merges a parent chain, nearest declaration winning', () => {
    const registry = [
      schema('a.parent', {
        fields: { shared: field({ description: 'from parent' }), only_parent: field() },
      }),
      schema('a.child', {
        parent: 'a.parent',
        fields: { shared: field({ description: 'from child' }), only_child: field() },
      }),
    ];
    const fields = resolveSchemaFields(registry, 'a.child');
    expect(Object.keys(fields).sort()).toEqual(['only_child', 'only_parent', 'shared']);
    expect(fields.shared.description).toBe('from child');
  });

  it('resolves what exists when an ancestor is absent from the registry', () => {
    // A subtype whose parent is filtered out of the list still gets the fields it knows.
    const registry = [schema('a.child', { parent: 'a.missing', fields: { own: field() } })];
    expect(Object.keys(resolveSchemaFields(registry, 'a.child'))).toEqual(['own']);
  });

  it('terminates on a parent chain that loops', () => {
    // Asserts the resolved keys, not the absence of a throw: without the depth guard the walk loops
    // forever, and a synchronous loop is not something a test timeout can interrupt.
    const registry = [
      schema('a.one', { parent: 'a.two', fields: { one: field() } }),
      schema('a.two', { parent: 'a.one', fields: { two: field() } }),
    ];
    expect(Object.keys(resolveSchemaFields(registry, 'a.one')).sort()).toEqual(['one', 'two']);
  });
});

describe('toTitleCase', () => {
  it('splits on underscores and capitalizes only the first word', () => {
    expect(toTitleCase('published_at')).toBe('Published at');
    expect(toTitleCase('title')).toBe('Title');
  });

  it('shouts an initialism rather than lowercasing it', () => {
    expect(toTitleCase('source_id')).toBe('Source ID');
    expect(toTitleCase('playlist_id')).toBe('Playlist ID');
    expect(toTitleCase('html_link')).toBe('HTML link');
    expect(toTitleCase('url')).toBe('URL');
    expect(toTitleCase('mime_type')).toBe('MIME type');
    expect(toTitleCase('sha256')).toBe('SHA256');
  });

  it('leaves a word it does not know exactly as it was', () => {
    expect(toTitleCase('etag')).toBe('Etag');
    expect(toTitleCase('privacy_status')).toBe('Privacy status');
  });

  it('returns a key it cannot split rather than an empty string', () => {
    expect(toTitleCase('')).toBe('');
    expect(toTitleCase('___')).toBe('___');
  });
});

describe('namespaceOf', () => {
  it('reads the namespace from the first segment, and anything else as a publisher', () => {
    expect(namespaceOf('core.note')).toBe('core');
    expect(namespaceOf('system.device')).toBe('system');
    expect(namespaceOf('user.recipe')).toBe('user');
    expect(namespaceOf('app.cursor.session')).toBe('app');
    expect(namespaceOf('marfa.internal')).toBe('marfa');
    expect(namespaceOf('readwise.highlight')).toBe('publisher');
  });

  it('reads common as the shared types root, never as a publisher', () => {
    expect(namespaceOf('common.address')).toBe('common');
    expect(namespaceOf('common')).toBe('common');
    expect(namespaceOf('commonplace.book')).toBe('publisher');
  });

  it('labels common as shared and every other namespace by its own name', () => {
    expect(namespaceLabel('common')).toBe('shared');
    expect(namespaceLabel('publisher')).toBe('publisher');
    expect(namespaceLabel('core')).toBe('core');
  });
});

describe('isValidTimeZone', () => {
  it('takes the fixed-offset zones the server takes', () => {
    for (const zone of ['Etc/GMT+5', 'Etc/GMT-14', 'Etc/GMT', 'Etc/GMT0', 'Etc/UTC']) {
      expect(isValidTimeZone(zone), zone).toBe(true);
    }
  });

  it('takes the older names the server takes, which have no region', () => {
    for (const zone of ['UTC', 'GMT', 'CET', 'EST5EDT', 'Japan', 'Zulu']) {
      expect(isValidTimeZone(zone), zone).toBe(true);
    }
  });

  it('refuses what is not a zone', () => {
    for (const zone of [
      'Mars/Base',
      'Etc/Unknown',
      'Etc/GMT+15',
      'Etc/GMT+05',
      'Factory',
      'utc',
      '',
    ]) {
      expect(isValidTimeZone(zone), zone).toBe(false);
    }
  });
});
