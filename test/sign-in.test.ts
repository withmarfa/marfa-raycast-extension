import { describe, expect, it } from 'vitest';
import { buildAuthorizeUrl } from '../src/auth/authorize-url';
import { clientIsCurrent, REGISTRATION_EPOCH } from '../src/auth/client-record';
import {
  chooseScopes,
  decideReconsent,
  missingScopes,
  scopeCovers,
  scopesGranted,
  WANTED_SCOPES,
} from '../src/auth/scopes';
import { interpretDiscovery } from '../src/auth/discovery-document';
import { issuerMatches, normalizeServerUrl } from '../src/auth/issuer';
import {
  afterAuthorizeFailure,
  afterExchangeFailure,
  afterRefreshFailure,
  REFRESH_STATE_MISSING,
} from '../src/auth/recovery';
import { buildRegistrationBody } from '../src/auth/registration-body';
import { OAuthError, readTokenOutcome } from '../src/auth/token-response';

const authorizeBase = {
  endpoint: 'https://marfa.example/oauth/authorize',
  clientId: 'client-1',
  redirectUri: 'https://raycast.com/redirect?packageName=marfa',
  scope: 'content:read content:write',
  codeChallenge: 'challenge-value',
  state: 'state-value',
};

describe('the server URL', () => {
  it('treats a trailing slash and a missing scheme as the same issuer', () => {
    expect(normalizeServerUrl('https://marfa.example/')).toBe('https://marfa.example');
    expect(normalizeServerUrl('marfa.example')).toBe('https://marfa.example');
  });

  it('reuses a token only when the stored issuer is this server', () => {
    expect(issuerMatches('https://marfa.example/', 'https://marfa.example')).toBe(true);
    expect(issuerMatches(undefined, 'https://marfa.example')).toBe(false);
    expect(issuerMatches('https://other.example', 'https://marfa.example')).toBe(false);
  });
});

describe('the authorization URL', () => {
  const params = (url: string) => new URL(url).searchParams;

  it('asks for consent only when the caller forces it', () => {
    expect(params(buildAuthorizeUrl(authorizeBase)).has('prompt')).toBe(false);
    expect(params(buildAuthorizeUrl({ ...authorizeBase, forceConsent: true })).get('prompt')).toBe(
      'consent',
    );
  });

  it('carries the PKCE challenge from the one request Raycast minted', () => {
    const query = params(buildAuthorizeUrl(authorizeBase));
    expect(query.get('code_challenge')).toBe('challenge-value');
    expect(query.get('code_challenge_method')).toBe('S256');
    expect(query.get('state')).toBe('state-value');
    expect(query.get('redirect_uri')).toBe('https://raycast.com/redirect?packageName=marfa');
    expect(query.get('client_id')).toBe('client-1');
    expect(query.get('response_type')).toBe('code');
  });
});

describe('registration', () => {
  const body = buildRegistrationBody({
    clientName: 'Marfa for Raycast',
    redirectUri: 'https://raycast.com/redirect?packageName=marfa',
    scope: 'content:read keys.mint',
  });

  it('registers a public client for the scope the sign-in will ask for', () => {
    expect(body.scope).toBe('content:read keys.mint');
    expect(body.token_endpoint_auth_method).toBe('none');
    expect(body.grant_types).toEqual(['authorization_code', 'refresh_token']);
    expect(body.redirect_uris).toEqual(['https://raycast.com/redirect?packageName=marfa']);
  });

  it('keeps a stored client only while its scope and epoch still match', () => {
    const stored = {
      clientId: 'c1',
      issuer: 'https://marfa.example',
      claimedScope: 'keys.mint content:read',
      epoch: REGISTRATION_EPOCH,
    };
    expect(clientIsCurrent(stored, 'content:read keys.mint', REGISTRATION_EPOCH)).toBe(true);
    expect(clientIsCurrent(stored, 'content:read', REGISTRATION_EPOCH)).toBe(false);
    expect(
      clientIsCurrent({ ...stored, epoch: 0 }, 'content:read keys.mint', REGISTRATION_EPOCH),
    ).toBe(false);
  });
});

