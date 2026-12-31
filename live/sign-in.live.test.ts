import { createClient } from '@withmarfa/client';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { askForConsentNextTime } from '../src/auth/sign-in';
import { rememberSignedIn } from '../src/auth/session-credential';
import { describeFailure } from '../src/failure';
import { readCaller } from '../src/key-caller';
import {
  type Caller,
  heldReach,
  keyRefusal,
  keyRequest,
  keysScreen,
  presetReach,
  type PresetId,
} from '../src/keys';
import { newSignIn, ownerSession } from './approve';

const url = process.env.MARFA_LIVE_URL ?? '';
const prefs = { apiUrl: url, apiKey: '', defaultTier: 'library' };
vi.mock('@raycast/api', () => ({ getPreferenceValues: () => prefs }));

const marfa = await import('../src/marfa');
const admin = createClient({
  baseUrl: url,
  credential: process.env.MARFA_LIVE_ADMIN_KEY ?? '',
});

let count = 0;
const stamp = Date.now().toString(36);
const named = (label: string) => ({ label, source: `live-${stamp}-${String(++count)}` });

let cookie: string;
beforeAll(async () => {
  cookie = await ownerSession(
    url,
    process.env.MARFA_LIVE_USERNAME ?? '',
    process.env.MARFA_LIVE_PASSWORD ?? '',
  );
});

async function signIn(without: readonly string[] = []) {
  const app = newSignIn(url, cookie);
  const caller = async () => {
    rememberSignedIn(await app.signIn(without));
    return readCaller(false, { currentKey: marfa.currentKey, grantedScope: app.scope });
  };
  return { ...app, caller, held: await caller() };
}

const make = (caller: Caller, preset: PresetId = 'content-write') =>
  marfa.createKey(
    keyRequest(caller, named(preset), presetReach(preset, caller)) as Parameters<
      typeof marfa.createKey
    >[0],
  );

async function refusal(call: Promise<unknown>): Promise<unknown> {
  return call.then(
    () => {
      throw new Error('the call was not refused');
    },
    (error: unknown) => error,
  );
}

const works = async (key: string) =>
  (await createClient({ baseUrl: url, credential: key }).GET('/keys/current')).response.status;

async function grantOf(clientId: string) {
  const { data } = await admin.GET('/grants');
  const grant = data?.data.find((row) => row.client_id === clientId);
  if (!grant) throw new Error('the sign-in has no grant');
  return { params: { path: { id: grant.id } }, scopes: grant.scopes };
}

describe('a sign-in with both permissions', () => {
  it('lists, makes, edits, and revokes keys, and makes each preset as shown', async () => {
    const { held } = await signIn();
    expect(keysScreen(held)).toBe('list');
    for (const preset of ['everything', 'content-write', 'content-read'] as const) {
      const made = await make(held, preset);
      expect(made).toMatchObject(presetReach(preset, held));
      expect(made).not.toHaveProperty('oauth_client_id');
      expect((await marfa.listKeys()).map(({ id }) => id)).toContain(made.id);
      expect((await marfa.updateKey(made.id, { label: 'edited' })).label).toBe('edited');
      await marfa.revokeKey(made.id);
      expect(describeFailure(await refusal(marfa.revokeKey(made.id))).kind).toBe('gone');
    }
  });

  it('holds what Marfa gives a key that names nothing', async () => {
    const { held } = await signIn();
    const whole = await marfa.createKey(named('whole'));
    const { permissions, ...maps } = heldReach(held);
    expect(whole).toMatchObject(maps);
    expect([...(whole.permissions ?? [])].sort()).toEqual([...(permissions ?? [])].sort());
    await marfa.revokeKey(whole.id);
  });

  it('makes a key that outlasts it', async () => {
    const { held, clientId } = await signIn();
    const kept = await make(held);
    const tied = await marfa.createKey({ ...named('tied'), permissions: [] });
    const { params } = await grantOf(await clientId());
    await admin.DELETE('/grants/{id}', { params: { ...params, query: { revoke_keys: true } } });
    expect(await works(kept.key)).toBe(200);
    expect(await works(tied.key)).toBe(401);
    expect(describeFailure(await refusal(marfa.listKeys())).kind).toBe('unauthorized');
    await admin.DELETE('/keys/{id}', { params: { path: { id: kept.id } } });
  });
});

describe('a sign-in with one permission', () => {
  it('makes keys of its own with keys.mint, and reaches only those within its grant', async () => {
    const { held, clientId } = await signIn(['keys.manage']);
    const made = await make(held);
    expect(made.oauth_client_id).toBe(await clientId());
    const listed = await marfa.listKeys();
    expect(listed.map(({ id }) => id)).toContain(made.id);
    expect(listed.map(({ source }) => source)).not.toContain('admin');
    await marfa.updateKey(made.id, { label: 'edited' });

    const { params, scopes } = await grantOf(await clientId());
    const narrowed = await admin.PATCH('/grants/{id}', {
      params,
      body: { scopes: ['content:read'], expected_scopes: scopes },
    });
    expect(narrowed.error).toBeUndefined();
    expect(await works(made.key)).toBe(401);
    expect(describeFailure(await refusal(marfa.listKeys())).kind).toBe('unauthorized');
  });

  it('lists, narrows, and revokes every key with keys.manage, and is refused a new one', async () => {
    const { data: other } = await admin.POST('/keys', {
      body: { ...named('other'), type_permissions: { '*': 'read' } },
    });
    const id = other?.id ?? '';
    const { held } = await signIn(['keys.mint']);
    expect(keysScreen(held)).toBe('list');
    expect((await marfa.listKeys()).map(({ source }) => source)).toContain('admin');
    const narrowed = await marfa.updateKey(id, { type_permissions: { 'core.note': 'read' } });
    expect(narrowed.type_permissions).toEqual({ 'core.note': 'read' });
    expect(keyRefusal(await refusal(make(held)), undefined, true)?.message).toContain('keys.mint');
    await marfa.revokeKey(id);
  });
});

describe('a sign-in with neither permission', () => {
  it('cannot manage keys until a fresh approval allows it', async () => {
    const { held, caller, raycast } = await signIn(['keys.mint', 'keys.manage']);
    expect(keysScreen(held)).toBe('cannot-manage');
    const unknown: Caller = { kind: 'sign-in', reach: undefined };
    expect(keysScreen(unknown, await refusal(marfa.listKeys()))).toBe('cannot-manage');

    await askForConsentNextTime(url, raycast);
    const approved = newSignIn(url, cookie, raycast);
    rememberSignedIn(await approved.signIn());
    expect(keysScreen(await caller())).toBe('list');
    expect((await marfa.listKeys()).length).toBeGreaterThan(0);
  });
});
