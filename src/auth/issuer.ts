// A trailing slash or a missing scheme would otherwise be a second instance, with its own
// registration and tokens.
export function stripTrailingSlash(value: string): string {
  return value.replace(/\/+$/, '');
}

export function normalizeServerUrl(value: string): string {
  const trimmed = value.trim();
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  return stripTrailingSlash(withScheme);
}

// A missing stored issuer is no match: the token cannot be tied to this server.
export function issuerMatches(stored: string | undefined, issuer: string): boolean {
  return typeof stored === 'string' && stripTrailingSlash(stored) === stripTrailingSlash(issuer);
}
