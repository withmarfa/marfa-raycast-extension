import { faultField, MarfaRequestError } from './failure';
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

export type KeyReach = Partial<Record<MapField, Map>> & {
  permissions?: Permission[];
  sources?: string[];
};

// A sign-in has no key of its own. Its reach is `undefined` when its token answer named no scope.
export type Caller =
  { kind: 'key'; apiKey: ApiKey } | { kind: 'sign-in'; reach: KeyReach | undefined };

const holds = (caller: Caller, permission: Permission): boolean =>
  heldReach(caller).permissions?.includes(permission) === true;

export function isOwnKey(caller: Caller, key: ApiKey): boolean {
  return caller.kind === 'key' && caller.apiKey.id === key.id;
}

// Only the server knows what an unknown grant allows, so its answer to listing the keys decides.
export function keysScreen(caller: Caller, listError?: unknown): 'list' | 'cannot-manage' {
  if (caller.kind === 'key') return canManageKeys(caller.apiKey) ? 'list' : 'cannot-manage';
  const refused =
    listError instanceof MarfaRequestError &&
    listError.status === 403 &&
    refusalDetails(listError).required_scope === 'keys.mint';
  const neither =
    caller.reach !== undefined && !holds(caller, 'keys.mint') && !holds(caller, 'keys.manage');
  return refused || neither ? 'cannot-manage' : 'list';
}

export function cannotManageWords(caller: Caller): { title: string; description: string } {
  if (caller.kind === 'key') {
    return {
      title: 'This key cannot manage keys',
      description: `Manage Keys needs the keys.mint or keys.manage permission, which the API Key “${caller.apiKey.label}” holds neither of. Mint a key that holds them with the CLI and put it in the extension preferences.`,
    };
  }
  return {
    title: 'Your sign-in can’t manage keys',
    description:
      'It needs the keys.mint or keys.manage permission. Choose Review What Marfa Shares to sign in again and allow one, or put an API key that has one in the extension preferences.',
  };
}

// Marfa keeps a key made with `owner_key` when the app that made it is narrowed or disconnected, and
// refuses the field from a sign-in without `keys.manage` (0.0.190).
const makesOwnerKeys = (caller: Caller) =>
  caller.kind === 'sign-in' && holds(caller, 'keys.manage');

export function keyOwnerWords(caller: Caller): string | undefined {
  if (caller.kind === 'key') return undefined;
  return makesOwnerKeys(caller)
    ? 'You, not your Raycast sign-in. The key keeps working after you disconnect Raycast, until you revoke it.'
    : 'Your Raycast sign-in. If you reduce Raycast’s access below what this key has, Marfa revokes the key. When you disconnect Raycast, you can revoke it too. To make a key that doesn’t depend on Raycast, your sign-in needs the keys.manage permission.';
}

export function keyRequest<T extends object>(caller: Caller, named: T, reach: KeyReach) {
  return { ...named, ...reach, ...(makesOwnerKeys(caller) ? { owner_key: true } : {}) };
}

export function offeredPermissions(caller: Caller): typeof GRANTABLE_PERMISSIONS {
  if (caller.kind === 'key') return GRANTABLE_PERMISSIONS;
  return GRANTABLE_PERMISSIONS.filter(({ name }) => holds(caller, name));
}

export function claimedSourcesInfo(caller: Caller): string {
  const claims = 'Comma-separated sources a write by this key may name besides its own.';
  if (caller.kind === 'key') {
    return `${claims} This key can grant only its own source and those it claims.`;
  }
  return holds(caller, 'keys.mint') && holds(caller, 'keys.manage')
    ? claims
    : `${claims} To add one, your sign-in needs both keys.mint and keys.manage.`;
}

export type PresetId = 'everything' | 'content-write' | 'content-read';

export interface Preset {
  id: PresetId;
  title: string;
  says: string;
}

const KEY_PRESETS: readonly Preset[] = [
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

const SIGN_IN_PRESETS: readonly Preset[] = [
  {
    id: 'everything',
    title: 'Everything your sign-in holds',
    says: 'The new key gets the same maps and permissions as your sign-in.',
  },
  {
    id: 'content-write',
    title: 'Content, read and write',
    says: 'Items, their tags and their edges, as far as your sign-in reaches them. No permissions.',
  },
  {
    id: 'content-read',
    title: 'Content, read only',
    says: 'Items, their tags and their edges, read only, as far as your sign-in reaches them. No permissions.',
  },
];

export function presets(caller: Caller): readonly Preset[] {
  if (caller.kind === 'key') return KEY_PRESETS;
  return caller.reach ? SIGN_IN_PRESETS : [];
}

export function narrowToRead(map: Map): Map {
  return Object.fromEntries(
    Object.entries(map).map(([key, level]) => [key, level === 'write' ? 'read' : level]),
  );
}

// An empty reach makes the server copy the creator's whole set; naming any family takes only
// what it names (`keys-and-oauth/mint-names-families`), hence the explicit empty lists.
export function presetReach(id: PresetId, caller: Caller): KeyReach {
  if (id === 'everything') {
    return caller.kind === 'key' ? {} : { ...caller.reach, sources: [] };
  }
  const creator = heldReach(caller);
  const reach: KeyReach = { permissions: [], sources: [] };
  for (const field of CONTENT_MAPS) {
    const held: Map = creator[field] ?? {};
    reach[field] = id === 'content-read' ? narrowToRead(held) : { ...held };
  }
  return reach;
}

export function heldReach(caller: Caller): KeyReach {
  return caller.kind === 'key' ? (caller.apiKey as KeyReach) : (caller.reach ?? {});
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

function refusalDetails(error: MarfaRequestError): Record<string, unknown> {
  const body = error.body as { error?: { details?: Record<string, unknown> } } | undefined;
  return body?.error?.details ?? {};
}

export type KeyRefusalField = 'source' | 'sources' | 'permissions' | MapField;

export function keyRefusal(
  caller: Caller,
  error: unknown,
  submittedSource?: string,
): { field?: KeyRefusalField; message: string } | undefined {
  if (!(error instanceof MarfaRequestError)) return undefined;
  const details = refusalDetails(error);
  if (error.status === 409 && typeof details.source === 'string') {
    return {
      field: 'source',
      message: `${details.source} is already another key’s source; choose another`,
    };
  }
  if (error.status === 403) {
    // A refused widening names the added permission even when the caller holds it (0.0.190).
    if (details.required_scope === 'keys.mint' && !holds(caller, 'keys.mint')) {
      return {
        message:
          caller.kind === 'sign-in'
            ? 'Your sign-in needs the keys.mint permission for this. To allow it, open Status and choose Review What Marfa Shares.'
            : 'The API Key does not hold keys.mint, so it cannot manage keys',
      };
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
    for (const entry of details.errors as { path?: unknown; message?: unknown }[]) {
      const at = faultField(entry.path);
      const message = typeof entry.message === 'string' ? entry.message : error.message;
      if (at === 'source') return { field: 'source', message };
      if (at === 'sources') return { field: 'sources', message };
    }
  }
  if (error.status === 400 && /source/i.test(error.message))
    return { field: 'source', message: error.message };
  return undefined;
}
