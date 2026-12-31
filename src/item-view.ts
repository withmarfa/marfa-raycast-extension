import { BLOB_SUPPLIED_FIELDS } from './capture-blob';
import type { Registry } from './display';
import type { Edge, Item } from './marfa';
import { RESERVED_ITEM_FIELDS } from './schema-fields';

export function webUrl(item: Item): string | undefined {
  const url = item.properties.url;
  return typeof url === 'string' && /^https?:\/\//.test(url) ? url : undefined;
}

const CONVENTIONAL_BODY_FIELDS = ['body', 'description', 'text', 'notes'];

export function bodyFieldsToRender(bodyField: string | undefined): string[] {
  const conventional = CONVENTIONAL_BODY_FIELDS.filter((field) => field !== bodyField);
  return bodyField ? [bodyField, ...conventional] : conventional;
}

function readable(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

export function buildItemMarkdown(options: {
  item: Item;
  title: string;
  bodyField?: string;
  titleField?: string;
  titleIsBody?: boolean;
  imageUrl?: string | null;
}): string {
  const { item, title, bodyField, imageUrl } = options;
  const lines: string[] = [];
  if (imageUrl) lines.push(`![${title.replace(/[[\]]/g, '')}](${imageUrl})`, '');
  if (!options.titleIsBody) lines.push(`# ${title}`, '');
  for (const field of bodyFieldsToRender(bodyField)) {
    if (!options.titleIsBody && field === options.titleField) continue;
    const value = readable(item.properties[field]);
    if (value) lines.push(value, '');
  }
  const url = readable(item.properties.url);
  if (url && bodyField !== 'url') lines.push(`[${url}](${url})`, '');
  return lines.join('\n').trimEnd() || `_${title}_`;
}

// A version carries no `display`, so only its stored title can head it.
export function versionMarkdown(
  item: Item,
  options: { titleField?: string; bodyField?: string; isNote: boolean },
): string {
  const stored = options.isNote
    ? undefined
    : readable(item.properties[options.titleField ?? 'title']);
  return buildItemMarkdown({
    item,
    title: stored ?? 'No text',
    bodyField: options.bodyField,
    titleIsBody: stored === undefined,
  });
}

const RENDERED_KEYS = new Set(['title', 'name', 'url', ...CONVENTIONAL_BODY_FIELDS]);

const ISO_DATETIME = /^\d{4}-\d{2}-\d{2}T/;

export type SidebarEntry =
  | { kind: 'datetime'; key: string; value: string }
  | { kind: 'url'; key: string; value: string }
  | { kind: 'boolean'; key: string; value: boolean }
  | { kind: 'number'; key: string; value: number }
  | { kind: 'string'; key: string; value: string }
  | { kind: 'list'; key: string; value: string }
  | { kind: 'complex'; key: string; value: unknown };

function isScalar(value: unknown): value is string | number | boolean {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';
}

export function classifyProperty(key: string, value: unknown): SidebarEntry | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'string') {
    if (value.startsWith('data:')) return null;
    if (ISO_DATETIME.test(value)) return { kind: 'datetime', key, value };
    if (value.startsWith('http://') || value.startsWith('https://')) {
      return { kind: 'url', key, value };
    }
    return { kind: 'string', key, value };
  }
  if (typeof value === 'boolean') return { kind: 'boolean', key, value };
  if (typeof value === 'number') return { kind: 'number', key, value };
  if (Array.isArray(value)) {
    if (value.length === 0) return null;
    if (value.every(isScalar)) return { kind: 'list', key, value: value.map(String).join(', ') };
    return { kind: 'complex', key, value };
  }
  if (typeof value === 'object' && Object.keys(value).length > 0) {
    return { kind: 'complex', key, value };
  }
  return null;
}

