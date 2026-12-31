import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { OAuth } from '@raycast/api';
import type { Raycast } from '../src/auth/sign-in';

type Stored = {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  scope: string;
  updatedAt: number;
};

export const VERIFIER = 'v'.repeat(43);

// Raycast's storage and OAuth client over a folder, which workers can share.
export function fakeRaycast(folder: string) {
  const path = (key: string) => join(folder, encodeURIComponent(key));
  const read = (key: string) =>
    existsSync(path(key)) ? JSON.parse(readFileSync(path(key), 'utf8')) : undefined;
  const write = (key: string, value: unknown) => writeFileSync(path(key), JSON.stringify(value));
  const remove = (key: string) => rmSync(path(key), { force: true });

  const seen = {
    opened: [] as URLSearchParams[],
    reconsents: 0,
    browser: () => Promise.resolve({ authorizationCode: 'code' }),
  };
  const raycast: Raycast = {
    lockFile: path('tokens.lock'),
    storage: {
      getItem: async (key) => read(key),
      setItem: async (key, value) => write(key, value),
      removeItem: async (key) => remove(key),
    },
    oauth: {
      authorizationRequest: async () =>
        ({
          redirectURI: 'https://raycast.com/redirect?packageName=marfa',
          state: 'state-from-raycast',
          codeVerifier: VERIFIER,
        }) as OAuth.AuthorizationRequest,
      authorize: async (request) => {
        seen.opened.push(new URL((request as { url: string }).url).searchParams);
        return seen.browser();
      },
      getTokens: async () => {
        const stored = read('tokens') as Stored | undefined;
        return (
          stored && {
            ...stored,
            updatedAt: new Date(stored.updatedAt),
            // Raycast 2.18.1 counts a token as expired ten seconds early.
            isExpired: () => Date.now() > stored.updatedAt + (stored.expiresIn - 10) * 1000,
          }
        );
      },
      setTokens: async (tokens) => {
        const set =
          'accessToken' in tokens
            ? tokens
            : {
                accessToken: tokens.access_token,
                refreshToken: tokens.refresh_token,
                expiresIn: tokens.expires_in,
                scope: tokens.scope,
              };
        write('tokens', { ...set, updatedAt: Date.now() });
      },
      removeTokens: async () => remove('tokens'),
    },
    announceReconsent: async () => {
      seen.reconsents += 1;
    },
  };
  return Object.assign(seen, raycast);
}
