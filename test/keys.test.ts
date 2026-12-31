import { describe, expect, it } from 'vitest';
import { MarfaRequestError } from '../src/failure';
import {
  type Caller,
  canManageKeys,
  cannotManageWords,
  changedKeyFields,
  claimedSourcesInfo,
  formatMap,
  isOwnKey,
  isReservedSource,
  type KeyReach,
  keyOwnerWords,
  keyRefusal,
  keyRequest,
  keysScreen,
  mapIsEditable,
  reachFromForm,
  keySummary,
  narrowToRead,
  parseMap,
  parseSources,
  PERMISSIONS,
  hostPermissionsAreFixed,
  permissionsForEdit,
  permissionsForWrite,
  offeredPermissions,
  presetReach,
  presets,
} from '../src/keys';
import type { ApiKey } from '../src/marfa';

function key(over: Partial<ApiKey> = {}): ApiKey {
  return {
    id: 'k1',
    label: 'raycast',
    source: 'raycast',
    sources: [],
    default_tier: 'library',
    permissions: [],
    type_permissions: {},
    extension_permissions: {},
    edge_permissions: {},
    metadata_permissions: {},
    profile_permissions: {},
    created_at: '2026-09-27T10:00:00.000Z',
    expires_at: null,
    last_used_at: null,
    ...over,
  };
}

const FULL = key({
  permissions: [
    'schema.write',
    'keys.mint',
    'items.purge',
    'webhooks.manage',
    'config.manage',
    'audit.read',
    'grants.manage',
    'keys.manage',
    'connectors.manage',
    'blobs.manage',
    'instance.read',
    'instance.maintain',
    'backups.manage',
    'sign_ins.manage',
  ],
  type_permissions: { '*': 'write' },
  metadata_permissions: { '*': 'write' },
  edge_permissions: { '*': 'write' },
  extension_permissions: { '*': 'write' },
  profile_permissions: { '*': 'write' },
});

const asKey = (apiKey: ApiKey): Caller => ({ kind: 'key', apiKey });
const asSignIn = (reach?: KeyReach): Caller => ({ kind: 'sign-in', reach });

describe('who may manage keys', () => {
  it('a key holding keys.mint or keys.manage', () => {
    expect(canManageKeys(FULL)).toBe(true);
    expect(canManageKeys(key({ permissions: ['keys.manage'] }))).toBe(true);
    expect(canManageKeys(key({ permissions: ['keys.mint'] }))).toBe(true);
    expect(canManageKeys(key({ permissions: ['items.purge'] }))).toBe(false);
    expect(canManageKeys(key({ type_permissions: { '*': 'write' } }))).toBe(false);
    expect(canManageKeys(key({ permissions: undefined }))).toBe(false);
  });
});

describe('the presets', () => {
  it('everything names no map, so the new key copies its creator', () => {
    expect(presetReach('everything', asKey(FULL))).toEqual({});
  });

  it('content copies the creator’s item, tag and edge maps, with no permission and no claim', () => {
    const narrow = key({
      type_permissions: { 'core.note': 'write', 'core.task': 'read', 'app.secret': 'none' },
      metadata_permissions: { tags: 'write' },
      edge_permissions: {},
      profile_permissions: { email: 'read' },
      permissions: ['keys.mint'],
    });
    expect(presetReach('content-write', asKey(narrow))).toEqual({
      permissions: [],
      sources: [],
      type_permissions: { 'core.note': 'write', 'core.task': 'read', 'app.secret': 'none' },
      metadata_permissions: { tags: 'write' },
      edge_permissions: {},
    });
  });

  it('read only narrows every write to read and keeps a denial', () => {
    expect(presetReach('content-read', asKey(FULL))).toEqual({
      permissions: [],
      sources: [],
      type_permissions: { '*': 'read' },
      metadata_permissions: { '*': 'read' },
      edge_permissions: { '*': 'read' },
    });
    expect(narrowToRead({ a: 'write', b: 'read', c: 'none' })).toEqual({
      a: 'read',
      b: 'read',
      c: 'none',
    });
  });

  it('from a key holding no map, content reaches nothing', () => {
    expect(presetReach('content-write', asKey(key())).type_permissions).toEqual({});
    expect(presetReach('content-read', asKey(key())).edge_permissions).toEqual({});
  });
});

