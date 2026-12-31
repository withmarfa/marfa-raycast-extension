import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { Worker } from 'node:worker_threads';
import { SignInInterruptedError, SignInMismatchError, SignInRefusedError } from '@withmarfa/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { serverOrigin } from '../src/auth/issuer';
import {
  chooseScopes,
  decideReconsent,
  missingScopes,
  scopeCovers,
  WANTED_SCOPES,
} from '../src/auth/scopes';
import { askForConsentNextTime, grantedScope, signIn } from '../src/auth/sign-in';
import { SetupError } from '../src/failure';
import { fakeMarfa } from './fake-marfa';
import { fakeRaycast, VERIFIER } from './fake-raycast';

let marfa: Awaited<ReturnType<typeof fakeMarfa>>;
let folder: string;
let raycast: ReturnType<typeof fakeRaycast>;

beforeEach(async () => {
  marfa = await fakeMarfa();
  folder = mkdtempSync(join(tmpdir(), 'marfa-raycast-'));
  raycast = fakeRaycast(folder);
});

afterEach(() => {
  marfa.close();
  rmSync(folder, { recursive: true });
});

// What a sign-in from before `software_id` left behind, its access token expired or not.
async function signedInBefore({ expiresIn }: { expiresIn: number }) {
  marfa.clients.add('client-0');
  await raycast.storage.setItem('marfa.token_issuer', marfa.issuer);
  await raycast.storage.setItem('marfa.token_client_id', 'client-0');
  await raycast.storage.setItem(`marfa.client_id:${marfa.issuer}`, 'client-0');
  await raycast.storage.setItem(`marfa.discovery:${marfa.issuer}`, 'not a document');
  await raycast.oauth.setTokens({
    accessToken: 'access-0',
    refreshToken: 'refresh-0',
    expiresIn,
    scope: 'offline_access content:read',
  });
}

const heldNow = async () => (await raycast.oauth.getTokens())?.accessToken;

describe('the server URL', () => {
  it('is one origin, whatever its case, scheme or trailing slash', () => {
    expect(serverOrigin(' https://Marfa.example/ ')).toBe('https://marfa.example');
    expect(serverOrigin('marfa.example')).toBe('https://marfa.example');
    expect(serverOrigin('http://127.0.0.1:8602')).toBe('http://127.0.0.1:8602');
  });

  it('is refused with a path, a query or nothing in it', () => {
    for (const url of ['https://marfa.example/api', 'https://marfa.example/?a=1', ' ']) {
      expect(() => serverOrigin(url)).toThrow(SetupError);
    }
  });
});

describe('an approval', () => {
  it('registers the app once and opens the browser with what Raycast made', async () => {
    expect(await signIn(marfa.issuer, raycast)).toBe('access-1');
    expect(marfa.registrations).toEqual([
      {
        client_name: 'Marfa for Raycast',
        software_id: 'so.marfa.raycast',
        redirect_uris: ['https://raycast.com/redirect?packageName=marfa'],
        grant_types: ['authorization_code', 'refresh_token'],
        token_endpoint_auth_method: 'none',
        scope: 'offline_access content:read',
      },
    ]);
    const [query] = raycast.opened;
    expect(query.get('client_id')).toBe('client-1');
    expect(query.get('state')).toBe('state-from-raycast');
    expect(query.get('code_challenge')).toBe(
      createHash('sha256').update(VERIFIER).digest('base64url'),
    );
    expect(query.has('prompt')).toBe(false);

    expect(await signIn(marfa.issuer, raycast)).toBe('access-1');
    expect(raycast.opened).toHaveLength(1);
  });

  it('keeps the client when it does not finish, until Marfa forgets the client', async () => {
    raycast.browser = () => Promise.reject(new Error('closed'));
    await expect(signIn(marfa.issuer, raycast)).rejects.toThrow('closed');
    await expect(signIn(marfa.issuer, raycast)).rejects.toThrow('closed');
    expect(raycast.opened.map((query) => query.get('client_id'))).toEqual(['client-1', 'client-1']);

    marfa.clients.clear();
    await expect(signIn(marfa.issuer, raycast)).rejects.toThrow('closed');
    expect(raycast.opened[2].get('client_id')).toBe('client-2');
  });

  it('never opens the browser on metadata it cannot read now, kept copy or not', async () => {
    await signIn(marfa.issuer, raycast);
    await askForConsentNextTime(marfa.issuer, raycast);
    marfa.instead.set('/.well-known/oauth-authorization-server', (response) =>
      response.writeHead(404).end('<html>'),
    );
    await expect(signIn(marfa.issuer, raycast)).rejects.toThrow(SignInMismatchError);
    expect(raycast.opened).toHaveLength(1);
  });

  it('asks for consent the owner is owed until one finishes', async () => {
    await signedInBefore({ expiresIn: 3600 });
    await askForConsentNextTime(marfa.issuer, raycast);
    expect(await heldNow()).toBeUndefined();
    raycast.browser = () => Promise.reject(new Error('closed'));
    await expect(signIn(marfa.issuer, raycast)).rejects.toThrow('closed');
    raycast.browser = () => Promise.resolve({ authorizationCode: 'code' });
    const token = await signIn(marfa.issuer, raycast);
    expect(raycast.opened.map((query) => query.get('prompt'))).toEqual(['consent', 'consent']);
    expect(await signIn(marfa.issuer, raycast)).toBe(token);
    expect(raycast.opened).toHaveLength(2);
  });

  it('keeps the tokens already held when Marfa refuses the code', async () => {
    await signIn(marfa.issuer, raycast);
    await raycast.storage.removeItem(`marfa.authorization_server:${marfa.issuer}`);
    marfa.scopes.push('keys.mint');
    marfa.instead.set('/token', (response) =>
      response.writeHead(400, { 'X-Marfa-Contract': '0' }).end('{"error":"invalid_grant"}'),
    );
    await expect(signIn(marfa.issuer, raycast)).rejects.toThrow(SignInRefusedError);
    expect(raycast.reconsents).toBe(1);
    expect(await heldNow()).toBe('access-1');
  });
});

