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
import { describeFailure } from '../failure';
import { loadStats } from '../widget-data';

function openBrowse() {
  return launchCommand({ name: 'browse', type: LaunchType.UserInitiated });
}

function browseActions() {
  return (
    <ActionPanel>
      <Action title="Open Browse" icon={Icon.List} onAction={openBrowse} />
    </ActionPanel>
  );
}

export default function InstanceStats() {
  const { data, isLoading, error } = useCachedPromise(loadStats, [], { onError: () => undefined });
  const failure = error ? describeFailure(error) : undefined;

  return (
    <Widget.Stats
      isLoading={isLoading}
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
            title="Check Connection"
            icon={Icon.Plug}
            onAction={() => launchCommand({ name: 'status', type: LaunchType.UserInitiated })}
          />
        </ActionPanel>
      }
    >
      {failure ? (
        <Widget.EmptyState title={failure.title} subtitle={failure.message} />
      ) : (
        <Widget.EmptyState title="Nothing to count" subtitle="The server holds no items yet" />
      )}
      {failure
        ? null
        : data?.map((row) => (
            <Widget.Stats.Item
              key={row.id}
              id={row.id}
              title={row.title}
              value={row.value}
              tooltip={row.tooltip}
              actions={browseActions()}
            />
          ))}
    </Widget.Stats>
  );
}
