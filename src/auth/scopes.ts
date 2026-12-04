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
  'keys.manage',
] as const;

// A document that lists scopes is taken at its word, even when none of ours are on it.
export function chooseScopes(supported: readonly string[] | undefined): string[] {
  if (!supported) return [...WANTED_SCOPES];
  const offered = new Set(supported);
  return WANTED_SCOPES.filter((scope) => offered.has(scope));
}

export function scopeCovers(held: readonly string[], required: string): boolean {
  if (held.includes(required)) return true;
  if (!required.endsWith(':read')) return false;
  return held.includes(`${required.slice(0, -'read'.length)}write`);
}

// An empty grant is no shortfall: a token that reports no scope would otherwise send the person
// through consent on every launch.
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

// Re-consent only when the offer or the answer changed since the last exchange: the same
// shortfall twice is the server's answer, and asking again would repeat on every launch.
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

// An absent scope means the grant matches the request (RFC 6749 section 5.1).
export function scopesGranted(body: { scope?: string }, requested: readonly string[]): string[] {
  const reported = body.scope?.split(/\s+/).filter(Boolean);
  return reported?.length ? reported : [...requested];
}
