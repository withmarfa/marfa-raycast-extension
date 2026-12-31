import {
  Action,
  ActionPanel,
  Alert,
  Color,
  confirmAlert,
  Icon,
  Keyboard,
  List,
  openExtensionPreferences,
  showToast,
  Toast,
} from '@raycast/api';
import { usePromise } from '@raycast/utils';
import { signedInScope } from './auth/marfa-oauth';
import { pastedApiKey } from './auth/session-credential';
import { withMarfaAccessToken } from './auth/with-marfa-access-token';
import { KeyDetail } from './components/KeyDetail';
import { CreateKeyForm, EditKeyForm, showKeyRefusal } from './components/KeyForms';
import { FailureEmptyView } from './components/FailureEmptyView';
import { ReauthorizeAction } from './components/ReauthorizeAction';
import { formatRelative } from './dates';
import { showFailure } from './feedback';
import { readCaller } from './key-caller';
import { cannotManageWords, isOwnKey, keysScreen, keySummary } from './keys';
import { type ApiKey, currentKey, listKeys, revokeKey } from './marfa';

const MINT_COMMAND =
  "marfa keys create --label raycast --source raycast-keys --type-permission '*=write' --metadata-permission '*=write' --edge-permission '*=write' --permission keys.mint --permission keys.manage";

const FILTER_PLACEHOLDER = 'Filter keys by label or source';

function ManageKeys() {
  const self = usePromise(
    () => readCaller(Boolean(pastedApiKey()), { currentKey, grantedScope: signedInScope }),
    [],
    { onError: () => undefined },
  );
  const caller = self.data;
  const keys = usePromise(listKeys, [], {
    execute: caller !== undefined && keysScreen(caller) === 'list',
    onError: () => undefined,
  });

  if (self.error) {
    return (
      <List>
        <FailureEmptyView error={self.error} onRetry={self.revalidate} />
      </List>
    );
  }
  if (!caller) {
    return (
      <List isLoading={self.isLoading} searchBarPlaceholder={FILTER_PLACEHOLDER}>
        <List.EmptyView icon={Icon.CircleProgress} title="Loading" />
      </List>
    );
  }
  if (keysScreen(caller, keys.error) === 'cannot-manage') {
    return (
      <List>
        <List.EmptyView
          icon={{ source: Icon.Lock, tintColor: Color.Yellow }}
          {...cannotManageWords(caller)}
          actions={
            <ActionPanel>
              {caller.kind === 'sign-in' && <ReauthorizeAction />}
              <Action.CopyToClipboard title="Copy the Mint Command" content={MINT_COMMAND} />
              <Action
                title="Open Extension Preferences"
                icon={Icon.Gear}
                onAction={openExtensionPreferences}
              />
            </ActionPanel>
          }
        />
      </List>
    );
  }

  const refresh = () => {
    keys.revalidate();
    self.revalidate();
  };
  const createAction = (
    <Action.Push
      title="Create Key"
      icon={Icon.Plus}
      shortcut={Keyboard.Shortcut.Common.New}
      target={<CreateKeyForm caller={caller} onCreated={refresh} />}
    />
  );

  const revoke = async (key: ApiKey): Promise<boolean> => {
    const own = isOwnKey(caller, key);
    const confirmed = await confirmAlert({
      title: `Revoke “${key.label}”?`,
      message: own
        ? 'This is the key Raycast is using. Once revoked, nothing in the extension works until another key is in its preferences.'
        : `Anything using it is refused from its next request. Items it wrote stay, stamped with ${key.source}.`,
      primaryAction: { title: 'Revoke', style: Alert.ActionStyle.Destructive },
    });
    if (!confirmed) return false;
    try {
      await revokeKey(key.id);
      if (own) {
        // Nothing can be read with it now: reading this key again puts the refused-key screen up.
        self.revalidate();
        await showToast({
          style: Toast.Style.Success,
          title: 'Revoked the key Raycast was using',
          message: 'Put another key in the extension preferences.',
          primaryAction: {
            title: 'Open Extension Preferences',
            onAction: () => void openExtensionPreferences(),
          },
        });
      } else {
        await showToast({ style: Toast.Style.Success, title: 'Revoked', message: key.label });
        refresh();
      }
      return true;
    } catch (error) {
      if (caller.kind === 'sign-in') {
        await showKeyRefusal(error, 'Revoking the key', caller);
      } else {
        await showFailure(error, 'Revoking the key');
      }
      refresh();
      return false;
    }
  };

  return (
    <List isLoading={self.isLoading || keys.isLoading} searchBarPlaceholder={FILTER_PLACEHOLDER}>
      {keys.error ? (
        <FailureEmptyView error={keys.error} onRetry={refresh} />
      ) : !keys.data ? (
        <List.EmptyView icon={Icon.CircleProgress} title="Loading" />
      ) : (
        <List.EmptyView
          icon={Icon.Key}
          title="No keys"
          actions={<ActionPanel>{createAction}</ActionPanel>}
        />
      )}
      {(keys.data ?? []).map((key) => {
        const own = isOwnKey(caller, key);
        return (
          <List.Item
            key={key.id}
            icon={{
              source: Icon.Key,
              tintColor: (key.permissions ?? []).length > 0 ? Color.Orange : Color.SecondaryText,
            }}
            title={key.label}
            subtitle={key.source}
            keywords={[key.source, ...(key.sources ?? [])]}
            accessories={[
              ...(own ? [{ tag: { value: 'This key', color: Color.Green } }] : []),
              { tag: keySummary(key) },
              {
                text: formatRelative(key.last_used_at),
                tooltip: key.last_used_at ? 'Last used' : 'Never used',
              },
            ]}
            actions={
              <ActionPanel title={key.label}>
                <Action.Push
                  title="Show Key"
                  icon={Icon.Eye}
                  target={
                    <KeyDetail
                      apiKey={key}
                      caller={caller}
                      own={own}
                      onChanged={refresh}
                      onRevoke={() => revoke(key)}
                    />
                  }
                />
                <Action.Push
                  title="Edit Key"
                  icon={Icon.Pencil}
                  shortcut={Keyboard.Shortcut.Common.Edit}
                  target={<EditKeyForm apiKey={key} caller={caller} onSaved={refresh} />}
                />
                {createAction}
                <ActionPanel.Section>
                  <Action.CopyToClipboard
                    title="Copy Key ID"
                    content={key.id}
                    shortcut={{ modifiers: ['cmd', 'shift'], key: 'i' }}
                  />
                  <Action.CopyToClipboard title="Copy Source" content={key.source} />
                  <Action
                    title="Refresh"
                    icon={Icon.ArrowClockwise}
                    shortcut={Keyboard.Shortcut.Common.Refresh}
                    onAction={refresh}
                  />
                </ActionPanel.Section>
                <ActionPanel.Section>
                  <Action
                    title="Revoke Key"
                    icon={Icon.Trash}
                    style={Action.Style.Destructive}
                    shortcut={Keyboard.Shortcut.Common.Remove}
                    onAction={() => void revoke(key)}
                  />
                </ActionPanel.Section>
              </ActionPanel>
            }
          />
        );
      })}
    </List>
  );
}

export default withMarfaAccessToken(ManageKeys);
