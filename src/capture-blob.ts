export const BLOB_SUPPLIED_FIELDS: readonly string[] = ['blob_ref', 'mime_type'];

export function wantsBlob(fieldNames: Iterable<string>): boolean {
  const names = new Set(fieldNames);
  return BLOB_SUPPLIED_FIELDS.every((field) => names.has(field));
}
