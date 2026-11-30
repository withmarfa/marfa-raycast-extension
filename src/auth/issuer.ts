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

/**
 * A stored token may be sent only when its issuer was recorded and is this
 * server. A missing issuer is not a match: the token was saved before the
 * issuer, and the server may have changed since.
 */
export function issuerMatches(stored: string | undefined, issuer: string): boolean {
  return typeof stored === 'string' && stripTrailingSlash(stored) === stripTrailingSlash(issuer);
}
