/**
 * What a refused token endpoint costs. A dead client has to be forgotten or
 * the next sign-in presents the same id and the authorize page never comes
 * back to Raycast. A dead grant signs in again with the client it has.
 */

export type RecoveryAction = 'reauthenticate' | 'discard-client-then-reauthenticate' | 'surface';

/** Thrown when a refresh has no issuer or client id stored beside it. */
export const REFRESH_STATE_MISSING = 'refresh_state_missing';

function codeOf(err: unknown): string | undefined {
  if (typeof err !== 'object' || err === null) return undefined;
  const code = (err as { code?: unknown }).code;
  return typeof code === 'string' ? code : undefined;
}

/** The authorize page answers an unknown client with `invalid_client` and does not redirect back. */
export function isDeadClientError(err: unknown): boolean {
  return codeOf(err) === 'invalid_client';
}

export function afterRefreshFailure(err: unknown): RecoveryAction {
  if (err instanceof Error && err.message === REFRESH_STATE_MISSING) return 'reauthenticate';
  if (isDeadClientError(err)) return 'discard-client-then-reauthenticate';
  const code = codeOf(err);
  if (code === 'invalid_grant' || code === 'token_reuse_detected') return 'reauthenticate';
  return 'surface';
}

/** One browser round trip. The caller clears a dead client and lets the next launch register. */
export function afterExchangeFailure(err: unknown): RecoveryAction {
  if (isDeadClientError(err)) return 'discard-client-then-reauthenticate';
  return 'surface';
}

/**
 * The browser closed before a code came back. A forgotten client fails on
 * that page and never reaches the token endpoint, so the registration goes
 * or the next launch presents the same id.
 */
export function afterAuthorizeFailure(): RecoveryAction {
  return 'discard-client-then-reauthenticate';
}
