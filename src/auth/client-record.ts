export interface StoredClientRegistration {
  clientId: string;
  issuer: string;
  claimedScope: string;
  epoch: number;
}

export const REGISTRATION_EPOCH = 1;

export const RAYCAST_CLIENT_NAME = 'Marfa for Raycast';

function scopeSet(scope: string): string {
  return [...new Set(scope.split(/\s+/).filter(Boolean))].sort().join(' ');
}

export function clientIsCurrent(
  stored: StoredClientRegistration,
  scope: string,
  epoch: number,
): boolean {
  return stored.epoch === epoch && scopeSet(stored.claimedScope) === scopeSet(scope);
}
