export type RecoveryAction = 'reauthenticate' | 'discard-client-then-reauthenticate' | 'surface';

export const REFRESH_STATE_MISSING = 'refresh_state_missing';

function codeOf(err: unknown): string | undefined {
  if (typeof err !== 'object' || err === null) return undefined;
  const code = (err as { code?: unknown }).code;
  return typeof code === 'string' ? code : undefined;
}

// The server's authorize page shows an error for an unknown client instead of redirecting back,
// so a dead client must be forgotten or every sign-in repeats the same id.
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

export function afterExchangeFailure(err: unknown): RecoveryAction {
  if (isDeadClientError(err)) return 'discard-client-then-reauthenticate';
  return 'surface';
}

// A dead client fails on the authorize page and never reaches the token endpoint, so a browser
// closed before a code came back is treated as a dead client.
export function afterAuthorizeFailure(): RecoveryAction {
  return 'discard-client-then-reauthenticate';
}
