/**
 * The bearer the commands are using, readable while a view is on screen.
 *
 * A pasted key stays in the preferences and is read there. A sign-in stores
 * its access token here once `authorize` has it, because the client is built
 * synchronously and the OAuth token is not a preference.
 */
import { getPreferenceValues } from '@raycast/api';

let signedIn: string | undefined;

/** The API Key preference, trimmed. Empty when the person is signing in instead. */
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
