import { type Caller, GRANTABLE_PERMISSIONS, type KeyReach, type Permission } from './keys';
import type { ApiKey } from './marfa';

type Verb = 'read' | 'write';
type Entries = Record<string, string>;

const METADATA_PARTS = ['types', 'edge_types'];
const PROFILE_PARTS = ['name', 'username', 'email', 'avatar'];
// Marfa keeps these for permissions, so `keys.note:read` names no type.
const PERMISSION_ROOTS = new Set([
  'space',
  ...GRANTABLE_PERMISSIONS.map(({ name }) => name.split('.')[0]),
]);
const NAMED_PATTERN = /^[a-z][a-z0-9_-]*(\.[a-z][a-z0-9_-]*)*(\.\*|\.[a-z][a-z0-9_-]*)$/;
const EDGE_PATTERN = /^(\*|[a-z][a-z0-9_-]*(\.[a-z0-9_-]+)*(\.\*)?)$/;
const EXTENSION_NAMESPACE = /^(\*|[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)*)$/;

function raise(entries: Entries, name: string, verb: Verb) {
  if (entries[name] !== 'write') entries[name] = verb;
}

// The maps Marfa gives a sign-in (0.0.190, `to_grants` in `oauth/scope.rs`). An app's content scopes
// stop short of the roots marked `none`, and a new key that leaves those entries out is refused.
export function reachOfScopes(scope: string): KeyReach | undefined {
  const granted = scope.split(/\s+/).filter(Boolean);
  if (granted.length === 0) return undefined;

  const types: Entries = {};
  const metadata: Entries = {};
  const edges: Entries = {};
  const extensions: Entries = {};
  const profile: Entries = {};

  const widest = (name: string) =>
    (['write', 'read'] as const).find((verb) => granted.includes(`${name}:${verb}`));
  const content = widest('content');
  const all = widest('*');
  if (content) {
    types['*'] = content;
    types['system.*'] = types['marfa.*'] = all ?? 'none';
  }
  if (content || all) types['app.*'] = 'none';

  for (const literal of granted) {
    const parsed = /^([^:]+):(read|write)$/.exec(literal);
    if (!parsed) continue;
    const name = parsed[1];
    const verb = parsed[2] as Verb;
    const [root] = name.split('.', 1);
    const rest = name.slice(root.length + 1);
    if (name === '*') raise(types, '*', verb);
    else if (name === 'metadata') raise(metadata, '*', verb);
    else if (name === 'profile') raise(profile, '*', verb);
    else if (root === 'metadata') {
      if (METADATA_PARTS.includes(rest)) raise(metadata, rest, verb);
    } else if (root === 'profile') {
      if (PROFILE_PARTS.includes(rest)) raise(profile, rest, verb);
    } else if (root === 'edge') {
      if (EDGE_PATTERN.test(rest)) raise(edges, rest, verb);
    } else if (root === 'extension') {
      if (EXTENSION_NAMESPACE.test(rest)) raise(extensions, rest, verb);
    } else if (root !== 'content' && !PERMISSION_ROOTS.has(root) && NAMED_PATTERN.test(name)) {
      raise(types, name, verb);
    }
  }

  return {
    type_permissions: types,
    metadata_permissions: metadata,
    edge_permissions: edges,
    extension_permissions: extensions,
    profile_permissions: profile,
    permissions: GRANTABLE_PERMISSIONS.map(({ name }): Permission => name).filter((name) =>
      granted.includes(name),
    ),
  };
}

export async function readCaller(
  pasted: boolean,
  reads: { currentKey: () => Promise<ApiKey>; grantedScope: () => Promise<string> },
): Promise<Caller> {
  if (pasted) return { kind: 'key', apiKey: await reads.currentKey() };
  return { kind: 'sign-in', reach: reachOfScopes(await reads.grantedScope()) };
}
