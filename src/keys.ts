import { MarfaRequestError } from './failure';
import type { ApiKey } from './marfa';

export type Permission = NonNullable<ApiKey['permissions']>[number];

// Total, so a permission the client's types add fails the type check here.
const PERMISSION_SAYS: Record<Permission, string> = {
  'keys.mint': 'Mint keys within its own reach, and change and revoke those',
  'keys.manage': 'List and revoke every key, and narrow any of them',
  'items.purge': 'Delete items for good, and empty the Trash',
  'schema.write': 'Register and change types',
  'webhooks.manage': 'Manage webhooks',
  'config.manage': 'Change the server’s configuration',
  'audit.read': 'Read the audit log',
  'grants.manage': 'Manage what signed-in apps are granted',
  'connectors.manage': 'Manage connector registrations and their endpoints',
  'connectors.host': 'Held only by a connector host’s own key, and reaches only that host’s doors',
  'blobs.manage': 'Manage every stored file',
  'instance.read': 'Read health, metrics and background job status',
  'instance.maintain': 'Run housekeeping and cancel background jobs',
  'backups.manage': 'List, take and adopt backups',
  'sign_ins.manage': 'List, rename and end sign-ins, and manage the owner’s passkeys',
};

export const PERMISSIONS: readonly { name: Permission; says: string }[] = (
  Object.entries(PERMISSION_SAYS) as [Permission, string][]
).map(([name, says]) => ({ name, says }));

// `connectors.host` is refused on every mint and update, whoever asks
// (`keys-and-oauth` contract, "names `connectors.host` in `permissions`").
export const GRANTABLE_PERMISSIONS: readonly { name: Permission; says: string }[] =
  PERMISSIONS.filter((permission) => permission.name !== 'connectors.host');

export function permissionsForWrite(submitted: readonly Permission[] | undefined): Permission[] {
  return (submitted ?? []).filter((name) => name !== 'connectors.host');
}

// Such a key's permissions are never sent: naming `connectors.host` is refused, and a list
// without it would take the host's permission away.
export function hostPermissionsAreFixed(held: readonly Permission[] | undefined): boolean {
  return held?.includes('connectors.host') === true;
}

export function permissionsForEdit(
  submitted: readonly Permission[] | undefined,
  held: readonly Permission[] | undefined,
): Permission[] | undefined {
  if (hostPermissionsAreFixed(held)) return undefined;
  return permissionsForWrite(submitted);
}

export type MapField =
  | 'type_permissions'
  | 'metadata_permissions'
  | 'edge_permissions'
  | 'extension_permissions'
  | 'profile_permissions';

export const MAPS: readonly {
  field: MapField;
  title: string;
  levels: readonly string[];
  example: string;
}[] = [
  {
    field: 'type_permissions',
    title: 'Types',
    levels: ['read', 'write', 'none'],
    example: 'core.note=write',
  },
  {
    field: 'metadata_permissions',
    title: 'Tags and metadata',
    levels: ['read', 'write'],
    example: 'tags=write',
  },
  {
    field: 'edge_permissions',
    title: 'Edges',
    levels: ['read', 'write'],
    example: 'references=write',
  },
  {
    field: 'extension_permissions',
    title: 'Extensions',
    levels: ['read', 'write'],
    example: 'app.cursor=read',
  },
  {
    field: 'profile_permissions',
    title: 'Profile',
    levels: ['read', 'write'],
    example: 'email=read',
  },
];

const CONTENT_MAPS: readonly MapField[] = [
  'type_permissions',
  'metadata_permissions',
  'edge_permissions',
];

type Map = Record<string, string>;

export function canManageKeys(key: ApiKey): boolean {
  const held = key.permissions ?? [];
  return held.includes('keys.mint') || held.includes('keys.manage');
}

export type PresetId = 'everything' | 'content-write' | 'content-read';

export const PRESETS: readonly { id: PresetId; title: string; says: string }[] = [
  {
    id: 'everything',
    title: 'Everything this key holds',
    says: 'The new key copies this key’s maps, permissions and claimed sources.',
  },
  {
    id: 'content-write',
    title: 'Content, read and write',
    says: 'Items, their tags and their edges, as far as this key reaches them. No permissions.',
  },
  {
    id: 'content-read',
    title: 'Content, read only',
    says: 'Items, their tags and their edges, read only, as far as this key reaches them. No permissions.',
  },
];

