import { getPreferenceValues } from '@raycast/api';
import { createClient, type components, type MarfaClient } from '@withmarfa/client';
import { withScheme } from './auth/issuer';
import { pastedApiKey, signedInToken } from './auth/session-credential';
import { describeFailure, MarfaRequestError, SetupError } from './failure';
import { follow, newest, oncePerItem } from './pages';
import { countTrashBody, editRequest, emptyTrashBody } from './requests';

export type Item = components['schemas']['Item'];
export type Metadata = components['schemas']['Metadata'];
export type TypeDefinition = components['schemas']['TypeDefinition'];
export type ConflictResolution = {
  fields: string[];
  conflicted_copy_id?: string;
};

// The name and preview, which only a read that asks for `display` answers.
export type NamedItem = Item & { display: components['schemas']['ItemDisplay'] };

export interface Written {
  item: Item;
  metadata: Metadata;
}

export interface Entry extends Written {
  item: NamedItem;
}

export interface Page {
  entries: Entry[];
  cursor: string | null;
}

export type StateFilter = 'active' | 'archived' | 'trashed' | 'any';

export type SearchState = 'active' | 'archived' | 'active,archived';

export type BrowseState = SearchState | 'trashed';
export type TierFilter = 'all' | 'library' | 'feed';

let cached: { url: string; key: string; client: MarfaClient } | undefined;

function bearer(): string {
  const pasted = pastedApiKey();
  if (pasted) {
    if (!/^[\x21-\x7E]+$/.test(pasted)) {
      throw new SetupError(
        'The API Key holds a character no key has. Copy it again and paste it into the extension preferences.',
      );
    }
    return pasted;
  }
  const token = signedInToken();
  if (!token || !/^[\x21-\x7E]+$/.test(token)) {
    throw new SetupError(
      'Set an API Key in the extension preferences, or run a Marfa command to sign in.',
    );
  }
  return token;
}

export function marfa(): MarfaClient {
  const url = withScheme(getPreferenceValues<Preferences>().apiUrl);
  const key = bearer();
  if (cached?.url !== url || cached.key !== key) {
    let client: MarfaClient;
    try {
      client = createClient({ baseUrl: url, credential: key });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new SetupError(`Check the Server URL, and the API key or the sign-in. ${reason}.`);
    }
    cached = { url, key, client };
  }
  return cached.client;
}

async function answer<T>(
  call: Promise<{ data?: T; error?: unknown; response: Response }>,
): Promise<T> {
  const { data, error, response } = await call;
  if (error !== undefined || data === undefined)
    throw new MarfaRequestError(response.status, error);
  return data;
}

function unexpected(what: string): MarfaRequestError {
  return new MarfaRequestError(200, {
    error: { code: 'unexpected_shape', message: `The server answered without ${what}.` },
  });
}

function rows<T>(page: { data?: T[] }): T[] {
  if (!Array.isArray(page.data)) throw unexpected('a list of items');
  return page.data;
}

// Every call asks for metadata, so a bare row means the server changed shape.
function asWritten(row: Item | Written): Written {
  if (typeof row === 'object' && row !== null && 'item' in row && 'metadata' in row) return row;
  throw unexpected("an item's tags");
}

function named(item: Item): NamedItem {
  if (!item.display) throw unexpected("an item's name");
  return item as NamedItem;
}

function asEntry(row: Item | Written): Entry {
  const { item, ...rest } = asWritten(row);
  return { ...rest, item: named(item) };
}

export async function listItems(options: {
  type?: string;
  filter?: string;
  state: StateFilter | BrowseState;
  tier?: TierFilter;
  cursor?: string;
  limit?: number;
}): Promise<Page> {
  const page = await answer(
    marfa().GET('/items', {
      params: {
        query: {
          type: options.type,
          filter: options.filter,
          state: options.state,
          tier: options.tier ?? 'all',
          sort: 'updated_at',
          direction: 'desc',
          include: 'metadata,display',
          limit: options.limit ?? 50,
          cursor: options.cursor,
        },
      },
    }),
  );
  return { entries: rows(page).map(asEntry), cursor: page.next_cursor ?? null };
}

export async function latestItems(options: {
  type?: string;
  state: StateFilter;
  tier?: TierFilter;
  limit: number;
}): Promise<Entry[]> {
  return follow<Entry>(
    options.limit,
    async (cursor, limit) => {
      const page = await listItems({ ...options, cursor, limit });
      return { data: page.entries, next_cursor: page.cursor };
    },
    rows,
  );
}

