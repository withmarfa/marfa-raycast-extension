import { withAccessToken } from '@raycast/utils';
import { authorize, pkceClient } from './marfa-oauth';
import { pastedApiKey, rememberSignedIn } from './session-credential';

/**
 * View commands. A pasted key is the personal access token, which Raycast
 * uses instead of `authorize`. An empty key signs in.
 */
export function withMarfaAccessToken<T>(command: T): T {
  const pasted = pastedApiKey();
  return withAccessToken({
    authorize,
    client: pkceClient,
    personalAccessToken: pasted || undefined,
    onAuthorize({ token }) {
      rememberSignedIn(token);
    },
  })(command as never) as T;
}
