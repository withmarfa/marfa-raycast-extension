import type { LocalStorage, OAuth } from '@raycast/api';
import {
  createSignIn,
  readAuthorizationServer,
  SignInRefusedError,
  type AuthorizationServer,
  type SignIn,
} from '@withmarfa/client';
import { chooseScopes, decideReconsent, type GrantRecord } from './scopes';
import { withTokenLock } from './token-lock';

export interface Raycast {
  oauth: Pick<
    OAuth.PKCEClient,
    'authorizationRequest' | 'authorize' | 'getTokens' | 'removeTokens' | 'setTokens'
  >;
  storage: Pick<typeof LocalStorage, 'getItem' | 'removeItem' | 'setItem'>;
  lockFile: string;
  announceReconsent(missing: number): Promise<void>;
}

const TOKEN_ISSUER = 'marfa.token_issuer';
const TOKEN_CLIENT_ID = 'marfa.token_client_id';
const consentKey = (issuer: string) => `marfa.force_consent:${issuer}`;
const grantKey = (issuer: string) => `marfa.grant_record:${issuer}`;
const registrationKey = (issuer: string) => `marfa.registration:${issuer}`;
const serverKey = (issuer: string) => `marfa.authorization_server:${issuer}`;

const SERVER_KEPT_MS = 24 * 60 * 60 * 1000;
const REQUESTS = { timeoutMs: 20_000 };

export async function signIn(issuer: string, raycast: Raycast): Promise<string> {
  const { storage, lockFile } = raycast;
  if (await storage.getItem(consentKey(issuer))) {
    const token = await approve(issuer, raycast, 'consent');
    // Only now, so backing out of the approval keeps the consent owed.
    await storage.removeItem(consentKey(issuer));
    return token;
  }
  const held = await withTokenLock(lockFile, () => heldTokens(issuer, raycast));
  if (!held) return approve(issuer, raycast);
  const missing = held.renewed ? 0 : await scopesToAskAgainFor(issuer, storage, held.scope);
  if (missing === 0) return held.accessToken;
  await raycast.announceReconsent(missing);
  return approve(issuer, raycast);
}

// The approval waits for the next launch: an action that awaits it is popped, and the redirect
// comes back to a worker that has gone.
export async function askForConsentNextTime(
  issuer: string,
  { oauth, storage, lockFile }: Raycast,
): Promise<void> {
  await storage.setItem(consentKey(issuer), true);
  await withTokenLock(lockFile, () => oauth.removeTokens());
}

// Empty when the token answer named no scope.
export async function grantedScope(
  issuer: string,
  { oauth, storage }: Pick<Raycast, 'oauth' | 'storage'>,
): Promise<string> {
  const tokens = await oauth.getTokens();
  return (await storage.getItem(TOKEN_ISSUER)) === issuer ? (tokens?.scope ?? '') : '';
}

async function heldTokens(
  issuer: string,
  { oauth, storage }: Raycast,
): Promise<{ accessToken: string; scope: string; renewed: boolean } | undefined> {
  const tokens = await oauth.getTokens();
  if (!tokens || (await storage.getItem(TOKEN_ISSUER)) !== issuer) return undefined;
  const { accessToken, refreshToken, scope = '' } = tokens;
  if (!tokens.isExpired()) return { accessToken, scope, renewed: false };
  const clientId = await storage.getItem<string>(TOKEN_CLIENT_ID);
  if (!refreshToken || !clientId) return undefined;

  const { refresh } = createSignIn({ server: await keptServer(issuer, storage), ...REQUESTS });
  try {
    const renewed = await refresh({ clientId, refreshToken });
    await oauth.setTokens(renewed);
    return { accessToken: renewed.access_token, scope: renewed.scope, renewed: true };
  } catch (error) {
    const code = error instanceof SignInRefusedError ? error.code : undefined;
    if (code !== 'invalid_grant' && code !== 'invalid_client') throw error;
    if (code === 'invalid_client') await storage.removeItem(registrationKey(issuer));
    await oauth.removeTokens();
    return undefined;
  }
}

