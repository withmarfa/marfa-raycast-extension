import { Action, ActionPanel, Icon, Keyboard, List, openExtensionPreferences } from '@raycast/api';
import { describeFailure, SETUP_KINDS } from '../failure';

export function FailureEmptyView({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const failure = describeFailure(error);
  const setup = SETUP_KINDS.has(failure.kind);
  return (
    <List.EmptyView
      icon={failure.kind === 'contract' ? Icon.Warning : setup ? Icon.Plug : Icon.XMarkCircle}
      title={failure.title}
      description={failure.message}
      actions={
        <ActionPanel>
          {setup && (
            <Action
              title="Open Extension Preferences"
              icon={Icon.Gear}
              onAction={openExtensionPreferences}
            />
          )}
          <Action
            title="Try Again"
            icon={Icon.ArrowClockwise}
            shortcut={Keyboard.Shortcut.Common.Refresh}
            onAction={onRetry}
          />
        </ActionPanel>
      }
    />
  );
}
