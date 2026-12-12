import type { Image } from '@raycast/api';
import { typeIcon } from './appearance';
import { pastedApiKey } from './auth/session-credential';
import { buildRegistry } from './display';
import { SetupError } from './failure';
import { getOverview, itemCounts, listItems, listTypes } from './marfa';
import { INBOX_LIMIT, inboxItems, type InboxItem } from './widget-inbox';
import { statRows, type StatRow } from './widget-stats';

export type InboxRow = InboxItem & { icon: Image.ImageLike };

// A widget runs in the background, where Raycast cannot open the sign-in.
function requireApiKey(): void {
  if (!pastedApiKey()) {
    throw new SetupError('Widgets read with an API Key. Set one in the extension preferences.');
  }
}

export async function loadInbox(): Promise<InboxRow[]> {
  requireApiKey();
  const [types, page] = await Promise.all([
    listTypes(),
    listItems({ state: 'active', limit: INBOX_LIMIT }),
  ]);
  const registry = buildRegistry(types);
  return inboxItems(page.entries, registry).map((row) => ({
    ...row,
    icon: typeIcon(registry, row.typeId),
  }));
}

export async function loadStats(): Promise<StatRow[]> {
  requireApiKey();
  const [states, overview] = await Promise.all([itemCounts('state'), getOverview()]);
  return statRows(states, overview);
}