describe('what a sign-in asks for', () => {
  it('asks only for scopes the server lists, and never for connectors.host', () => {
    expect(
      chooseScopes(['content:read', 'content:write', 'connectors.host', 'offline_access']),
    ).toEqual(['offline_access', 'content:read', 'content:write']);
    expect(chooseScopes(undefined)).toEqual([...WANTED_SCOPES]);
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

  it('reads a missing scope as the request that was granted', () => {
    expect(scopesGranted({}, ['content:read'])).toEqual(['content:read']);
    expect(scopesGranted({ scope: 'content:read' }, ['content:read', 'keys.mint'])).toEqual([
      'content:read',
    ]);
  });
});

describe('a refused token', () => {
  it('keeps the refusal code', () => {
    const outcome = readTokenOutcome(400, {
      error: 'invalid_client',
      error_description: 'no such client',
    });
    expect(outcome.kind).toBe('refused');
    if (outcome.kind !== 'refused') throw new Error('unreachable');
    expect(outcome.error.code).toBe('invalid_client');
    expect(outcome.error.message).toBe('The token endpoint refused the request.');
    expect(outcome.error.message).not.toContain('no such client');
    expect(afterExchangeFailure(outcome.error)).toBe('discard-client-then-reauthenticate');
  });

  it('reads a nested code, and a body that is not JSON', () => {
    const nested = readTokenOutcome(400, {
      error: { code: 'invalid_grant', message: 'secret-value' },
    });
    if (nested.kind !== 'refused') throw new Error('unreachable');
    expect(nested.error.code).toBe('invalid_grant');
    expect(nested.error.message).not.toContain('secret-value');
    const echoed = readTokenOutcome(400, {
      error: 'not_a_real_code',
      error_description: 'secret-value',
    });
    if (echoed.kind !== 'refused') throw new Error('unreachable');
    expect(echoed.error.code).toBe('invalid_request');
    expect(echoed.error.message).not.toContain('secret-value');
    const down = readTokenOutcome(502, 'gateway sadness');
    if (down.kind !== 'refused') throw new Error('unreachable');
    expect(down.error.code).toBe('server_error');
  });

  it('treats a success with no access token as a refusal', () => {
    expect(readTokenOutcome(200, {}).kind).toBe('refused');
    expect(
      readTokenOutcome(200, { access_token: 'at', refresh_token: 'rt', expires_in: 3600 }),
    ).toEqual({
      kind: 'tokens',
      accessToken: 'at',
      refreshToken: 'rt',
      expiresIn: 3600,
      scope: undefined,
    });
  });

  it('signs in again for a dead grant, and keeps a client the server merely failed to reach', () => {
    expect(afterRefreshFailure(new OAuthError('invalid_grant', 'expired'))).toBe('reauthenticate');
    expect(afterRefreshFailure(new OAuthError('invalid_client', 'gone'))).toBe(
      'discard-client-then-reauthenticate',
    );
    expect(afterRefreshFailure(new Error(REFRESH_STATE_MISSING))).toBe('reauthenticate');
    expect(afterRefreshFailure(new OAuthError('temporarily_unavailable', '503'))).toBe('surface');
    expect(afterExchangeFailure(new OAuthError('invalid_grant', 'bad code'))).toBe('surface');
    expect(afterAuthorizeFailure()).toBe('discard-client-then-reauthenticate');
  });
});

describe('a discovery document', () => {
  const issuer = 'https://marfa.example';
  const doc = {
    issuer,
    authorization_endpoint: `${issuer}/oauth/authorize`,
    token_endpoint: `${issuer}/oauth/token`,
    registration_endpoint: `${issuer}/oauth/register`,
    scopes_supported: ['content:read', 'connectors.host'],
  };

  it('ignores an endpoint that leaves HTTPS, and a document for another issuer', () => {
    const downgraded = interpretDiscovery(
      { ...doc, token_endpoint: 'http://marfa.example/oauth/token' },
      issuer,
    );
    expect(downgraded.tokenEndpoint).toBe(`${issuer}/oauth/token`);
    expect(downgraded.scopes).toEqual(['content:read']);
    const other = interpretDiscovery(
      {
        ...doc,
        issuer: 'https://evil.example',
        token_endpoint: 'https://evil.example/oauth/token',
      },
      issuer,
    );
    expect(other.fromServer).toBe(false);
    expect(other.tokenEndpoint).toBe(`${issuer}/oauth/token`);
    expect(other.scopes).toEqual([...WANTED_SCOPES]);
  });
});
