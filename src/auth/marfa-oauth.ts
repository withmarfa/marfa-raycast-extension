/**
 * PKCE sign-in. Commands go through `withAccessToken`, which calls
 * `authorize` before they run. Endpoints and scopes come from discovery.
 * One `authorizationRequest` per sign-in: a second one mints a new verifier
 * and the exchange no longer matches the challenge in the browser.
 */
import { getPreferenceValues, LocalStorage, OAuth, showToast, Toast } from '@raycast/api';
import { buildAuthorizeUrl } from './authorize-url';
import { RAYCAST_CLIENT_NAME, REGISTRATION_EPOCH, clientIsCurrent } from './client-record';
import { RaycastClientRegistrationStore } from './client-registration';
import { resolveAuthConfig } from './discovery';
import { decideReconsent, scopesGranted } from './scopes';
import type { GrantRecord } from './scopes';
import { armConsentOnNextLaunch, consentIsOwed, spendOnCompletedExchange } from './force-consent';
import { issuerMatches, normalizeServerUrl, stripTrailingSlash } from './issuer';
import {
  afterAuthorizeFailure,
  afterExchangeFailure,
  afterRefreshFailure,
  REFRESH_STATE_MISSING,
} from './recovery';
import { buildRegistrationBody } from './registration-body';
import { rememberSignedIn } from './session-credential';
import { readTokenOutcome } from './token-response';

const PROVIDER_NAME = 'Marfa';
const PROVIDER_ID = 'marfa';
const PROVIDER_ICON = 'icon.png';

interface ServerPreference {
  apiUrl?: string;
}

export const pkceClient = new OAuth.PKCEClient({
  redirectMethod: OAuth.RedirectMethod.Web,
  providerName: PROVIDER_NAME,
  providerIcon: PROVIDER_ICON,
  providerId: PROVIDER_ID,
  description: 'Sign in to your Marfa server.',
});

const registrationStore = new RaycastClientRegistrationStore();

function grantRecordKey(issuer: string): string {
  return `marfa.grant_record:${stripTrailingSlash(issuer)}`;
}

const ISSUER_STORAGE_KEY = 'marfa.token_issuer';
const CLIENT_ID_STORAGE_KEY = 'marfa.token_client_id';

async function readGrantRecord(issuer: string): Promise<GrantRecord | undefined> {
  const raw = await LocalStorage.getItem<string>(grantRecordKey(issuer));
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw) as Partial<GrantRecord>;
    if (!Array.isArray(parsed.advertised) || !Array.isArray(parsed.granted)) return undefined;
    return { advertised: parsed.advertised, granted: parsed.granted };
  } catch {
    return undefined;
  }
}

async function writeGrantRecord(issuer: string, record: GrantRecord): Promise<void> {
  await LocalStorage.setItem(grantRecordKey(issuer), JSON.stringify(record));
}

function getIssuer(): string {
  const { apiUrl } = getPreferenceValues<ServerPreference>();
  const trimmed = apiUrl?.trim();
  if (!trimmed) {
    throw new Error(
      'Server URL is not set. Open Raycast → Extensions → Marfa and set the Server URL.',
    );
  }
  return normalizeServerUrl(trimmed);
}

/** A token minted for one server must not be sent to another. */
async function discardTokensForDifferentIssuer(issuer: string): Promise<void> {
  const storedIssuer = await LocalStorage.getItem<string>(ISSUER_STORAGE_KEY);
  if (issuerMatches(storedIssuer ?? undefined, issuer)) return;
  const known = typeof storedIssuer === 'string' ? stripTrailingSlash(storedIssuer) : undefined;
  await Promise.all([
    pkceClient.removeTokens(),
    LocalStorage.removeItem(ISSUER_STORAGE_KEY),
    LocalStorage.removeItem(CLIENT_ID_STORAGE_KEY),
    known ? registrationStore.clear(known) : Promise.resolve(),
    known ? LocalStorage.removeItem(grantRecordKey(known)) : Promise.resolve(),
  ]);
}

async function registerClient(
  issuer: string,
  registrationEndpoint: string,
  redirectUri: string,
  scope: string,
): Promise<string> {
  const stored = await registrationStore.read(issuer);
  if (stored && clientIsCurrent(stored, scope, REGISTRATION_EPOCH)) return stored.clientId;

  const res = await fetch(registrationEndpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(
      buildRegistrationBody({
        clientName: RAYCAST_CLIENT_NAME,
        redirectUri,
        scope,
      }),
    ),
    signal: AbortSignal.timeout(20000),
  });
  const body = (await res.json().catch(() => undefined)) as { client_id?: unknown } | undefined;
  const clientId = typeof body?.client_id === 'string' ? body.client_id : undefined;
  if (!res.ok || !clientId) {
    throw new Error(`Marfa did not register this extension (${String(res.status)}).`);
  }
  await registrationStore.write({
    clientId,
    issuer,
    claimedScope: scope,
    epoch: REGISTRATION_EPOCH,
  });
  return clientId;
}

