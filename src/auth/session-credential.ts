import { getPreferenceValues } from '@raycast/api';

// The client is built synchronously, and an OAuth token is not a preference, so the token is kept here.
let signedIn: string | undefined;

export function pastedApiKey(): string {
  const { apiKey } = getPreferenceValues<Preferences>();
  return typeof apiKey === 'string' ? apiKey.trim() : '';
}

export function rememberSignedIn(token: string): void {
  signedIn = token;
}

export function signedInToken(): string | undefined {
  return signedIn;
}
