export interface PageOf<T> {
  data?: T[];
  next_cursor?: string | null;
}

// A page can be short, or empty, with more after it, as the server also ends one at 4 MiB
// (Marfa 0.0.180), so only a null cursor ends a list.
export async function follow<T>(
  most: number,
  read: (cursor: string | undefined, left: number) => Promise<PageOf<T>>,
  rows: (page: PageOf<T>) => T[],
): Promise<T[]> {
  const found: T[] = [];
  let cursor: string | undefined;
  do {
    const page = await read(cursor, most - found.length);
    found.push(...rows(page));
    cursor = page.next_cursor ?? undefined;
  } while (cursor !== undefined && found.length < most);
  return found.slice(0, most);
}

/** The last `most` rows of a list that only reads oldest first, held without the rest. */
export async function newest<T>(
  most: number,
  read: (cursor: string | undefined) => Promise<PageOf<T>>,
  rows: (page: PageOf<T>) => T[],
): Promise<T[]> {
  let kept: T[] = [];
  let cursor: string | undefined;
  do {
    const page = await read(cursor);
    kept = [...kept, ...rows(page)].slice(-most);
    cursor = page.next_cursor ?? undefined;
  } while (cursor !== undefined);
  return kept;
}

/** The first result of each item: a search also answers a table once for each of its rows that match. */
export function oncePerItem<E extends { item: { id: string } }>(entries: E[]): E[] {
  const seen = new Set<string>();
  return entries.filter(({ item }) => !seen.has(item.id) && seen.add(item.id));
}