export async function searchItems(options: {
  query: string;
  type?: string;
  filter?: string;
  state: SearchState;
  tier?: TierFilter;
  limit?: number;
}): Promise<Entry[]> {
  const found = await follow(
    options.limit ?? 50,
    (cursor, limit) =>
      answer(
        marfa().GET('/search', {
          params: {
            query: {
              q: options.query,
              type: options.type,
              filter: options.filter,
              state: options.state,
              tier: options.tier ?? 'all',
              include: 'display',
              limit,
              cursor,
            },
          },
        }),
      ),
    rows,
  );
  return oncePerItem(found.map(asEntry));
}

export async function getItem(id: string, state?: 'trashed' | 'any'): Promise<Entry> {
  return asEntry(
    await answer(
      marfa().GET('/items/{id}', {
        params: { path: { id }, query: { state, include: 'display' } },
      }),
    ),
  );
}

export type Tier = components['schemas']['Tier'];

export function captureTier(): Tier {
  return getPreferenceValues<Preferences>().defaultTier === 'feed' ? 'feed' : 'library';
}

export async function createItem(input: {
  type: string;
  properties: Record<string, unknown>;
  tags: string[];
  tier?: Tier;
  edges?: Record<string, string[]>;
}): Promise<Written> {
  const created = await answer(
    marfa().POST('/items', {
      body: {
        type: input.type,
        properties: input.properties,
        tags: input.tags,
        tier: input.tier ?? captureTier(),
        edges: input.edges,
      },
    }),
  );
  return asWritten(created);
}

export async function updateItem(input: {
  id: string;
  version: number;
  properties: Record<string, unknown>;
  mode?: 'merge' | 'replace';
  settle: boolean;
}): Promise<Written & { resolution?: ConflictResolution }> {
  const request = editRequest({
    version: input.version,
    properties: input.properties,
    mode: input.mode ?? 'merge',
    settle: input.settle,
  });
  const updated = await answer(
    marfa().PATCH('/items/{id}', {
      params: { path: { id: input.id }, query: request.query },
      body: request.body,
    }),
  );
  return { ...asWritten(updated), resolution: updated.conflict_resolution };
}

export async function trashItem(id: string): Promise<void> {
  await answer(marfa().DELETE('/items/{id}', { params: { path: { id } } }));
}

export async function restoreItem(id: string): Promise<void> {
  await answer(marfa().POST('/items/{id}/restore', { params: { path: { id } } }));
}

export async function transitionItem(id: string, state: 'active' | 'archived'): Promise<void> {
  await answer(
    marfa().POST('/items/{id}/transition', { params: { path: { id } }, body: { state } }),
  );
}

export async function purgeItem(id: string, version: number): Promise<void> {
  await answer(marfa().POST('/items/{id}/purge', { params: { path: { id }, query: { version } } }));
}

export async function countTrash(): Promise<{ count: number; ids: string[] }> {
  const result = await answer(marfa().POST('/items/bulk-actions', { body: countTrashBody() }));
  if (
    !('matched' in result) ||
    typeof result.matched !== 'number' ||
    'status' in result ||
    !Array.isArray(result.ids)
  ) {
    throw unexpected('a count of the Trash with its items');
  }
  return { count: result.matched, ids: result.ids };
}

export type BulkJob = components['schemas']['BulkActionJob'];

export async function emptyTrash(confirmedIds: readonly string[]): Promise<BulkJob> {
  const job = await answer(
    marfa().POST('/items/bulk-actions', { body: emptyTrashBody(confirmedIds) }),
  );
  if (!('status' in job)) throw unexpected('a job for emptying the Trash');
  return job;
}

export async function trashedNow(id: string): Promise<Item | undefined> {
  try {
    return (await getItem(id, 'trashed')).item;
  } catch (error) {
    if (describeFailure(error).kind === 'gone') return undefined;
    throw error;
  }
}

export async function bulkJob(id: string): Promise<BulkJob> {
  return answer(marfa().GET('/items/bulk-actions/jobs/{id}', { params: { path: { id } } }));
}

export type Edge = components['schemas']['Edge'];

// An item's relations past this many are left out.
const MOST_EDGES = 100;

