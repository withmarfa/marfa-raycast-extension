import {
  Action,
  ActionPanel,
  Icon,
  launchCommand,
  LaunchType,
  openExtensionPreferences,
  Widget,
} from '@raycast/api';
import { useCachedPromise } from '@raycast/utils';
import { formatRelative } from '../dates';
import { describeFailure } from '../failure';
import { loadInbox } from '../widget-data';

function openBrowse() {
  return launchCommand({ name: 'browse', type: LaunchType.UserInitiated });
}

export default function Inbox() {
  const { data, isLoading, error } = useCachedPromise(loadInbox, [], { onError: () => undefined });
  const failure = error ? describeFailure(error) : undefined;

  return (
    <Widget.List
      isLoading={isLoading}
      layout={Widget.List.Layout.Rows}
      actions={
        <ActionPanel>
          {failure ? (
            <Action
              title="Open Extension Preferences"
              icon={Icon.Gear}
              onAction={openExtensionPreferences}
            />
          ) : null}
          <Action title="Open Browse" icon={Icon.List} onAction={openBrowse} />
          <Action
            title="Create Item"
            icon={Icon.Plus}
            onAction={() => launchCommand({ name: 'create-item', type: LaunchType.UserInitiated })}
          />
        </ActionPanel>
      }
    >
      {failure ? (
        <Widget.EmptyState title={failure.title} subtitle={failure.message} />
      ) : (
        <Widget.EmptyState title="Nothing yet" subtitle="Items you capture appear here" />
      )}
      {failure
        ? null
        : data?.map((row) => (
            <Widget.List.Item
              key={row.id}
              id={row.id}
              title={row.title}
              subtitle={row.typeLabel}
              icon={row.icon}
              accessories={[
                {
                  text: formatRelative(row.updatedAt),
                  tooltip: new Date(row.updatedAt).toLocaleString(),
                },
              ]}
              actions={
                <ActionPanel>
                  <Action title="Open in Browse" icon={Icon.List} onAction={openBrowse} />
                  {row.url ? <Action.OpenInBrowser title="Open Link" url={row.url} /> : null}
                  <Action.CopyToClipboard title="Copy Title" content={row.title} />
                </ActionPanel>
              }
            />
          ))}
    </Widget.List>
  );
}