describe('the granted scope', () => {
  it('is what the stored tokens carry, and empty when nothing says', async () => {
    expect(await grantedScope(marfa.issuer, raycast)).toBe('');
    await signedInBefore({ expiresIn: 3600 });
    expect(await grantedScope(marfa.issuer, raycast)).toBe('offline_access content:read');
    expect(await grantedScope('https://elsewhere.example', raycast)).toBe('');
    await raycast.oauth.setTokens({ accessToken: 'access-0' });
    expect(await grantedScope(marfa.issuer, raycast)).toBe('');
  });
});

describe('a refresh', () => {
  it('keeps an owner signed in from before the update, with the same client', async () => {
    await signedInBefore({ expiresIn: 1 });
    expect(await signIn(marfa.issuer, raycast)).toBe('access-1');
    expect(await heldNow()).toBe('access-1');
    expect(raycast.opened).toHaveLength(0);
    expect(marfa.registrations).toHaveLength(0);
  });

  it('signs in again when Marfa ended the sign-in, and registers again when it forgot the client', async () => {
    await signIn(marfa.issuer, raycast);
    const expire = async () => {
      const tokens = await raycast.oauth.getTokens();
      if (tokens) await raycast.oauth.setTokens({ ...tokens, expiresIn: 1 });
    };
    await expire();
    marfa.refreshTokens.clear();
    await signIn(marfa.issuer, raycast);
    await expire();
    marfa.clients.clear();
    await signIn(marfa.issuer, raycast);
    expect(raycast.opened.map((query) => query.get('client_id'))).toEqual([
      'client-1',
      'client-1',
      'client-2',
    ]);
  });

  it('keeps the tokens through anything else, and opens no browser', async () => {
    await signedInBefore({ expiresIn: 1 });
    const metadata = '/.well-known/oauth-authorization-server';
    marfa.instead.set(metadata, (response) =>
      response.writeHead(302, { Location: 'https://portal.example' }).end(),
    );
    await expect(signIn(marfa.issuer, raycast)).rejects.toThrow(SignInMismatchError);
    marfa.instead.set(metadata, (response) => response.destroy());
    await expect(signIn(marfa.issuer, raycast)).rejects.toThrow(SignInInterruptedError);
    marfa.instead.delete(metadata);
    marfa.instead.set('/token', (response) => response.writeHead(200).end('<html>'));
    await expect(signIn(marfa.issuer, raycast)).rejects.toThrow(SignInInterruptedError);
    marfa.instead.set('/token', (response) =>
      response.writeHead(429, { 'X-Marfa-Contract': '0' }).end('{"error":"rate_limited"}'),
    );
    await expect(signIn(marfa.issuer, raycast)).rejects.toThrow(SignInRefusedError);
    expect(raycast.opened).toHaveLength(0);
    expect(await heldNow()).toBe('access-0');

    marfa.instead.clear();
    expect(await signIn(marfa.issuer, raycast)).toBe('access-1');
  });
});

