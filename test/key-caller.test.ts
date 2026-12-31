import { describe, expect, it, vi } from 'vitest';
import { WANTED_SCOPES } from '../src/auth/scopes';
import { reachOfScopes, readCaller } from '../src/key-caller';
import type { ApiKey } from '../src/marfa';

describe('what a sign-in’s scopes reach', () => {
  it('is what Marfa 0.0.190 gives a key made from the scopes the extension asks for', () => {
    expect(reachOfScopes(WANTED_SCOPES.join(' '))).toEqual({
      type_permissions: { '*': 'write', 'system.*': 'none', 'marfa.*': 'none', 'app.*': 'none' },
      metadata_permissions: { '*': 'write', types: 'read' },
      edge_permissions: { '*': 'write' },
      extension_permissions: {},
      profile_permissions: {},
      permissions: ['keys.mint', 'keys.manage', 'items.purge'],
    });
  });

  it.each([
    ['content:read', { '*': 'read', 'system.*': 'none', 'marfa.*': 'none', 'app.*': 'none' }],
    ['*:read', { '*': 'read', 'app.*': 'none' }],
    ['*:write *:read', { '*': 'write', 'app.*': 'none' }],
    [
      '*:read content:write',
      { '*': 'write', 'system.*': 'read', 'marfa.*': 'read', 'app.*': 'none' },
    ],
    ['app.acme.*:read *:write', { '*': 'write', 'app.*': 'none', 'app.acme.*': 'read' }],
    ['core.note:write core.note:read', { 'core.note': 'write' }],
    ['core.*:read', { 'core.*': 'read' }],
  ])('reads the types in %s', (scope, types) => {
    expect(reachOfScopes(scope)?.type_permissions).toEqual(types);
  });

  it('reads every other family by its name', () => {
    expect(
      reachOfScopes(
        'edge.in-thread:read extension.app.cursor:write metadata.edge_types:write profile.email:read',
      ),
    ).toEqual({
      type_permissions: {},
      metadata_permissions: { edge_types: 'write' },
      edge_permissions: { 'in-thread': 'read' },
      extension_permissions: { 'app.cursor': 'write' },
      profile_permissions: { email: 'read' },
      permissions: [],
    });
  });

  it('leaves out every scope it does not know', () => {
    const unknown =
      'connectors.host keys.everything keys.note:read space.x:read note:write content.x:write ' +
      'metadata.other:write profile.phone:read core.note:admin edge:read Core.Note:read *.*:write ' +
      'app.*.x:read content:write:x';
    expect(reachOfScopes(unknown)).toEqual(reachOfScopes('offline_access'));
    expect(reachOfScopes('offline_access')).toEqual({
      type_permissions: {},
      metadata_permissions: {},
      edge_permissions: {},
      extension_permissions: {},
      profile_permissions: {},
      permissions: [],
    });
  });

  it('is unknown when the token answer named no scope', () => {
    expect(reachOfScopes('')).toBeUndefined();
    expect(reachOfScopes('  ')).toBeUndefined();
  });
});

describe('who calls', () => {
  const apiKey = { label: 'raycast' } as ApiKey;
  const reads = () => ({
    currentKey: vi.fn(async () => apiKey),
    grantedScope: vi.fn(async () => 'keys.mint'),
  });

  it('is the pasted key, or else the sign-in, each read alone', async () => {
    const pasted = reads();
    expect(await readCaller(true, pasted)).toEqual({ kind: 'key', apiKey });
    expect(pasted.grantedScope).not.toHaveBeenCalled();
    const signedIn = reads();
    expect(await readCaller(false, signedIn)).toEqual({
      kind: 'sign-in',
      reach: reachOfScopes('keys.mint'),
    });
    expect(signedIn.currentKey).not.toHaveBeenCalled();
  });
});
