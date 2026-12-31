import type { Item, NamedItem, TypeDefinition } from './marfa';
import {
  ancestry,
  type FieldDefinition,
  type Namespace,
  namespaceOf,
  requiredFieldNames,
  resolveSchemaFields,
} from './schema-fields';

export const NOTE_TYPE = 'core.note';
export const BOOKMARK_TYPE = 'core.bookmark';
export const FILE_TYPE = 'core.file';
export const IMAGE_TYPE = 'core.file.image';

export interface Registry {
  types: readonly TypeDefinition[];
  type(typeId: string): TypeDefinition | undefined;
  lineage(typeId: string): TypeDefinition[];
  label(typeId: string): string;
  namespace(typeId: string): Namespace;
  titleField(typeId: string): string | undefined;
  bodyField(typeId: string): string | undefined;
  fields(typeId: string): Record<string, FieldDefinition>;
  required(typeId: string): Set<string>;
  isNote(typeId: string): boolean;
  titleOf(item: NamedItem): string;
  wholeTitleOf(item: NamedItem): string;
  subtitleOf(item: NamedItem): string | undefined;
  bodyOf(item: Item): string;
  filterable(): TypeDefinition[];
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

export function buildRegistry(answered: readonly TypeDefinition[] | undefined): Registry {
  const types = answered ?? [];
  const byId = new Map(types.map((type) => [type.id, type]));

  function lineage(typeId: string): TypeDefinition[] {
    return ancestry(types, typeId).reverse();
  }

  function hint(typeId: string, key: 'title_field' | 'body_field'): string | undefined {
    for (const type of lineage(typeId)) {
      const field = text(type.display_hints?.[key]);
      if (field) return field;
    }
    return undefined;
  }

  function label(typeId: string): string {
    const own = text(byId.get(typeId)?.label);
    if (own) return own;
    const leaf = typeId.split('.').pop() ?? typeId;
    return leaf.charAt(0).toUpperCase() + leaf.slice(1);
  }

  function isNote(typeId: string): boolean {
    if (typeId === NOTE_TYPE) return true;
    for (const type of lineage(typeId)) if (type.id === NOTE_TYPE) return true;
    return false;
  }

  function bodyOf(item: Item): string {
    const field = hint(item.type, 'body_field') ?? 'body';
    return text(item.properties[field]) ?? text(item.properties.description) ?? '';
  }

  function titleOf(item: NamedItem): string {
    return item.display.name ?? 'Untitled';
  }

  // The server cuts a name short (`types/item-name-text`), so one cut from the title field is shown whole.
  function wholeTitleOf(item: NamedItem): string {
    const name = titleOf(item);
    const stored = text(item.properties[hint(item.type, 'title_field') ?? 'title']);
    const whole = stored?.replace(/\s+/g, ' ').trim();
    return whole?.startsWith(name.replace(/…$/, '')) ? whole : name;
  }

  function subtitleOf(item: NamedItem): string | undefined {
    const { name, preview } = item.display;
    return preview === null || preview === name ? undefined : preview;
  }

  return {
    types,
    type: (typeId) => byId.get(typeId),
    lineage,
    label,
    namespace: namespaceOf,
    titleField: (typeId) => hint(typeId, 'title_field'),
    bodyField: (typeId) => hint(typeId, 'body_field'),
    fields: (typeId) => resolveSchemaFields(types, typeId),
    required: (typeId) => requiredFieldNames(types, typeId),
    isNote,
    titleOf,
    wholeTitleOf,
    subtitleOf,
    bodyOf,
    filterable: () =>
      types
        .filter((type) => !type.id.startsWith('system.'))
        .sort((a, b) => label(a.id).localeCompare(label(b.id))),
  };
}

// Only what changed: the whole form would overwrite a field someone else changed meanwhile.
export function changedProperties(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): Record<string, unknown> {
  return Object.fromEntries(Object.entries(after).filter(([key, value]) => before[key] !== value));
}

export function parseTags(input: string | undefined): string[] {
  const tags = (input ?? '')
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean);
  return [...new Set(tags)];
}