describe('a map as lines', () => {
  it('round-trips pattern=level lines', () => {
    const map = { '*': 'read', 'core.note': 'write' };
    expect(parseMap(formatMap(map), ['read', 'write'])).toEqual({ map });
    expect(parseMap('\n  core.note = write \n', ['read', 'write'])).toEqual({
      map: { 'core.note': 'write' },
    });
  });

  it('refuses a level the map does not take, a missing level and a repeat, by line', () => {
    expect(parseMap('tags=none', ['read', 'write'])).toEqual({
      error: 'Line 1: the level is one of read, write',
    });
    expect(parseMap('a=read\ncore.note', ['read', 'write'])).toEqual({
      error: 'Line 2: expected pattern=level',
    });
    expect(parseMap('a=read\na=write', ['read', 'write'])).toEqual({
      error: 'Line 2: a is given twice',
    });
  });

  it('reads claimed sources and refuses the server’s own prefixes', () => {
    expect(parseSources(' a, b ,a,')).toEqual({ sources: ['a', 'b'] });
    expect(parseSources('oauth:x')).toEqual({ error: 'oauth:x is reserved to the server' });
  });
});

describe('an edit', () => {
  it('sends only what changed, so a permission the editor lacks is not named again', () => {
    const next = {
      label: 'raycast',
      default_tier: 'library' as const,
      permissions: [...(FULL.permissions ?? [])].reverse(),
      sources: [],
      type_permissions: { '*': 'write' },
      metadata_permissions: { '*': 'write' },
      edge_permissions: { '*': 'read' },
      extension_permissions: { '*': 'write' },
      profile_permissions: { '*': 'write' },
    };
    expect(changedKeyFields(FULL, next)).toEqual({ edge_permissions: { '*': 'read' } });
    expect(
      changedKeyFields(FULL, { ...next, edge_permissions: { '*': 'write' }, label: 'laptop' }),
    ).toEqual({
      label: 'laptop',
    });
  });
});

describe('the permissions a key can hold', () => {
  it('are the server’s whole catalogue', () => {
    expect(PERMISSIONS.map((permission) => permission.name).sort()).toEqual([
      'audit.read',
      'backups.manage',
      'blobs.manage',
      'config.manage',
      'connectors.host',
      'connectors.manage',
      'grants.manage',
      'instance.maintain',
      'instance.read',
      'items.purge',
      'keys.manage',
      'keys.mint',
      'schema.write',
      'sign_ins.manage',
      'webhooks.manage',
    ]);
  });

  it('are all held by Everything, and a key missing one is not Everything', () => {
    expect(keySummary(FULL)).toBe('Everything');
    const without = (name: string) => ({
      ...FULL,
      permissions: FULL.permissions?.filter((held) => held !== name),
    });
    expect(keySummary(without('backups.manage'))).toBe('Content and 13 permissions');
    expect(keySummary(without('sign_ins.manage'))).toBe('Content and 13 permissions');
    expect(
      keySummary({
        ...FULL,
        permissions: [...(FULL.permissions ?? []), 'connectors.host'],
      }),
    ).toBe('Content and 15 permissions');
  });

  it('never grants connectors.host, and a host key’s edit sends no permissions', () => {
    expect(permissionsForWrite(['items.purge', 'connectors.host'])).toEqual(['items.purge']);
    expect(hostPermissionsAreFixed(['connectors.host'])).toBe(true);
    expect(hostPermissionsAreFixed(['items.purge'])).toBe(false);
    expect(permissionsForEdit(['items.purge'], ['connectors.host'])).toBeUndefined();
    expect(permissionsForEdit(['items.purge'], ['audit.read'])).toEqual(['items.purge']);

    const host = key({ permissions: ['connectors.host'], label: 'host' });
    const submitted = permissionsForEdit(['items.purge', 'connectors.host'], host.permissions);
    const next = {
      label: 'renamed',
      default_tier: 'library' as const,
      sources: host.sources,
      ...(submitted === undefined ? {} : { permissions: submitted }),
    };
    expect(changedKeyFields(host, next)).toEqual({ label: 'renamed' });
    expect(changedKeyFields(host, next)).not.toHaveProperty('permissions');
  });
});

