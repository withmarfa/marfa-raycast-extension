import { openExtensionPreferences, showToast, Toast } from '@raycast/api';
import { describeFailure, SETUP_KINDS } from './failure';

export async function showFailure(error: unknown, doing: string): Promise<void> {
  const failure = describeFailure(error);
  await showToast({
    style: Toast.Style.Failure,
    title: `${doing} failed`,
    message: `${failure.title}. ${failure.message}`,
    primaryAction: SETUP_KINDS.has(failure.kind)
      ? { title: 'Open Extension Preferences', onAction: () => void openExtensionPreferences() }
      : undefined,
  });
}
