/**
 * The authorization URL.
 *
 * Raycast's `authorizationRequest` mints the PKCE pair and the redirect, and
 * it cannot carry a client id that does not exist yet or `prompt=consent`.
 * The URL is built from that one request so the challenge still matches the
 * verifier exchanged afterwards.
 */
export interface AuthorizeUrlParams {
  endpoint: string;
  clientId: string;
  redirectUri: string;
  scope: string;
  codeChallenge: string;
  state: string;
  /** Both consent gates honour this ahead of a stored grant. */
  forceConsent?: boolean;
}

export function buildAuthorizeUrl(params: AuthorizeUrlParams): string {
  const url = new URL(params.endpoint);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', params.clientId);
  url.searchParams.set('redirect_uri', params.redirectUri);
  url.searchParams.set('scope', params.scope);
  url.searchParams.set('code_challenge', params.codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('state', params.state);
  if (params.forceConsent) url.searchParams.set('prompt', 'consent');
  return url.toString();
}