describe('a key in a row', () => {
  it('is summed up by what it reaches', () => {
    expect(keySummary(FULL)).toBe('Everything');
    expect(
      keySummary(
        key({
          type_permissions: { '*': 'read' },
          metadata_permissions: { '*': 'read' },
          edge_permissions: { '*': 'read' },
        }),
      ),
    ).toBe('Read only');
    expect(
      keySummary(key({ type_permissions: { '*': 'write' }, permissions: ['items.purge'] })),
    ).toBe('Content and items.purge');
    expect(keySummary(key({ type_permissions: { '*': 'write' } }))).toBe('Content');
    expect(keySummary(key())).toBe('Nothing');
    expect(keySummary(key({ type_permissions: { 'core.note': 'read' } }))).toBe('Read only');
    expect(keySummary(key({ type_permissions: { '*': 'read', 'app.x': 'none' } }))).toBe(
      'Read only',
    );
    expect(keySummary(key({ permissions: ['audit.read'] }))).toBe('audit.read');
  });
});

describe('a refused key write', () => {
  const pasted = asKey(key());

  const refusal = (status: number, message: string, details: object) =>
    new MarfaRequestError(status, {
      error: { code: status === 409 ? 'conflict' : 'forbidden', message, details },
    });

  it('names a taken source on the source field', () => {
    expect(
      keyRefusal(
        pasted,
        refusal(409, 'Source "raycast" is already another key\'s own', { source: 'raycast' }),
      ),
    ).toEqual({
      field: 'source',
      message: 'raycast is already another key’s source; choose another',
    });
  });

  it('names a permission the minting key lacks on the permissions field', () => {
    const purge = refusal(
      403,
      'This credential does not hold items.purge, so it cannot give a key a permission it does not hold itself.',
      { required_scope: 'items.purge' },
    );
    expect(keyRefusal(pasted, purge)).toEqual({ field: 'permissions', message: purge.message });
    expect(keyRefusal(pasted, refusal(403, 'x', { required_scope: 'keys.mint' }))).toEqual({
      message: 'The API Key does not hold keys.mint, so it cannot manage keys',
    });
  });

  it('names a source it cannot grant, or one another key claims, on the field that holds it', () => {
    const claimed = refusal(403, 'Source "shared" is claimed by another key', { source: 'shared' });
    expect(keyRefusal(pasted, claimed, 'shared')).toEqual({
      field: 'source',
      message: claimed.message,
    });
    expect(keyRefusal(pasted, claimed, 'mine')).toEqual({
      field: 'sources',
      message: claimed.message,
    });
  });

  it('leaves a reach the server explains in its own words', () => {
    const reach = refusal(
      403,
      'This credential does not hold *:write, so it cannot give a key reach it does not hold itself.',
      { required_scope: '*:write' },
    );
    expect(keyRefusal(pasted, reach)).toEqual({
      field: 'type_permissions',
      message: reach.message,
    });
    const edge = refusal(403, 'no edges', { required_scope: 'edge.references:write' });
    expect(keyRefusal(pasted, edge)?.field).toBe('edge_permissions');
    expect(keyRefusal(pasted, refusal(403, 'no namespace', {}))).toEqual({
      message: 'no namespace',
    });
    expect(keyRefusal(pasted, new Error('x'))).toBeUndefined();
  });
});

