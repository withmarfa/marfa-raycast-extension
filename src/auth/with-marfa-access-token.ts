import { withAccessToken } from '@raycast/utils';
import { describeFailure } from '../failure';
import { authorize } from './marfa-oauth';
import { pastedApiKey } from './session-credential';

export function withMarfaAccessToken<T>(command: T): T {
  return withAccessToken({
    // Raycast shows a view command that fails to sign in only the message of what was thrown.
    authorize: () =>
      authorize().catch((error: unknown) => {
        const failure = describeFailure(error);
        throw new Error(`${failure.title}. ${failure.message}`);
      }),
    personalAccessToken: pastedApiKey() || undefined,
  })(command as never) as T;
}
