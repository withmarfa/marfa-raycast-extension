export interface AuthorizeUrlParams {
  endpoint: string;
  clientId: string;
  redirectUri: string;
  scope: string;
  codeChallenge: string;
  state: string;
  // Both server consent gates honour `prompt=consent` ahead of a stored grant.
  forceConsent?: boolean;
}

// Not Raycast's own URL: it carries the placeholder client id, and the real one is registered
// after the request. The challenge still comes from that one request, so it matches the verifier.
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
