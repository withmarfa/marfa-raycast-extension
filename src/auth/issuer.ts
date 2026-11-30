/**
 * The server URL as an issuer. A trailing slash or a missing scheme would
 * otherwise be a second instance, with its own registration and its own tokens.
 */

export function stripTrailingSlash(value: string): string {
  return value.replace(/\/+$/, '');
}

/** A host typed without a scheme is https. `fetch` rejects a scheme-less URL. */
export function normalizeServerUrl(value: string): string {
  const trimmed = value.trim();
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  return stripTrailingSlash(withScheme);
}
