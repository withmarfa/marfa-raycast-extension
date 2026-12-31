import type { ComponentType } from 'react';
import { List } from '@raycast/api';
import { usePromise } from '@raycast/utils';
import { FailureEmptyView } from '../components/FailureEmptyView';
import { ensureSignedIn } from './ensure-signed-in';
import { pastedApiKey } from './session-credential';

// Not `withAccessToken` from `@raycast/utils` 2.3.3: once its `authorize` fails, every render calls it
// again, without end and with nothing on screen.
export function withMarfaAccessToken<T extends object>(Command: ComponentType<T>) {
  if (pastedApiKey()) return Command;
  return function SignedInCommand(props: T) {
    const { isLoading, error, revalidate } = usePromise(ensureSignedIn, [], {
      onError: () => undefined,
    });
    if (error) {
      return (
        <List isLoading={isLoading}>
          <FailureEmptyView error={error} onRetry={revalidate} />
        </List>
      );
    }
    return isLoading ? <List isLoading /> : <Command {...props} />;
  };
}
