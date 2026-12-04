import { pastedApiKey } from './session-credential';

// Sign-in is imported only when needed: constructing the OAuth client requires Raycast's runtime.
export async function ensureSignedIn(): Promise<void> {
  if (pastedApiKey()) return;
  const { authorize } = await import('./marfa-oauth');
  await authorize();
}
