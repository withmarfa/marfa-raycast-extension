import { pastedApiKey } from './session-credential';

/**
 * Tools are not view commands, so they do not go through `withAccessToken`.
 * A pasted key needs nothing else. Sign-in is loaded only then, because
 * constructing the OAuth client requires Raycast's runtime.
 */
export async function ensureSignedIn(): Promise<void> {
  if (pastedApiKey()) return;
  const { authorize } = await import('./marfa-oauth');
  await authorize();
}