export function narrowToRead(map: Map): Map {
  return Object.fromEntries(
    Object.entries(map).map(([key, level]) => [key, level === 'write' ? 'read' : level]),
  );
}

export type KeyReach = Partial<Record<MapField, Map>> & {
  permissions?: Permission[];
  sources?: string[];
};

// An empty reach makes the server copy the creator's whole set; naming any family takes only
// what it names (`keys-and-oauth/mint-names-families`), hence the explicit empty lists.
export function presetReach(id: PresetId, creator: ApiKey): KeyReach {
  if (id === 'everything') return {};
  const reach: KeyReach = { permissions: [], sources: [] };
  for (const field of CONTENT_MAPS) {
    const held: Map = (creator[field] as Map | undefined) ?? {};
    reach[field] = id === 'content-read' ? narrowToRead(held) : { ...held };
  }
  return reach;
}

export function formatMap(map: Map | undefined): string {
  return Object.entries(map ?? {})
    .map(([key, level]) => `${key}=${level}`)
    .join('\n');
}

export function parseMap(
  text: string,
  levels: readonly string[],
): { map: Map } | { error: string } {
  const map: Map = {};
  for (const [index, raw] of text.split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (!line) continue;
    const where = `Line ${String(index + 1)}`;
    const at = line.lastIndexOf('=');
    if (at <= 0) return { error: `${where}: expected pattern=level` };
    const key = line.slice(0, at).trim();
    const level = line.slice(at + 1).trim();
    if (!levels.includes(level))
      return { error: `${where}: the level is one of ${levels.join(', ')}` };
    if (key in map) return { error: `${where}: ${key} is given twice` };
    map[key] = level;
  }
  return { map };
}

