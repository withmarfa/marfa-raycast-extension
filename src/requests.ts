// The server counts a `max_items` above 50,000 as 50,000 (`items/bulk-action-cap`).
export const BULK_MAX_ITEMS = 50_000;

const TRASH = { action: 'purge', confirm: 'PURGE', filter: { state: 'trashed' } } as const;

export function countTrashBody() {
  return { ...TRASH, dry_run: true, max_items: BULK_MAX_ITEMS } as const;
}

export function emptyTrashBody(confirmedIds: readonly string[]) {
  return { ...TRASH, max_items: confirmedIds.length, expected_ids: [...confirmedIds] };
}

export function editRequest(input: {
  version: number;
  properties: Record<string, unknown>;
  mode: 'merge' | 'replace';
  settle: boolean;
}) {
  return {
    query: input.settle ? ({ conflict: 'auto' } as const) : {},
    body: { version: input.version, properties: input.properties, properties_mode: input.mode },
  };
}

export function sameIds(a: readonly string[], b: readonly string[]): boolean {
  const left = new Set(a);
  return left.size === new Set(b).size && b.every((id) => left.has(id));
}