describe('what the form reads', () => {
  it('leaves out a map whose text is as the form started it', () => {
    const started = { type_permissions: 'core.note=write', edge_permissions: '' };
    const read = reachFromForm(
      {
        type_permissions: 'core.note=write',
        edge_permissions: 'references=write',
        sources: '',
        permissions: [],
      },
      started,
    );
    expect(read).toEqual({
      reach: { edge_permissions: { references: 'write' }, sources: [], permissions: [] },
    });
  });

  it('sends a map it could not show, never', () => {
    // A pattern with a trailing space is trimmed by the lines, so a label-only edit would narrow or widen it.
    expect(mapIsEditable({ 'core.note ': 'read', '*': 'none' }, ['read', 'write', 'none'])).toBe(
      false,
    );
    expect(mapIsEditable({ 'core.note': 'read' }, ['read', 'write', 'none'])).toBe(true);
    expect(mapIsEditable(undefined, ['read', 'write'])).toBe(true);
  });

  it('reads lines split either way, trimmed, with the level after the last =', () => {
    expect(parseMap('a=read\r\n  b = write  ', ['read', 'write'])).toEqual({
      map: { a: 'read', b: 'write' },
    });
    expect(parseMap('a=b=write', ['read', 'write'])).toEqual({ map: { 'a=b': 'write' } });
    expect(parseMap('=write', ['read', 'write'])).toEqual({
      error: 'Line 1: expected pattern=level',
    });
  });

  it('refuses the server’s prefixes in any case, and an overlong source', () => {
    for (const source of ['OAuth:x', 'RESTORED:device', 'connector-host:x', 'import:core.note/a']) {
      expect(isReservedSource(source)).toBe(true);
    }
    expect(parseSources('restored:x')).toEqual({ error: 'restored:x is reserved to the server' });
    for (const source of ['connector:x', 'oauthish:mine', 'imports:notes']) {
      expect(isReservedSource(source)).toBe(false);
    }
    expect(parseSources('x'.repeat(201))).toEqual({ error: 'A source is at most 200 characters' });
  });
});

describe('an edit’s changes', () => {
  const base = {
    label: 'raycast',
    default_tier: 'library' as const,
  };

  it('sends a tier, a claimed source or a permission changed, and one added on the end', () => {
    expect(changedKeyFields(FULL, { ...base, default_tier: 'feed' })).toEqual({
      default_tier: 'feed',
    });
    expect(changedKeyFields(FULL, { ...base, sources: ['other'] })).toEqual({ sources: ['other'] });
    expect(
      changedKeyFields(key({ permissions: ['audit.read'] }), {
        ...base,
        permissions: ['audit.read', 'items.purge'],
      }),
    ).toEqual({
      permissions: ['audit.read', 'items.purge'],
    });
    expect(
      changedKeyFields(key({ type_permissions: { a: 'read' } }), {
        ...base,
        type_permissions: { a: 'read', b: 'read' },
      }),
    ).toEqual({
      type_permissions: { a: 'read', b: 'read' },
    });
    expect(
      changedKeyFields(key({ type_permissions: { a: 'read', b: 'read' } }), {
        ...base,
        type_permissions: { a: 'read' },
      }),
    ).toEqual({
      type_permissions: { a: 'read' },
    });
  });
});

describe('a key in a row, at the edges', () => {
  it('is Everything only with every permission, every content map at *=write and no denial', () => {
    expect(keySummary({ ...FULL, permissions: FULL.permissions?.slice(1) })).toBe(
      'Content and 13 permissions',
    );
    expect(
      keySummary({ ...FULL, type_permissions: { '*': 'write', 'core.secret': 'none' } }),
    ).not.toBe('Everything');
    expect(keySummary({ ...FULL, metadata_permissions: { tags: 'write' } })).not.toBe('Everything');
  });

  it('reads a denial as nothing granted, and only the content maps for its reach', () => {
    expect(keySummary(key({ type_permissions: { '*': 'none' } }))).toBe('Nothing');
    expect(keySummary(key({ profile_permissions: { '*': 'write' } }))).toBe('Nothing');
  });
});