async function runFullAuthFlow(
  issuer: string,
  options: { forceConsent?: boolean } = {},
): Promise<string> {
  const stripped = stripTrailingSlash(issuer);
  const config = await resolveAuthConfig(stripped, { refresh: true });
  if (config.scopes.length === 0) {
    throw new Error('This server offers none of the scopes Marfa for Raycast uses.');
  }
  const scope = config.scopes.join(' ');
  const request = await pkceClient.authorizationRequest({
    endpoint: config.authorizationEndpoint,
    clientId: 'pending-dcr',
    scope,
  });
  const clientId = await registerClient(
    stripped,
    config.registrationEndpoint,
    request.redirectURI,
    scope,
  );

  let authorizationCode: string;
  try {
    ({ authorizationCode } = await pkceClient.authorize({
      url: buildAuthorizeUrl({
        endpoint: config.authorizationEndpoint,
        clientId,
        redirectUri: request.redirectURI,
        scope,
        codeChallenge: request.codeChallenge,
        state: request.state,
        forceConsent: options.forceConsent,
      }),
    }));
  } catch (error) {
    if (afterAuthorizeFailure() === 'discard-client-then-reauthenticate') {
      await registrationStore.clear(stripped);
    }
    throw error;
  }

  const res = await fetch(config.tokenEndpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: authorizationCode,
      code_verifier: request.codeVerifier,
      redirect_uri: request.redirectURI,
      client_id: clientId,
    }).toString(),
    signal: AbortSignal.timeout(20000),
  });
  const outcome = readTokenOutcome(res.status, await res.json().catch(() => ({})));
  if (outcome.kind === 'refused') {
    if (afterExchangeFailure(outcome.error) === 'discard-client-then-reauthenticate') {
      await registrationStore.clear(stripped);
    }
    throw outcome.error;
  }

  await LocalStorage.setItem(ISSUER_STORAGE_KEY, stripped);
  await LocalStorage.setItem(CLIENT_ID_STORAGE_KEY, clientId);
  await pkceClient.setTokens({
    accessToken: outcome.accessToken,
    refreshToken: outcome.refreshToken,
    expiresIn: outcome.expiresIn,
    scope: outcome.scope,
  });
  if (config.fromServer) {
    await writeGrantRecord(stripped, {
      advertised: config.scopes,
      granted: scopesGranted({ scope: outcome.scope }, config.scopes),
    });
  }
  rememberSignedIn(outcome.accessToken);
  return outcome.accessToken;
}

async function refreshExistingTokens(refreshToken: string): Promise<string> {
  const [issuer, clientId] = await Promise.all([
    LocalStorage.getItem<string>(ISSUER_STORAGE_KEY),
    LocalStorage.getItem<string>(CLIENT_ID_STORAGE_KEY),
  ]);
  const current = getIssuer();
  if (!issuer || !clientId || !issuerMatches(issuer, current)) {
    throw new Error(REFRESH_STATE_MISSING);
  }
  const { tokenEndpoint } = await resolveAuthConfig(current);
  const res = await fetch(tokenEndpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: clientId,
    }).toString(),
    signal: AbortSignal.timeout(20000),
  });
  const outcome = readTokenOutcome(res.status, await res.json().catch(() => ({})));
  if (outcome.kind === 'refused') throw outcome.error;
  const existing = await pkceClient.getTokens();
  await pkceClient.setTokens({
    accessToken: outcome.accessToken,
    refreshToken: outcome.refreshToken ?? refreshToken,
    expiresIn: outcome.expiresIn,
    scope: outcome.scope ?? existing?.scope,
  });
  rememberSignedIn(outcome.accessToken);
  return outcome.accessToken;
}

async function reconsentIfServerOffersMore(
  issuer: string,
  granted: string | undefined,
): Promise<string | null> {
  const config = await resolveAuthConfig(issuer);
  if (!config.fromServer) return null;
  const decision = decideReconsent({
    record: await readGrantRecord(issuer),
    advertised: config.scopes,
    liveGranted: granted?.split(/\s+/).filter(Boolean),
  });
  if (!decision.reconsent) {
    if (decision.remember) await writeGrantRecord(issuer, decision.remember);
    return null;
  }
  await showToast({
    style: Toast.Style.Animated,
    title: 'Marfa needs a fresh sign-in',
    message: `This server offers ${String(decision.missing.length)} more than your last sign-in granted.`,
  });
  await pkceClient.removeTokens();
  return runFullAuthFlow(issuer);
}

/** Arm consent for the next launch, and drop the tokens that would skip it. */
export async function requestConsentOnNextLaunch(): Promise<void> {
  const issuer = getIssuer();
  await armConsentOnNextLaunch(issuer);
  await pkceClient.removeTokens();
}

/** A valid access token, signing in on first use and refreshing when it expires. */
export async function authorize(): Promise<string> {
  const issuer = getIssuer();
  await discardTokensForDifferentIssuer(issuer);

  if (await consentIsOwed(issuer)) {
    return spendOnCompletedExchange(issuer, () => runFullAuthFlow(issuer, { forceConsent: true }));
  }

  const existing = await pkceClient.getTokens();
  const storedIssuer = await LocalStorage.getItem<string>(ISSUER_STORAGE_KEY);
  if (
    existing?.accessToken &&
    !existing.isExpired() &&
    issuerMatches(storedIssuer ?? undefined, issuer)
  ) {
    const widened = await reconsentIfServerOffersMore(issuer, existing.scope);
    const token = widened ?? existing.accessToken;
    rememberSignedIn(token);
    return token;
  }

  if (existing?.refreshToken) {
    try {
      return await refreshExistingTokens(existing.refreshToken);
    } catch (err) {
      const action = afterRefreshFailure(err);
      if (action === 'surface') throw err;
      if (action === 'discard-client-then-reauthenticate') {
        await pkceClient.removeTokens();
        await registrationStore.clear(stripTrailingSlash(issuer));
      } else if (!(err instanceof Error && err.message === REFRESH_STATE_MISSING)) {
        await pkceClient.removeTokens();
      }
    }
  }

  return runFullAuthFlow(issuer);
}
