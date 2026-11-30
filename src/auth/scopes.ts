/**
 * Which scopes a sign-in asks for, and when a grant is short of them.
 * Pure: the discovery document is read elsewhere.
 */

/** What the commands use. `connectors.host` is not one of them. */
export const WANTED_SCOPES = [
  'offline_access',
  'content:read',
  'content:write',
  'edge.*:read',
  'edge.*:write',
  'metadata:read',
  'metadata:write',
  'metadata.types:read',
  'items.purge',
  'keys.mint',
] as const;

/**
 * The scopes to register and request.
 *
 * No document, or a document that lists none of these, uses the whole set:
 * a current server publishes every one of them. A document that lists some
 * is taken at its word, so an older server is not asked for a scope it does
 * not name. `connectors.host` is never one, even if a document lists it.
 */
export function chooseScopes(supported: readonly string[] | undefined): string[] {
  if (!supported || supported.length === 0) return [...WANTED_SCOPES];
  const offered = new Set(supported);
  const chosen = WANTED_SCOPES.filter((scope) => offered.has(scope));
  return chosen.length > 0 ? [...chosen] : [...WANTED_SCOPES];
}

/** `content:write` covers `content:read`, and the same for the other pairs we ask for. */
export function scopeCovers(held: readonly string[], required: string): boolean {
  if (held.includes(required)) return true;
  if (!required.endsWith(':read')) return false;
  return held.includes(`${required.slice(0, -'read'.length)}write`);
}

/**
 * Which of `required` the grant does not cover.
 *
 * An empty grant is not a shortfall. A token that did not report a scope is
 * not evidence that the grant is narrow, and treating it as one sends the
 * person through consent on every launch.
 */
export function missingScopes(granted: string | undefined, required: readonly string[]): string[] {
  const held = (granted ?? '').split(/\s+/).filter(Boolean);
  if (held.length === 0) return [];
  return required.filter((scope) => !scopeCovers(held, scope));
}

export interface GrantRecord {
  advertised: string[];
  granted: string[];
}

export interface ReconsentDecision {
  reconsent: boolean;
  missing: string[];
  remember: GrantRecord | null;
}

const sameScopes = (a: readonly string[], b: readonly string[]) => {
  const norm = (values: readonly string[]) => [...new Set(values)].sort().join(' ');
  return norm(a) === norm(b);
};

/**
 * Re-consent only when the offer or the answer changed since the last
 * exchange. The same shortfall twice is the server's answer, and asking
 * again would sign the person out on every launch.
 */
export function decideReconsent(input: {
  record: GrantRecord | undefined;
  advertised: string[];
  liveGranted: string[] | undefined;
}): ReconsentDecision {
  const live = input.liveGranted?.length ? input.liveGranted : undefined;
  const known = live ?? input.record?.granted;
  const granted = known ?? [];
  const pair: GrantRecord = { advertised: input.advertised, granted };
  const missing = missingScopes(granted.join(' '), input.advertised);
  if (!known) return { reconsent: false, missing, remember: null };
  if (!input.record) return { reconsent: false, missing, remember: pair };
  if (missing.length === 0) return { reconsent: false, missing, remember: pair };
  const unchanged =
    sameScopes(input.record.advertised, pair.advertised) &&
    sameScopes(input.record.granted, pair.granted);
  if (unchanged) return { reconsent: false, missing, remember: null };
  return { reconsent: true, missing, remember: null };
}

/** An absent scope means the grant matches the request (RFC 6749 section 5.1). */
export function scopesGranted(body: { scope?: string }, requested: readonly string[]): string[] {
  const reported = body.scope?.split(/\s+/).filter(Boolean);
  return reported?.length ? reported : [...requested];
}
