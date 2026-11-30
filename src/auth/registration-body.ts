/**
 * Dynamic client registration.
 *
 * A registration that names no scope is stored for the owner's content and
 * edges only. The authorize request then cannot grow past that ceiling, so
 * the scope here is the same set the sign-in asks for.
 */
export interface RegistrationBodyParams {
  clientName: string;
  redirectUri: string;
  /** Space-delimited. Consent still decides; this is only the ceiling. */
  scope: string;
}

export function buildRegistrationBody(params: RegistrationBodyParams): Record<string, unknown> {
  return {
    client_name: params.clientName,
    redirect_uris: [params.redirectUri],
    grant_types: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_method: 'none',
    scope: params.scope,
  };
}
