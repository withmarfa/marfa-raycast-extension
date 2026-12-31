import {
  Action,
  ActionPanel,
  Alert,
  confirmAlert,
  Icon,
  Keyboard,
  List,
  showToast,
  Toast,
} from '@raycast/api';
import { useCachedPromise, useCachedState } from '@raycast/utils';
import { setTimeout as sleep } from 'node:timers/promises';
import { useEffect, useState } from 'react';
import { withMarfaAccessToken } from './auth/with-marfa-access-token';
import { describeJob, followJob, TRASH_CHANGED } from './bulk-job';
import { EntryListItem } from './components/EntryListItem';
import { FailureEmptyView } from './components/FailureEmptyView';
import { groupByDay } from './dates';
import { describeFailure } from './failure';
import { showFailure } from './feedback';
import { exactTypeFilter } from './type-filter';
import {
  bulkJob,
  countTrash,
  emptyTrash,
  type Entry,
  listItems,
  searchItems,
  type BrowseState,
  type TierFilter,
} from './marfa';
import { sameIds } from './requests';
import { useRegistry } from './use-registry';

const STATES: Array<{ value: BrowseState; title: string }> = [
  { value: 'active', title: 'Active' },
  { value: 'archived', title: 'Archived' },
  { value: 'active,archived', title: 'All Except Trash' },
  { value: 'trashed', title: 'Trash' },
];

const TIERS: Array<{ value: TierFilter; title: string }> = [
  { value: 'all', title: 'All Tiers' },
  { value: 'library', title: 'Library' },
  { value: 'feed', title: 'Feed' },
];

const ALL_TYPES = '';

// Part of each cache key: Raycast keeps cached rows across an update of the extension, so a change to
// what a row holds needs a new name here.
const ROW_SHAPE = 'display';

