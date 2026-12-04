import { withAccessToken } from '@raycast/utils';
import { authorize, pkceClient } from './marfa-oauth';
import { pastedApiKey, rememberSignedIn } from './session-credential';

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