export function sidebarEntries(
  item: Item,
  alsoRendered: Iterable<string | undefined> = [],
): SidebarEntry[] {
  const skip = new Set<string>([...RENDERED_KEYS, ...BLOB_SUPPLIED_FIELDS]);
  for (const key of alsoRendered) if (key) skip.add(key);
  const entries: SidebarEntry[] = [];
  for (const [key, value] of Object.entries(item.properties)) {
    if (skip.has(key) || RESERVED_ITEM_FIELDS.has(key)) continue;
    const entry = classifyProperty(key, value);
    if (entry) entries.push(entry);
  }
  return entries;
}

export function summarizeComplex(value: unknown): string {
  if (Array.isArray(value))
    return value.length === 1 ? '1 entry' : `${String(value.length)} entries`;
  if (typeof value === 'object' && value !== null) {
    const keys = Object.keys(value).length;
    return keys === 1 ? '1 key' : `${String(keys)} keys`;
  }
  return String(value);
}

export type ImageSource =
  | { kind: 'url'; url: string }
  | { kind: 'blob'; hash: string; mimeType: string; sizeBytes?: number }
  | { kind: 'data'; url: string };

const COVER_URL_KEYS = ['cover_url', 'image_url', 'thumbnail_url', 'poster_url', 'artwork_url'];

export function imageSource(item: Item, registry: Registry): ImageSource | null {
  const p = item.properties;
  if (typeof p.blob_ref === 'string' && typeof p.mime_type === 'string') {
    if (p.mime_type.startsWith('image/') && p.mime_type !== 'image/svg+xml') {
      const sizeBytes = typeof p.size_bytes === 'number' ? p.size_bytes : undefined;
      return {
        kind: 'blob',
        hash: p.blob_ref,
        mimeType: p.mime_type,
        ...(sizeBytes ? { sizeBytes } : {}),
      };
    }
  }
  for (const [name, field] of Object.entries(registry.fields(item.type))) {
    const value = p[name];
    if (
      field.type === 'thumbnail' &&
      typeof value === 'string' &&
      value.startsWith('data:image/')
    ) {
      return { kind: 'data', url: value };
    }
  }
  for (const key of COVER_URL_KEYS) {
    const value = p[key];
    if (typeof value === 'string' && /^https?:\/\//.test(value)) return { kind: 'url', url: value };
  }
  return null;
}

export interface Relation {
  edge: Edge;
  otherId: string;
  direction: 'outbound' | 'inbound';
}

export function groupRelations(edges: {
  outbound: Edge[];
  inbound: Edge[];
}): { title: string; relations: Relation[] }[] {
  const groups = new Map<string, Relation[]>();
  const add = (title: string, relation: Relation) => {
    const group = groups.get(title);
    if (group) group.push(relation);
    else groups.set(title, [relation]);
  };
  for (const edge of edges.outbound) {
    add(`${edge.edge_type}: links to`, { edge, otherId: edge.to_id, direction: 'outbound' });
  }
  for (const edge of edges.inbound) {
    add(`${edge.edge_type}: linked from`, { edge, otherId: edge.from_id, direction: 'inbound' });
  }
  return [...groups.entries()].map(([title, relations]) => ({ title, relations }));
}

export function relatedIds(groups: { relations: Relation[] }[]): string[] {
  return [...new Set(groups.flatMap((group) => group.relations.map((r) => r.otherId)))];
}

// `in-thread` is many to one: a thread's root is the item every reply points at, and `position`
// orders them, so a reply to a reply joins the same thread.
export function threadPlacement(
  itemId: string,
  outbound: readonly Edge[],
  rootInbound: (root: string) => readonly Edge[],
): { root: string; position: number } {
  const root = outbound.find((edge) => edge.edge_type === 'in-thread')?.to_id ?? itemId;
  const positions = rootInbound(root)
    .filter((edge) => edge.edge_type === 'in-thread')
    .map((edge) => Number(edge.properties.position))
    .filter((position) => Number.isFinite(position));
  return { root, position: Math.max(0, ...positions) + 1 };
}