async function approve(
  issuer: string,
  { oauth, storage, lockFile }: Raycast,
  prompt?: 'consent',
): Promise<string> {
  const server = await readServer(issuer, storage);
  const scopes = chooseScopes(server.scopes_supported);
  if (scopes.length === 0) {
    throw new Error('This server offers none of the scopes Marfa for Raycast uses.');
  }
  const scope = scopes.join(' ');
  const marfa = createSignIn({ server, ...REQUESTS });
  // One authorizationRequest per approval: a second mints a new verifier that no longer matches the
  // challenge in the browser. It supplies the redirect URI that registration needs, and requires a
  // client ID first, hence the placeholder.
  const { redirectURI, state, codeVerifier } = await oauth.authorizationRequest({
    endpoint: server.authorization_endpoint,
    clientId: 'not-registered-yet',
    scope,
  });
  const clientId = await registeredClient(marfa, issuer, storage, redirectURI, scope);
  const request = await marfa.authorizationRequest({
    clientId,
    redirectUri: redirectURI,
    scope,
    prompt,
    state,
    codeVerifier,
  });
  const { authorizationCode } = await oauth.authorize({ url: request.url });
  const tokens = await marfa.exchange(request, { code: authorizationCode });
  await withTokenLock(lockFile, async () => {
    // The issuer goes first and comes back last: a worker that ends partway leaves tokens that
    // name no server, not one server's tokens under another's name.
    await storage.removeItem(TOKEN_ISSUER);
    await oauth.setTokens(tokens);
    await storage.setItem(TOKEN_CLIENT_ID, clientId);
    await storage.setItem(TOKEN_ISSUER, issuer);
  });
  const grant: GrantRecord = { advertised: scopes, granted: tokens.scope.split(' ') };
  await storage.setItem(grantKey(issuer), JSON.stringify(grant));
  return tokens.access_token;
}

async function registeredClient(
  marfa: SignIn,
  issuer: string,
  storage: Raycast['storage'],
  redirectUri: string,
  scope: string,
): Promise<string> {
  const registration = {
    client_name: 'Marfa for Raycast',
    software_id: 'so.marfa.raycast',
    redirect_uris: [redirectUri],
    grant_types: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_method: 'none' as const,
    scope,
  };
  const kept = await storage.getItem<string>(registrationKey(issuer));
  if (kept) {
    const { clientId, sent } = JSON.parse(kept) as { clientId: string; sent: unknown };
    const current = JSON.stringify(sent) === JSON.stringify(registration);
    if (current && (await marfa.isRegistered(clientId))) return clientId;
  }
  const { client_id } = await marfa.register(registration);
  await storage.setItem(
    registrationKey(issuer),
    JSON.stringify({ clientId: client_id, sent: registration }),
  );
  return client_id;
}

async function readServer(
  issuer: string,
  storage: Raycast['storage'],
): Promise<AuthorizationServer> {
  const server = await readAuthorizationServer(issuer, REQUESTS);
  await storage.setItem(serverKey(issuer), JSON.stringify({ readAt: Date.now(), server }));
  return server;
}

async function keptServer(
  issuer: string,
  storage: Raycast['storage'],
): Promise<AuthorizationServer> {
  const kept = await storage.getItem<string>(serverKey(issuer));
  if (kept) {
    const { readAt, server } = JSON.parse(kept) as { readAt: number; server: AuthorizationServer };
    if (Date.now() - readAt < SERVER_KEPT_MS) return server;
  }
  return readServer(issuer, storage);
}

async function scopesToAskAgainFor(
  issuer: string,
  storage: Raycast['storage'],
  granted: string,
): Promise<number> {
  const kept = await storage.getItem<string>(grantKey(issuer));
  const decision = decideReconsent({
    record: kept ? (JSON.parse(kept) as GrantRecord) : undefined,
    advertised: chooseScopes((await keptServer(issuer, storage)).scopes_supported),
    liveGranted: granted.split(' ').filter(Boolean),
  });
  if (decision.remember) {
    await storage.setItem(grantKey(issuer), JSON.stringify(decision.remember));
  }
  return decision.reconsent ? decision.missing.length : 0;
}
