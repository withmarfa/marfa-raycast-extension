import type { TypeDefinition } from './marfa';

export type FieldType =
  | 'string'
  | 'number'
  | 'integer'
  | 'boolean'
  | 'url'
  | 'email'
  | 'datetime'
  | 'date'
  | 'enum'
  | 'array'
  | 'object'
  | 'thumbnail';

export interface FieldDefinition {
  type: string;
  description?: string;
  required?: boolean;
  enum_values?: string[];
  items_type?: string;
  format?: string;
  searchable?: boolean;
  maxLength?: number;
  maxItems?: number;
}

// Names the server refuses on a type field (`400 property_shadows_field`, contract `types`).
export const RESERVED_ITEM_FIELDS: ReadonlySet<string> = new Set([
  'id',
  'type',
  'state',
  'tier',
  'properties',
  'created_at',
  'updated_at',
  'occurred_at',
  'source',
  'source_id',
  'version',
  'schema_version',
  'app_url',
  'web_url',
  'capture_latitude',
  'capture_longitude',
  'read_only',
  'last_activity_at',
  'trashed_at',
  'restored_at',
  'trashed_by_cascade',
  'trashed_with',
]);

const MAX_RESOLUTION_DEPTH = 100;

function readField(raw: unknown): FieldDefinition | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const field = raw as Record<string, unknown>;
  if (typeof field.type !== 'string') return undefined;
  const strings = (value: unknown) =>
    Array.isArray(value) && value.every((entry) => typeof entry === 'string')
      ? (value as string[])
      : undefined;
  const text = (value: unknown) => (typeof value === 'string' ? value : undefined);
  const count = (value: unknown) => (typeof value === 'number' ? value : undefined);
  return {
    type: field.type,
    description: text(field.description),
    required: field.required === true,
    enum_values: strings(field.enum_values),
    items_type: text(field.items_type),
    format: text(field.format),
    searchable: typeof field.searchable === 'boolean' ? field.searchable : undefined,
    maxLength: count(field.maxLength),
    maxItems: count(field.maxItems),
  };
}

export function declaredFields(type: TypeDefinition): Record<string, FieldDefinition> {
  const fields: Record<string, FieldDefinition> = {};
  for (const [name, raw] of Object.entries(type.fields ?? {})) {
    const field = readField(raw);
    if (field) fields[name] = field;
  }
  return fields;
}

// A repeat ends a cycle; the depth cap ends a pathological chain.
export function ancestry(types: readonly TypeDefinition[], typeId: string): TypeDefinition[] {
  const byId = new Map(types.map((type) => [type.id, type]));
  const chain: TypeDefinition[] = [];
  const seen = new Set<string>();
  let current = byId.get(typeId);
  while (current && !seen.has(current.id) && chain.length < MAX_RESOLUTION_DEPTH) {
    seen.add(current.id);
    chain.push(current);
    current = current.parent ? byId.get(current.parent) : undefined;
  }
  return chain.reverse();
}

export function resolveSchemaFields(
  types: readonly TypeDefinition[] | undefined,
  typeId: string,
): Record<string, FieldDefinition> {
  if (!types) return {};
  return Object.assign({}, ...ancestry(types, typeId).map(declaredFields)) as Record<
    string,
    FieldDefinition
  >;
}

export function requiredFieldNames(
  types: readonly TypeDefinition[] | undefined,
  typeId: string,
): Set<string> {
  return new Set(
    Object.entries(resolveSchemaFields(types, typeId))
      .filter(([, field]) => field.required)
      .map(([name]) => name),
  );
}

export type Namespace = 'core' | 'system' | 'app' | 'user' | 'marfa' | 'common' | 'publisher';

export function namespaceOf(typeId: string): Namespace {
  const root = typeId.split('.')[0];
  switch (root) {
    case 'core':
    case 'system':
    case 'app':
    case 'user':
    case 'marfa':
    case 'common':
      return root;
    default:
      return 'publisher';
  }
}

export function namespaceLabel(namespace: Namespace): string {
  return namespace === 'common' ? 'shared' : namespace;
}

export function isValidTimeZone(value: string): boolean {
  if (value === 'UTC') return true;
  if (!/^[A-Z][A-Za-z0-9_+-]*(\/[A-Z][A-Za-z0-9_+-]*)*$/.test(value)) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export function isValidUrl(value: string): boolean {
  try {
    new URL(value);
    return true;
  } catch {
    return false;
  }
}

// Loose by design: a shape check only.
export function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

const INITIALISMS = new Set([
  'api',
  'css',
  'guid',
  'html',
  'http',
  'https',
  'id',
  'isbn',
  'isrc',
  'json',
  'md5',
  'mime',
  'rss',
  'sha256',
  'sku',
  'sql',
  'uri',
  'url',
  'utc',
  'uuid',
  'xml',
]);

export function toTitleCase(key: string): string {
  const words = key.split('_').filter(Boolean);
  if (words.length === 0) return key;
  return words
    .map((word, index) => {
      const lower = word.toLowerCase();
      if (INITIALISMS.has(lower)) return lower.toUpperCase();
      return index === 0 ? lower.charAt(0).toUpperCase() + lower.slice(1) : lower;
    })
    .join(' ');
}