describe('tokens that several commands share', () => {
  const workers: Worker[] = [];
  function run(holds = false) {
    const worker = new Worker(new URL('./sign-in-worker.mts', import.meta.url), {
      workerData: { issuer: marfa.issuer, folder, holds },
    });
    workers.push(worker);
    return worker;
  }

  afterEach(async () => {
    await Promise.all(workers.splice(0).map((worker) => worker.terminate()));
  });

  // Holds a refresh at the server until `release`, once it is under way.
  async function refreshUnderWay() {
    let release = () => {};
    marfa.refreshGate = new Promise((resolve) => {
      release = resolve;
    });
    const refreshed = signIn(marfa.issuer, raycast);
    await vi.waitFor(() => expect(marfa.refreshes).toBe(1));
    return { release, refreshed };
  }

  it('are refreshed once by workers that need them at the same time', async () => {
    await signedInBefore({ expiresIn: 1 });
    const answers = await Promise.all(
      [run(), run(), run()].map((worker) => once(worker, 'message')),
    );
    expect(answers).toEqual([['access-1'], ['access-1'], ['access-1']]);
    expect(marfa.refreshes).toBe(1);
  });

  it('are not blocked by a worker that ends while it holds the lock', async () => {
    await signedInBefore({ expiresIn: 1 });
    const holder = run(true);
    await once(holder, 'message');
    const waiting = signIn(marfa.issuer, raycast);
    // Long enough to be waiting for the lock.
    await sleep(100);
    expect(marfa.refreshes).toBe(0);
    await holder.terminate();
    expect(await waiting).toBe('access-1');
  });

  it.each(['the same server', 'another server'])(
    'end as a new sign-in at %s left them, though a refresh finishes later',
    async (where) => {
      await signedInBefore({ expiresIn: 1 });
      const { release, refreshed } = await refreshUnderWay();
      const target = where === 'the same server' ? marfa : await fakeMarfa('-elsewhere');
      await raycast.storage.setItem(`marfa.force_consent:${target.issuer}`, true);
      const approved = signIn(target.issuer, raycast);
      await vi.waitFor(() => expect(target.exchanges).toBe(1));
      // Long enough for a save that waits for nothing.
      await sleep(100);
      release();
      await refreshed;
      const token = await approved;
      expect(await heldNow()).toBe(token);
      expect(await signIn(target.issuer, raycast)).toBe(token);
      expect(raycast.opened).toHaveLength(1);
      if (target !== marfa) target.close();
    },
  );

  it('are used only at the server that gave them', async () => {
    await signedInBefore({ expiresIn: 3600 });
    const other = await fakeMarfa('-elsewhere');
    expect(await signIn(other.issuer, raycast)).toBe('access-1-elsewhere');
    other.close();
  });

  it('stay removed when a refresh finishes after consent was asked for again', async () => {
    await signedInBefore({ expiresIn: 1 });
    const { release, refreshed } = await refreshUnderWay();
    const asked = askForConsentNextTime(marfa.issuer, raycast);
    await sleep(100);
    release();
    await Promise.all([refreshed, asked]);
    expect(await heldNow()).toBeUndefined();
  });
});

describe('what a sign-in asks for', () => {
  it('asks only for scopes the server lists, and never for connectors.host', () => {
    expect(
      chooseScopes(['content:read', 'content:write', 'connectors.host', 'offline_access']),
    ).toEqual(['offline_access', 'content:read', 'content:write']);
    expect(WANTED_SCOPES).toContain('keys.manage');
    expect(chooseScopes(['connectors.host'])).toEqual([]);
    expect(chooseScopes([])).toEqual([]);
  });

  it('treats a write as covering its read, and an empty grant as unknown', () => {
    expect(scopeCovers(['content:write'], 'content:read')).toBe(true);
    expect(scopeCovers(['content:read'], 'content:write')).toBe(false);
    expect(missingScopes(undefined, ['keys.mint'])).toEqual([]);
    expect(missingScopes('content:write', ['content:read', 'keys.mint'])).toEqual(['keys.mint']);
  });

  it('asks again only when the offer or the answer changed', () => {
    const advertised = ['content:read', 'keys.mint'];
    expect(
      decideReconsent({ record: undefined, advertised, liveGranted: ['content:read'] }).reconsent,
    ).toBe(false);
    const same = decideReconsent({
      record: { advertised, granted: ['content:read'] },
      advertised,
      liveGranted: ['content:read'],
    });
    expect(same.reconsent).toBe(false);
    expect(same.missing).toEqual(['keys.mint']);
    expect(
      decideReconsent({
        record: { advertised: ['content:read'], granted: ['content:read'] },
        advertised,
        liveGranted: ['content:read'],
      }).reconsent,
    ).toBe(true);
  });
});
