export interface RegistrationBodyParams {
  clientName: string;
  redirectUri: string;
  /** Space-delimited. Without one the server registers data scopes only, a ceiling the sign-in cannot exceed. */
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