export function parseSources(text: string): { sources: string[] } | { error: string } {
  const sources = [
    ...new Set(
      text
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ];
  const reserved = sources.find(isReservedSource);
  if (reserved) return { error: `${reserved} is reserved to the server` };
  const long = sources.find((source) => source.length > SOURCE_MAX_LENGTH);
  if (long) return { error: `A source is at most ${String(SOURCE_MAX_LENGTH)} characters` };
  return { sources };
}

export const SOURCE_MAX_LENGTH = 200;

// The server's `RESERVED_SOURCE_PREFIXES`, matched in any case.
export function isReservedSource(source: string): boolean {
  return /^(oauth|restored|connector-host|import):/i.test(source);
}

export function mapIsEditable(map: Map | undefined, levels: readonly string[]): boolean {
  const read = parseMap(formatMap(map), levels);
  return (
    'map' in read &&
    sameMap(read.map, map ?? {}) &&
    Object.keys(map ?? {}).every((key) => key !== '' && !/\n/.test(key))
  );
}

export function reachFromForm(
  values: Record<string, unknown>,
  started: Partial<Record<MapField, string>> = {},
): { reach: KeyReach } | { errors: Partial<Record<string, string>> } {
  const errors: Partial<Record<string, string>> = {};
  const reach: KeyReach = {};
  for (const map of MAPS) {
    const text = values[map.field];
    if (typeof text !== 'string' || text === started[map.field]) continue;
    const parsed = parseMap(text, map.levels);
    if ('error' in parsed) errors[map.field] = parsed.error;
    else reach[map.field] = parsed.map;
  }
  const sources = parseSources(String(values.sources ?? ''));
  if ('error' in sources) errors.sources = sources.error;
  else reach.sources = sources.sources;
  reach.permissions = (Array.isArray(values.permissions) ? values.permissions : []) as Permission[];
  return Object.keys(errors).length > 0 ? { errors } : { reach };
}

function sameSet(a: readonly string[] | undefined, b: readonly string[] | undefined): boolean {
  const left = [...(a ?? [])].sort();
  const right = [...(b ?? [])].sort();
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function sameMap(a: Map | undefined, b: Map | undefined): boolean {
  const left = Object.entries(a ?? {});
  return (
    left.length === Object.keys(b ?? {}).length && left.every(([key, level]) => b?.[key] === level)
  );
}

// A field sent unchanged is not harmless: the server refuses a write naming a reach the writer
// lacks, and a key editing another may not hold what that key already has.
export function changedKeyFields(
  original: ApiKey,
  next: KeyReach & { label: string; default_tier: 'library' | 'feed' },
): Partial<KeyReach & { label: string; default_tier: 'library' | 'feed' }> {
  const changes: Partial<KeyReach & { label: string; default_tier: 'library' | 'feed' }> = {};
  if (next.label !== original.label) changes.label = next.label;
  if (next.default_tier !== original.default_tier) changes.default_tier = next.default_tier;
  for (const map of MAPS) {
    if (next[map.field] && !sameMap(original[map.field] as Map | undefined, next[map.field])) {
      changes[map.field] = next[map.field];
    }
  }
  if (next.permissions && !sameSet(original.permissions, next.permissions)) {
    changes.permissions = next.permissions;
  }
  if (next.sources && !sameSet(original.sources, next.sources)) changes.sources = next.sources;
  return changes;
}

export function keySummary(key: ApiKey): string {
  const permissions = key.permissions ?? [];
  const content = CONTENT_MAPS.map((field) => (key[field] as Map | undefined) ?? {});
  const granted = content.flatMap((map) => Object.values(map)).filter((level) => level !== 'none');
  const denies = content.some((map) => Object.values(map).includes('none'));
  if (
    !permissions.includes('connectors.host') &&
    permissions.length === GRANTABLE_PERMISSIONS.length &&
    !denies &&
    content.every((map) => map['*'] === 'write')
  ) {
    return 'Everything';
  }
  const reach = granted.length === 0 ? '' : granted.includes('write') ? 'Content' : 'Read only';
  if (permissions.length === 0) return reach || 'Nothing';
  const held =
    permissions.length === 1 ? permissions[0] : `${String(permissions.length)} permissions`;
  return reach ? `${reach} and ${held}` : held;
}

// `*:write` names a type, `edge.x:write` an edge.
function mapOfScope(scope: string): MapField | undefined {
  if (!scope.includes(':')) return undefined;
  if (scope.startsWith('edge')) return 'edge_permissions';
  if (scope.startsWith('metadata')) return 'metadata_permissions';
  if (scope.startsWith('profile')) return 'profile_permissions';
  if (scope.startsWith('extension')) return 'extension_permissions';
  return 'type_permissions';
}

export type KeyRefusalField = 'source' | 'sources' | 'permissions' | MapField;

export function keyRefusal(
  error: unknown,
  submittedSource?: string,
): { field?: KeyRefusalField; message: string } | undefined {
  if (!(error instanceof MarfaRequestError)) return undefined;
  const details =
    (error.body as { error?: { details?: Record<string, unknown> } } | undefined)?.error?.details ??
    {};
  if (error.status === 409 && typeof details.source === 'string') {
    return {
      field: 'source',
      message: `${details.source} is already another key’s source; choose another`,
    };
  }
  if (error.status === 403) {
    if (details.required_scope === 'keys.mint') {
      return { message: 'The API Key does not hold keys.mint, so it cannot manage keys' };
    }
    if (typeof details.required_scope === 'string') {
      const scope = details.required_scope;
      const field = PERMISSIONS.some((permission) => permission.name === scope)
        ? 'permissions'
        : mapOfScope(scope);
      return { field, message: error.message };
    }
    if (typeof details.source === 'string') {
      return {
        field: details.source === submittedSource ? 'source' : 'sources',
        message: error.message,
      };
    }
    return { message: error.message };
  }
  if (error.status === 400 && Array.isArray(details.errors)) {
    for (const entry of details.errors as {
      path?: unknown;
      field?: unknown;
      message?: unknown;
    }[]) {
      const at = String(entry.path ?? entry.field ?? '');
      const message = typeof entry.message === 'string' ? entry.message : error.message;
      if (at === 'source') return { field: 'source', message };
      if (at.startsWith('sources')) return { field: 'sources', message };
    }
  }
  if (error.status === 400 && /source/i.test(error.message))
    return { field: 'source', message: error.message };
  return undefined;
}
