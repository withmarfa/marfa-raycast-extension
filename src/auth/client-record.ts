/**
 * Whether a stored registration can still carry this sign-in.
 * Pure: Raycast's LocalStorage is read elsewhere.
 */

export interface StoredClientRegistration {
  clientId: string;
  issuer: string;
  claimedScope: string;
  epoch: number;
}

/** Bump when the registered scope or the redirect changes meaning. */
export const REGISTRATION_EPOCH = 1;

export const RAYCAST_CLIENT_NAME = 'Marfa for Raycast';

function scopeSet(scope: string): string {
  return [...new Set(scope.split(/\s+/).filter(Boolean))].sort().join(' ');
}

/** A different scope or epoch registers again. Epoch 0 is a record from before this. */
export function clientIsCurrent(
  stored: StoredClientRegistration,
  scope: string,
  epoch: number,
): boolean {
  return stored.epoch === epoch && scopeSet(stored.claimedScope) === scopeSet(scope);
}
