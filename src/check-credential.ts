import type { ApiKey } from './marfa';

// `GET /keys/current` refuses a signed-in app's token by design (`keys-and-oauth/current-key-app`),
// so a sign-in is checked by a read its scopes cover, and has no key to show.
export async function checkCredential(
  pasted: boolean,
  reads: { currentKey: () => Promise<ApiKey>; listTypes: () => Promise<unknown> },
): Promise<ApiKey | undefined> {
  if (pasted) return reads.currentKey();
  await reads.listTypes();
  return undefined;
}
