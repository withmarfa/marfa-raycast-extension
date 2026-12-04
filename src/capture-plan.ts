import type { TypeDefinition } from './marfa';
import {
  type FieldDefinition,
  type FieldType,
  RESERVED_ITEM_FIELDS,
  requiredFieldNames,
  resolveSchemaFields,
} from './schema-fields';

export type FieldKind =
  | 'text'
  | 'textarea'
  | 'number'
  | 'integer'
  | 'checkbox'
  | 'dropdown'
  | 'tagpicker'
  | 'datetime'
  | 'date'
  | 'list'
  | 'json'
  | 'thumbnail';

export interface PlannedField {
  name: string;
  kind: FieldKind;
  title: string;
  info?: string;
  required: boolean;
  enumValues?: string[];
  itemsType?: string;
  rawType: string;
  maxLength?: number;
  maxItems?: number;
}

export interface FormPlan {
  primary: PlannedField[];
  secondary: PlannedField[];
  shadowed: string[];
  known: boolean;
}

const PRIMARY_OPTIONAL_LIMIT = 6;

// Total, so a kind the server adds stops the build here; a server newer than this build falls back to JSON at run time.
const KIND_BY_TYPE: Record<FieldType, FieldKind> = {
  string: 'text',
  number: 'number',
  integer: 'integer',
  boolean: 'checkbox',
  url: 'text',
  email: 'text',
  datetime: 'datetime',
  date: 'date',
  enum: 'dropdown',
  array: 'list',
  object: 'json',
  thumbnail: 'thumbnail',
};

const SCALAR_ITEM_TYPES = new Set(['string', 'number', 'integer', 'boolean', 'date', 'datetime']);

const FORMAT_INFO: Record<string, string> = {
  bcp47: 'A language tag, such as en or en-GB.',
  iso3166: 'A two-letter country code, such as GB.',
};

export function classifyField(
  name: string,
  field: FieldDefinition,
  context: { bodyField?: string; required: boolean; toTitle: (key: string) => string },
): PlannedField {
  const declared = KIND_BY_TYPE[field.type as FieldType] as FieldKind | undefined;
  let kind: FieldKind = declared ?? 'json';

  if (kind === 'dropdown' && !field.enum_values?.length) kind = 'text';
  if (kind === 'text' && field.type === 'string' && name === context.bodyField) kind = 'textarea';
  if (kind === 'list') {
    if (field.enum_values?.length) kind = 'tagpicker';
    else if (!field.items_type || !SCALAR_ITEM_TYPES.has(field.items_type)) kind = 'json';
  }

  const formatInfo = field.format ? FORMAT_INFO[field.format] : undefined;
  return {
    name,
    kind,
    title: context.toTitle(name),
    info: [field.description, formatInfo].filter(Boolean).join('\n\n') || undefined,
    required: context.required,
    enumValues: field.enum_values?.length ? [...field.enum_values] : undefined,
    itemsType: field.items_type,
    rawType: field.type,
    maxLength: field.maxLength,
    maxItems: field.maxItems,
  };
}

// A required field is never behind the toggle, or the form refuses to submit without showing
// where. Nor is a pinned field: a hidden control supplying a value writes something nobody
// chose. A JSON box and a field the schema keeps out of search, its one sign of machine
// content, are demoted.
export function planCaptureForm(
  types: readonly TypeDefinition[] | undefined,
  typeId: string,
  hints: {
    titleField?: string;
    bodyField?: string;
    toTitle: (key: string) => string;
    alwaysShow?: ReadonlySet<string>;
    reservedByForm?: (name: string) => boolean;
  },
): FormPlan {
  const fields = resolveSchemaFields(types, typeId);
  const required = requiredFieldNames(types, typeId);
  const known = (types ?? []).some((type) => type.id === typeId);

  const shadowed: string[] = [];
  const planned: PlannedField[] = [];

  for (const [name, field] of Object.entries(fields)) {
    // Named rather than rendered: a control for it would do nothing.
    if (RESERVED_ITEM_FIELDS.has(name) || hints.reservedByForm?.(name)) {
      shadowed.push(name);
      continue;
    }
    planned.push(
      classifyField(name, field, {
        bodyField: hints.bodyField,
        required: required.has(name),
        toTitle: hints.toTitle,
      }),
    );
  }

  const alwaysShow = hints.alwaysShow ?? new Set<string>();
  const rank = (field: PlannedField): number => {
    if (field.name === hints.titleField) return 0;
    if (field.name === hints.bodyField) return 1;
    if (field.required) return 2;
    return alwaysShow.has(field.name) ? 3 : 4;
  };
  const ordered = planned
    .map((field, index) => ({ field, index }))
    .sort((a, b) => rank(a.field) - rank(b.field) || a.index - b.index)
    .map(({ field }) => field);

  const pinned = (field: PlannedField) => field.required || alwaysShow.has(field.name);
  const demoted = (field: PlannedField) =>
    !pinned(field) && (field.kind === 'json' || fields[field.name]?.searchable === false);

  const primary: PlannedField[] = [];
  const secondary: PlannedField[] = [];
  let optionalShown = 0;
  for (const field of ordered) {
    if (pinned(field)) {
      primary.push(field);
      continue;
    }
    if (demoted(field) || optionalShown >= PRIMARY_OPTIONAL_LIMIT) {
      secondary.push(field);
      continue;
    }
    optionalShown++;
    primary.push(field);
  }

  return { primary, secondary, shadowed, known };
}