function Browse() {
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string>();
  const [type, setType] = useCachedState('browse-type', ALL_TYPES);
  const [state, setState] = useState<BrowseState>('active');
  const [tier, setTier] = useCachedState<TierFilter>('browse-tier', 'all');
  const [showingDetail, setShowingDetail] = useCachedState('browse-show-detail', true);

  // Silent on failure: whatever stops the registry stops the listing too, which says so.
  const types = useRegistry();
  const registry = types.registry;

  // The server's search never matches the Trash (the contract's `GET /search` statements), so
  // there typed text filters the loaded rows instead.
  const searching = query !== '' && state !== 'trashed';

  const listing = useCachedPromise(
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- only the cache key needs it
    (typeFilter: string, stateFilter: BrowseState, tierFilter: TierFilter, _shape: string) =>
      async (options: { cursor?: string }) => {
        const page = await listItems({
          type: typeFilter || undefined,
          filter: exactTypeFilter(typeFilter),
          state: stateFilter,
          tier: tierFilter,
          cursor: options.cursor,
        });
        return {
          data: page.entries,
          hasMore: page.cursor !== null,
          cursor: page.cursor ?? undefined,
        };
      },
    [type, state, tier, ROW_SHAPE],
    { execute: !searching, keepPreviousData: true, onError: () => undefined },
  );

  const search = useCachedPromise(
    (
      q: string,
      typeFilter: string,
      stateFilter: BrowseState,
      tierFilter: TierFilter,
      // eslint-disable-next-line @typescript-eslint/no-unused-vars -- only the cache key needs it
      _shape: string,
    ) =>
      stateFilter === 'trashed'
        ? Promise.resolve([])
        : searchItems({
            query: q,
            type: typeFilter || undefined,
            filter: exactTypeFilter(typeFilter),
            state: stateFilter,
            tier: tierFilter,
          }),
    [query, type, state, tier, ROW_SHAPE],
    { execute: searching, keepPreviousData: true, onError: () => undefined },
  );

  const active = searching ? search : listing;
  const entries = active.data ?? [];
  const hasEntries = entries.length > 0;
  useEffect(() => {
    if (active.error && hasEntries) void showFailure(active.error, 'Refreshing');
  }, [active.error]);

  const refresh = () => {
    active.revalidate();
    types.revalidate();
  };

  async function emptyTheTrash() {
    let counted: { count: number; ids: string[] };
    try {
      counted = await countTrash();
    } catch (error) {
      await showFailure(error, 'Counting the Trash');
      return;
    }
    const { count } = counted;
    if (count === 0) {
      await showToast({ style: Toast.Style.Success, title: 'Nothing in the Trash to delete' });
      refresh();
      return;
    }
    const confirmed = await confirmAlert({
      title: 'Empty the Trash?',
      message: `${count === 1 ? 'The 1 item' : `All ${String(count)} items`} in the Trash that this key may delete, in every app and not only those listed here, will be deleted for good. This cannot be undone.`,
      primaryAction: { title: 'Empty Trash', style: Alert.ActionStyle.Destructive },
    });
    if (!confirmed) return;
    const toast = await showToast({ style: Toast.Style.Animated, title: 'Emptying the Trash' });
    let started;
    try {
      // Stop before sending if the Trash is not what was confirmed. A change after this count is
      // held off by the ids the purge names, and reported from the job.
      const now = await countTrash();
      if (!sameIds(now.ids, counted.ids)) {
        toast.style = Toast.Style.Failure;
        toast.title = TRASH_CHANGED.title;
        toast.message = TRASH_CHANGED.message;
        refresh();
        return;
      }
      started = await emptyTrash(counted.ids);
    } catch (error) {
      await toast.hide();
      await showFailure(error, 'Emptying the Trash');
      return;
    }
    try {
      const result = describeJob(await followJob(started, bulkJob, (ms) => sleep(ms)), count);
      toast.style = result.ok ? Toast.Style.Success : Toast.Style.Failure;
      toast.title = result.title;
      // A narrower key purges only the types it may write; say what it left.
      const left = (await listItems({ state: 'trashed', limit: 1 })).entries.length > 0;
      toast.message = left
        ? `${result.message}; what this key may not delete stays in the Trash`
        : result.message;
    } catch (error) {
      // The job was started and runs on without Raycast; only following it failed.
      toast.style = Toast.Style.Failure;
      toast.title = 'The server is emptying the Trash';
      toast.message = `Raycast lost track of it: ${describeFailure(error).message}`;
    }
    refresh();
  }

  const listActions = (
    <ActionPanel.Section title="List">
      <Action
        title="Refresh"
        icon={Icon.ArrowClockwise}
        shortcut={Keyboard.Shortcut.Common.Refresh}
        onAction={refresh}
      />
      <Action
        title={showingDetail ? 'Hide Details' : 'Show Details'}
        icon={Icon.Sidebar}
        shortcut={{ modifiers: ['cmd', 'shift'], key: 'd' }}
        onAction={() => setShowingDetail(!showingDetail)}
      />
      <ActionPanel.Submenu
        title="Show State"
        icon={Icon.Filter}
        shortcut={{ modifiers: ['cmd', 'shift'], key: 'f' }}
      >
        {STATES.map((option) => (
          <Action
            key={option.value}
            title={option.title}
            icon={option.value === state ? Icon.Checkmark : undefined}
            onAction={() => setState(option.value)}
          />
        ))}
      </ActionPanel.Submenu>
      <ActionPanel.Submenu
        title="Show Tier"
        icon={Icon.Layers}
        shortcut={{ modifiers: ['cmd', 'shift'], key: 'l' }}
      >
        {TIERS.map((option) => (
          <Action
            key={option.value}
            title={option.title}
            icon={option.value === tier ? Icon.Checkmark : undefined}
            onAction={() => setTier(option.value)}
          />
        ))}
      </ActionPanel.Submenu>
      {state === 'trashed' && (
        <Action
          title="Empty Trash"
          icon={Icon.Trash}
          style={Action.Style.Destructive}
          shortcut={Keyboard.Shortcut.Common.RemoveAll}
          onAction={emptyTheTrash}
        />
      )}
    </ActionPanel.Section>
  );

  const stateTitle = STATES.find((option) => option.value === state)?.title ?? state;
  const tierTitle = TIERS.find((option) => option.value === tier)?.title ?? tier;
  const filterTitle = [
    state === 'active' ? undefined : stateTitle,
    tier === 'all' ? undefined : tierTitle,
  ]
    .filter(Boolean)
    .join(', ');
  const answered = active.data !== undefined || active.error !== undefined;

  const row = (entry: Entry) => (
    <EntryListItem
      key={entry.item.id}
      entry={entry}
      registry={registry}
      showingDetail={showingDetail}
      selected={entry.item.id === (selectedId ?? entries[0]?.item.id)}
      onChanged={active.revalidate}
      listActions={listActions}
    />
  );

  return (
    <List
      isLoading={active.isLoading || !answered}
      filtering={state === 'trashed'}
      throttle
      onSelectionChange={(id) => setSelectedId(id ?? undefined)}
      onSearchTextChange={(text) => setQuery(text.trim())}
      searchBarPlaceholder={filterTitle ? `Search ${filterTitle}` : 'Search'}
      navigationTitle={filterTitle || undefined}
      pagination={searching ? undefined : listing.pagination}
      isShowingDetail={showingDetail && entries.length > 0}
      searchBarAccessory={
        <List.Dropdown tooltip="Type" value={type} onChange={setType}>
          <List.Dropdown.Item title="All Types" value={ALL_TYPES} />
          <List.Dropdown.Section>
            {registry.filterable().map((definition) => (
              <List.Dropdown.Item
                key={definition.id}
                title={registry.label(definition.id)}
                value={definition.id}
              />
            ))}
          </List.Dropdown.Section>
        </List.Dropdown>
      }
    >
      {active.error && entries.length === 0 ? (
        <FailureEmptyView error={active.error} onRetry={refresh} />
      ) : !answered ? (
        <List.EmptyView icon={Icon.CircleProgress} title="Loading" />
      ) : entries.length === 0 ? (
        <List.EmptyView
          title={
            query
              ? `Nothing matches "${query}"`
              : state === 'trashed'
                ? 'Trash is empty'
                : 'Nothing here yet'
          }
          actions={<ActionPanel>{listActions}</ActionPanel>}
        />
      ) : searching ? (
        // Relevance order, which day headings would scatter.
        entries.map(row)
      ) : (
        groupByDay(entries, (entry) => entry.item.updated_at).map(([day, rows]) => (
          <List.Section key={day} title={day}>
            {rows.map(row)}
          </List.Section>
        ))
      )}
    </List>
  );
}

export default withMarfaAccessToken(Browse);
