/**
 * A token endpoint's answer, as a value. The refusal code has to survive:
 * a forgotten client and an expired grant are different recoveries.
 */

export class OAuthError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'OAuthError';
    this.code = code;
  }
}

export interface TokenResponseBody {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  error?: unknown;
  error_description?: unknown;
}

export type TokenOutcome =
  | {
      kind: 'tokens';
      accessToken: string;
      refreshToken?: string;
      expiresIn?: number;
      scope?: string;
    }
  | { kind: 'refused'; error: OAuthError };

export function oauthErrorFrom(status: number, body: unknown): OAuthError {
  if (typeof body === 'object' && body !== null) {
    const record = body as { error?: unknown; error_description?: unknown };
    if (typeof record.error === 'string' && record.error) {
      const description =
        typeof record.error_description === 'string' ? record.error_description : record.error;
      return new OAuthError(record.error, description);
    }
    if (typeof record.error === 'object' && record.error !== null) {
      const nested = record.error as { code?: unknown; message?: unknown };
      if (typeof nested.code === 'string' && nested.code) {
        const message = typeof nested.message === 'string' ? nested.message : nested.code;
        return new OAuthError(nested.code, message);
      }
    }
  }
  return new OAuthError(
    status >= 500 ? 'server_error' : 'invalid_request',
    'The token endpoint refused the request.',
  );
}

/** A 2xx with no access token is a refusal. The field is the whole success. */
export function readTokenOutcome(status: number, body: unknown): TokenOutcome {
  const parsed = (typeof body === 'object' && body !== null ? body : {}) as TokenResponseBody;
  const ok = status >= 200 && status < 300;
  if (!ok || typeof parsed.access_token !== 'string' || !parsed.access_token) {
    return { kind: 'refused', error: oauthErrorFrom(status, body) };
  }
  return {
    kind: 'tokens',
    accessToken: parsed.access_token,
    refreshToken: typeof parsed.refresh_token === 'string' ? parsed.refresh_token : undefined,
    expiresIn: typeof parsed.expires_in === 'number' ? parsed.expires_in : undefined,
    scope: typeof parsed.scope === 'string' ? parsed.scope : undefined,
  };
}
