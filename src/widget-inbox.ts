import type { Registry } from './display';
import { webUrl } from './item-view';
import type { Entry } from './marfa';

export const INBOX_LIMIT = 12;

export interface InboxItem {
  id: string;
  title: string;
  typeId: string;
  typeLabel: string;
  updatedAt: string;
  url?: string;
}

export function inboxItems(entries: readonly Entry[], registry: Registry): InboxItem[] {
  return entries.slice(0, INBOX_LIMIT).map(({ item }) => ({
    id: item.id,
    title: registry.titleOf(item),
    typeId: item.type,
    typeLabel: registry.label(item.type),
    updatedAt: item.updated_at,
    url: webUrl(item),
  }));
}
