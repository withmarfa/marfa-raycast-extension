import { Action, confirmAlert, Icon, popToRoot, showToast, Toast } from '@raycast/api';
import { showFailureToast } from '@raycast/utils';
import { requestConsentOnNextLaunch } from '../auth/marfa-oauth';
import { pastedApiKey } from '../auth/session-credential';

/** The title the action and any toast that offers it both use. */
export const REVIEW_WHAT_MARFA_SHARES = 'Review What Marfa Shares';

/**
 * Sign out and ask again on the next launch. The redirect has to land in
 * that launch: this command is about to close.
 */
export async function reviewWhatMarfaShares(): Promise<void> {
  if (pastedApiKey()) {
    await showToast({
      style: Toast.Style.Failure,
      title: 'Marfa is using an API key',
      message: 'Clear the API Key preference to sign in, or edit the key to change what it can do.',
    });
    return;
  }

  const confirmed = await confirmAlert({
    title: REVIEW_WHAT_MARFA_SHARES,
    message:
      'Marfa signs out and opens the consent screen the next time you run one of its commands, so you can change what Raycast can reach.',
    primaryAction: { title: 'Continue' },
  });
  if (!confirmed) return;

  try {
    await requestConsentOnNextLaunch();
  } catch (error) {
    await showFailureToast(error, { title: 'Could not sign out' });
    return;
  }

  await showToast({
    style: Toast.Style.Success,
    title: 'Signed out of Marfa',
    message: 'Run a Marfa command to choose what it can reach.',
  });
  await popToRoot();
}

export function ReauthorizeAction() {
  return (
    <Action
      title={REVIEW_WHAT_MARFA_SHARES}
      icon={Icon.Key}
      shortcut={{ modifiers: ['cmd', 'shift'], key: 'p' }}
      onAction={() => void reviewWhatMarfaShares()}
    />
  );
}