describe('a refused key write, at the edges', () => {
  const body = (status: number, details: object) =>
    new MarfaRequestError(status, { error: { code: 'x', message: 'refused', details } });

  it('reads the field a validation refusal names by its path', () => {
    expect(
      keyRefusal(
        asKey(key()),
        body(400, { errors: [{ path: '/sources/0', message: 'Too long' }] }),
      ),
    ).toEqual({
      field: 'sources',
      message: 'Too long',
    });
    expect(
      keyRefusal(asKey(key()), body(400, { errors: [{ path: '/source', message: 'Too long' }] }))
        ?.field,
    ).toBe('source');
  });

  it('answers nothing for what it does not know, and reads a scope only on a 403', () => {
    expect(keyRefusal(asKey(key()), body(409, {}))).toBeUndefined();
    expect(keyRefusal(asKey(key()), body(400, { required_scope: 'items.purge' }))).toBeUndefined();
    expect(
      keyRefusal(asKey(key()), body(403, { required_scope: 'items.purge', source: 'x' }))?.field,
    ).toBe('permissions');
  });
});

describe('a sign-in in place of a key', () => {
  const HELD: KeyReach = {
    type_permissions: { '*': 'write', 'system.*': 'none', 'app.*': 'none' },
    metadata_permissions: { '*': 'write', types: 'read' },
    edge_permissions: { '*': 'write' },
    extension_permissions: {},
    profile_permissions: { email: 'read' },
    permissions: ['items.purge', 'keys.mint', 'keys.manage'],
  };
  const holding = (...permissions: NonNullable<KeyReach['permissions']>) =>
    asSignIn({ ...HELD, permissions });
  const form = { label: 'n8n', source: 'n8n', default_tier: 'library' as const };
  const refused = (scope: string) =>
    new MarfaRequestError(403, {
      error: { code: 'forbidden', message: 'refused', details: { required_scope: scope } },
    });

  it('lists keys with either permission, and asks the server when the grant is unknown', () => {
    expect(keysScreen(holding('keys.mint'))).toBe('list');
    expect(keysScreen(holding('keys.manage'))).toBe('list');
    expect(keysScreen(holding('items.purge'))).toBe('cannot-manage');
    expect(keysScreen(asSignIn())).toBe('list');
    expect(keysScreen(asSignIn(), refused('keys.mint'))).toBe('cannot-manage');
    expect(keysScreen(holding('keys.mint'), refused('keys.mint'))).toBe('cannot-manage');
    expect(keysScreen(asSignIn(), new MarfaRequestError(401, {}))).toBe('list');
  });

  it('leaves a pasted key’s screens as they are', () => {
    expect(keysScreen(asKey(FULL))).toBe('list');
    expect(keysScreen(asKey(key()))).toBe('cannot-manage');
    expect(keysScreen(asKey(FULL), refused('keys.mint'))).toBe('list');
  });

  it('is no key in the list', () => {
    expect(isOwnKey(holding('keys.manage'), key())).toBe(false);
    expect(isOwnKey(asKey(key()), key())).toBe(true);
    expect(isOwnKey(asKey(key()), key({ id: 'k2' }))).toBe(false);
  });

  it('starts a new key from what it holds, naming every family', () => {
    expect(presetReach('everything', asSignIn(HELD))).toEqual({ ...HELD, sources: [] });
    expect(presetReach('content-read', asSignIn(HELD))).toEqual({
      type_permissions: { '*': 'read', 'system.*': 'none', 'app.*': 'none' },
      metadata_permissions: { '*': 'read', types: 'read' },
      edge_permissions: { '*': 'read' },
      permissions: [],
      sources: [],
    });
  });

  it('offers only the permissions it holds, and a pasted key all of them', () => {
    const names = (caller: Caller) => offeredPermissions(caller).map(({ name }) => name);
    expect(names(holding('keys.mint', 'items.purge')).sort()).toEqual(['items.purge', 'keys.mint']);
    expect(names(asSignIn())).toEqual([]);
    expect(names(asKey(key()))).toHaveLength(14);
  });

  it('offers no preset when what it holds is unknown', () => {
    expect(presets(asSignIn())).toEqual([]);
    expect(presets(asSignIn(HELD)).map(({ id }) => id)).toEqual(
      presets(asKey(FULL)).map(({ id }) => id),
    );
  });

  it('never calls itself a key', () => {
    for (const { title, says } of presets(asSignIn(HELD))) {
      expect(`${title} ${says}`).not.toMatch(/this key/i);
    }
    expect(keyRefusal(holding('keys.manage'), refused('keys.mint'))?.message).not.toMatch(
      /API key/i,
    );
  });

  it('makes a key that outlasts it only when it holds keys.manage', () => {
    const reach = { permissions: [] };
    expect(keyRequest(holding('keys.mint', 'keys.manage'), form, reach)).toEqual({
      ...form,
      ...reach,
      owner_key: true,
    });
    for (const caller of [holding('keys.mint'), asSignIn()]) {
      expect(keyRequest(caller, form, reach)).toEqual({ ...form, ...reach });
    }
  });

  it('sends for a pasted key only what the form holds', () => {
    expect(keyRequest(asKey(FULL), form, {})).toEqual(form);
  });

  it('says whose key it will be, by the same fact that sends owner_key', () => {
    const owners = /^You, not your Raycast sign-in\. The key keeps working after you disconnect/;
    const signIns = /^Your Raycast sign-in\./;
    for (const caller of [holding('keys.manage'), holding('keys.mint', 'keys.manage')]) {
      expect(keyRequest(caller, form, {})).toHaveProperty('owner_key', true);
      expect(keyOwnerWords(caller)).toMatch(owners);
    }
    for (const caller of [holding('keys.mint'), asSignIn()]) {
      expect(keyRequest(caller, form, {})).not.toHaveProperty('owner_key');
      expect(keyOwnerWords(caller)).toMatch(signIns);
    }
    expect(keyOwnerWords(asKey(FULL))).toBeUndefined();
  });

  it('says a permission is needed only of a caller not known to hold it', () => {
    const narrowOnly = new MarfaRequestError(403, {
      error: {
        code: 'forbidden',
        message: 'This key can only be narrowed',
        details: { required_scope: 'keys.mint' },
      },
    });
    const shown = { field: 'permissions', message: narrowOnly.message };
    expect(keyRefusal(holding('keys.mint'), narrowOnly)).toEqual(shown);
    expect(keyRefusal(asKey(FULL), narrowOnly)).toEqual(shown);
    for (const caller of [holding('keys.manage'), asSignIn()]) {
      expect(keyRefusal(caller, narrowOnly)?.message).toMatch(/^Your sign-in needs/);
    }
    expect(keyRefusal(asKey(key()), narrowOnly)?.message).toMatch(/^The API Key does not hold/);
  });
});

describe('what a caller is told', () => {
  const signedIn = (...permissions: NonNullable<KeyReach['permissions']>) =>
    asSignIn({ permissions });

  it('names the key where one is pasted, and the sign-in where none is', () => {
    expect(cannotManageWords(asKey(key())).title).toBe('This key cannot manage keys');
    const { title, description } = cannotManageWords(signedIn());
    expect(title).toBe('Your sign-in can’t manage keys');
    expect(description).not.toContain('this key');
  });

  it('says what a claimed source needs unless the sign-in has both permissions', () => {
    const needs = 'your sign-in needs both';
    expect(claimedSourcesInfo(signedIn('keys.mint', 'keys.manage'))).not.toContain(needs);
    expect(claimedSourcesInfo(signedIn('keys.mint'))).toContain(needs);
    expect(claimedSourcesInfo(asSignIn())).toContain(needs);
    expect(claimedSourcesInfo(asKey(key()))).toContain('those it claims');
  });
});
