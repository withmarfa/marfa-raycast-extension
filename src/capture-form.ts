import { wantsBlob, BLOB_SUPPLIED_FIELDS } from './capture-blob';
import { type FormPlan, planCaptureForm, type PlannedField } from './capture-plan';
import { alwaysShownFields, captureDefaults, FORM_FIELD_PREFIX } from './capture-values';
import type { Registry } from './display';
import { toTitleCase } from './schema-fields';

export interface CaptureFormModel {
  typeId: string;
  plan: FormPlan;
  isNote: boolean;
  takesFile: boolean;
  titleField?: string;
  bodyField?: string;
  urlField?: string;
}

export function captureFormModel(registry: Registry, typeId: string): CaptureFormModel {
  const titleField = registry.titleField(typeId);
  const bodyField = registry.bodyField(typeId) ?? (registry.isNote(typeId) ? 'body' : undefined);
  const fields = registry.fields(typeId);
  const isNote = registry.isNote(typeId);
  const takesFile = wantsBlob(Object.keys(fields));

  let plan = planCaptureForm(registry.types, typeId, {
    titleField,
    bodyField,
    toTitle: toTitleCase,
    alwaysShow: alwaysShownFields(typeId),
    reservedByForm: (name) => name.startsWith(FORM_FIELD_PREFIX),
  });

  const hidden = (field: PlannedField) =>
    (takesFile && BLOB_SUPPLIED_FIELDS.includes(field.name)) ||
    (isNote && field.name === titleField && field.name !== bodyField && !field.required);
  plan = {
    ...plan,
    primary: plan.primary.filter((f) => !hidden(f)),
    secondary: plan.secondary.filter((f) => !hidden(f)),
  };

  if (isNote) {
    const lead = (field: PlannedField) => field.name === bodyField || field.required;
    const all = [...plan.primary, ...plan.secondary];
    // A note is writable before the registry arrives, or when it cannot be read.
    const body: PlannedField = all.find((field) => field.name === bodyField) ?? {
      name: bodyField ?? 'body',
      kind: 'textarea',
      title: 'Body',
      required: true,
      rawType: 'string',
    };
    plan = {
      ...plan,
      known: true,
      primary: [body, ...plan.primary.filter((field) => lead(field) && field !== body)],
      secondary: all.filter((field) => !lead(field)),
    };
  }

  return {
    typeId,
    plan,
    isNote,
    takesFile,
    titleField,
    bodyField,
    urlField:
      fields.url?.type === 'url'
        ? 'url'
        : Object.entries(fields).find(([, field]) => field.type === 'url')?.[0],
  };
}

export function initialValue(
  field: PlannedField,
  typeId: string,
  deviceZone: string,
): string | boolean | string[] | Date | null {
  const zone = captureDefaults(typeId, deviceZone)[field.name];
  if (zone !== undefined) return zone;
  switch (field.kind) {
    case 'checkbox':
      return false;
    case 'tagpicker':
    case 'thumbnail':
      return [];
    case 'datetime':
    case 'date':
      return null;
    case 'dropdown':
      // A required enum has no "not set" to start on.
      return field.required ? (field.enumValues?.[0] ?? '') : '';
    default:
      return '';
  }
}

export const ZONE_FIELDS: ReadonlySet<string> = new Set(['timezone', 'end_timezone']);
