// The consent round trip must run inside the command Raycast is waiting on: an action that
// awaits it is popped, and the redirect comes back to a worker that has gone.
import { LocalStorage } from '@raycast/api';
import { normalizeServerUrl } from './issuer';

export function forceConsentStorageKey(issuer: string): string {
  return `marfa.force_consent:${normalizeServerUrl(issuer)}`;
}

export async function armConsentOnNextLaunch(issuer: string): Promise<void> {
  await LocalStorage.setItem(forceConsentStorageKey(issuer), true);
}

export async function consentIsOwed(issuer: string): Promise<boolean> {
  return Boolean(await LocalStorage.getItem<boolean>(forceConsentStorageKey(issuer)));
}

// Cleared only after the exchange, so backing out of the consent screen keeps it owed.
export async function spendOnCompletedExchange<T>(
  issuer: string,
  exchange: () => Promise<T>,
): Promise<T> {
  const result = await exchange();
  await LocalStorage.removeItem(forceConsentStorageKey(issuer));
  return result;
}
