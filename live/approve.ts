import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { onTestFinished } from 'vitest';
import { grantedScope, signIn } from '../src/auth/sign-in';
import { fakeRaycast } from '../test/fake-raycast';

const form = (fields: [string, string][], headers: Record<string, string>) => ({
  method: 'POST',
  redirect: 'manual' as const,
  headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...headers },
  body: new URLSearchParams(fields),
});

function sentTo(response: Response, issuer: string): URL {
  const location = response.headers.get('location');
  if (!location) throw new Error(`Marfa answered ${String(response.status)} with no address`);
  return new URL(location, issuer);
}

export async function ownerSession(issuer: string, username: string, password: string) {
  const credentials: [string, string][] = [
    ['username', username],
    ['password', password],
  ];
  const response = await fetch(`${issuer}/auth/sign-in`, form(credentials, { Origin: issuer }));
  const cookie = /(?:^|,\s*)([\w.-]*session(?:_token)?=[^;]+)/.exec(
    response.headers.get('set-cookie') ?? '',
  )?.[1];
  if (!cookie) throw new Error('Marfa refused the owner’s username and password');
  return cookie;
}

type FakeRaycast = ReturnType<typeof fakeRaycast>;

// Signs in through the extension's own code, with the owner's browser played over HTTP: it approves
// what the extension asks for, less the scopes in `without`. Each new one is another app to Marfa.
export function newSignIn(issuer: string, cookie: string, raycast = scratchRaycast()) {
  return {
    raycast,
    scope: () => grantedScope(issuer, raycast),
    clientId: async () => (await raycast.storage.getItem<string>('marfa.token_client_id')) ?? '',
    signIn(without: readonly string[] = []) {
      raycast.oauth.authorize = async (request) => ({
        authorizationCode: await approve(issuer, cookie, (request as { url: string }).url, without),
      });
      return signIn(issuer, raycast);
    },
  };
}

function scratchRaycast(): FakeRaycast {
  const folder = mkdtempSync(join(tmpdir(), 'marfa-raycast-live-'));
  onTestFinished(() => rmSync(folder, { recursive: true }));
  return fakeRaycast(folder);
}

async function approve(issuer: string, cookie: string, url: string, without: readonly string[]) {
  const consent = sentTo(await fetch(url, { redirect: 'manual', headers: { cookie } }), issuer);
  const page = await (await fetch(consent, { headers: { cookie } })).text();
  const held = /name="held" value="([^"]*)"/.exec(page)?.[1] ?? '';
  const asked = new URL(url).searchParams.get('scope')?.split(' ') ?? [];
  const chosen = asked.filter((scope) => !without.includes(scope));
  const isPermission = (scope: string) => /^\w+\.\w+$/.test(scope);
  const approved = await fetch(
    `${issuer}/auth/consent`,
    form(
      [
        ['decision', 'approve'],
        ['authorization_request', consent.search.slice(1)],
        ['held', held],
        ['admin', 'custom'],
        ...chosen.map((scope): [string, string] => [
          isPermission(scope) ? 'powers' : 'scopes',
          scope,
        ]),
      ],
      { cookie, Origin: issuer },
    ),
  );
  const code = sentTo(approved, issuer).searchParams.get('code');
  if (!code) throw new Error('Marfa gave no code for the approval');
  return code;
}