export async function listEdges(id: string): Promise<{ outbound: Edge[]; inbound: Edge[] }> {
  const read = (direction: '/items/{id}/edges' | '/items/{id}/backrefs') =>
    follow<Edge>(
      MOST_EDGES,
      (cursor, limit) =>
        answer(marfa().GET(direction, { params: { path: { id }, query: { limit, cursor } } })),
      rows,
    );
  const [outbound, inbound] = await Promise.all([
    read('/items/{id}/edges'),
    read('/items/{id}/backrefs'),
  ]);
  return { outbound, inbound };
}

export async function createEdge(edge: {
  from_id: string;
  to_id: string;
  edge_type: string;
  properties?: Record<string, unknown>;
}): Promise<void> {
  await answer(marfa().POST('/edges', { body: edge }));
}

// At most 100 ids a request. An id that does not resolve, a trashed one included, is omitted
// rather than refused (`items/bulk-get-omits`).
export async function getMany(ids: readonly string[]): Promise<NamedItem[]> {
  const items: NamedItem[] = [];
  for (let start = 0; start < ids.length; start += 100) {
    const batch = await answer(
      marfa().POST('/items/bulk-get', {
        body: { ids: ids.slice(start, start + 100), include: ['display'] },
      }),
    );
    items.push(...rows(batch).map(named));
  }
  return items;
}

export type ItemVersion = {
  id: string;
  version: number;
  properties: Record<string, unknown>;
  created_at: string;
};

/** The newest of an item's versions, as Show Versions draws the whole text of each. */
export async function listVersions(id: string): Promise<ItemVersion[]> {
  return newest<ItemVersion>(
    50,
    (cursor) =>
      answer(
        marfa().GET('/items/{id}/versions', { params: { path: { id }, query: { cursor } } }),
      ) as Promise<{ data?: ItemVersion[]; next_cursor?: string | null }>,
    rows,
  );
}

export async function downloadBlob(hash: string): Promise<ArrayBuffer> {
  return answer(
    marfa().GET('/blobs/{hash}', { params: { path: { hash } }, parseAs: 'arrayBuffer' }),
  ) as Promise<ArrayBuffer>;
}

export async function addTags(id: string, tags: string[]): Promise<void> {
  await answer(marfa().POST('/items/{id}/tags', { params: { path: { id } }, body: { tags } }));
}

export async function removeTag(id: string, tag: string): Promise<void> {
  await answer(marfa().DELETE('/items/{id}/tags/{tag}', { params: { path: { id, tag } } }));
}

export async function listTypes(): Promise<TypeDefinition[]> {
  return rows(await answer(marfa().GET('/types')));
}

export type Overview = components['schemas']['Overview'];

// A count is absent for a state, type or source that holds nothing.
export async function itemCounts(by: 'state' | 'type' | 'source'): Promise<Record<string, number>> {
  return answer(marfa().GET('/items/stats', { params: { query: { by } } }));
}

export async function getOverview(): Promise<Overview> {
  return answer(marfa().GET('/overview'));
}

export function serverUrl(): string {
  return getPreferenceValues<Preferences>().apiUrl.trim();
}

export async function getInstance() {
  return answer(marfa().GET('/'));
}

export type ApiKey = components['schemas']['ApiKey'];

export async function currentKey(): Promise<ApiKey> {
  return answer(marfa().GET('/keys/current'));
}

export async function listKeys(): Promise<ApiKey[]> {
  return rows(await answer(marfa().GET('/keys')));
}

export type KeyBody = Omit<
  ApiKey,
  'id' | 'created_at' | 'last_used_at' | 'expires_at' | 'oauth_client_id'
>;

export async function createKey(
  body: Partial<KeyBody> & { label: string; source: string; owner_key?: boolean },
): Promise<ApiKey & { key: string }> {
  return answer(marfa().POST('/keys', { body })) as Promise<ApiKey & { key: string }>;
}

export async function updateKey(
  id: string,
  body: Partial<Omit<KeyBody, 'source'>>,
): Promise<ApiKey> {
  return answer(marfa().PATCH('/keys/{id}', { params: { path: { id } }, body }));
}

export async function revokeKey(id: string): Promise<void> {
  await answer(marfa().DELETE('/keys/{id}', { params: { path: { id } } }));
}

export async function uploadBlob(bytes: Blob): Promise<{ hash: string; mime_type: string }> {
  return answer(marfa().POST('/blobs', { body: bytes, headers: { 'Content-Type': bytes.type } }));
}
