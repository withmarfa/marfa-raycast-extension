/**
 * Endpoints and scopes from the server's RFC 8414 document.
 *
 * The issuer is the server's own origin. The document is
 * `GET /.well-known/oauth-authorization-server`.
 */
import { LocalStorage } from '@raycast/api';
import {
  discoveryMatchesIssuer,
  interpretDiscovery,
  type DiscoveryDocument,
  type ResolvedDiscovery,
} from './discovery-document';

const DISCOVERY_PATH = '/.well-known/oauth-authorization-server';
const DISCOVERY_TTL_MS = 24 * 60 * 60 * 1000;

export type MarfaAuthConfig = ResolvedDiscovery;

function cacheKey(issuer: string): string {
  return `marfa.discovery:${issuer}`;
}

async function readCache(issuer: string): Promise<DiscoveryDocument | null> {
  const raw = await LocalStorage.getItem<string>(cacheKey(issuer));
  if (!raw) return null;
  try {
    const { fetchedAt, doc } = JSON.parse(raw) as { fetchedAt: number; doc: DiscoveryDocument };
    if (Date.now() - fetchedAt > DISCOVERY_TTL_MS) return null;
    return doc;
  } catch {
    return null;
  }
}

async function fetchDocument(issuer: string): Promise<DiscoveryDocument | null> {
  try {
    const res = await fetch(`${issuer}${DISCOVERY_PATH}`, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) return null;
    const doc = (await res.json()) as DiscoveryDocument;
    if (!discoveryMatchesIssuer(doc, issuer)) return null;
    await LocalStorage.setItem(cacheKey(issuer), JSON.stringify({ fetchedAt: Date.now(), doc }));
    return doc;
  } catch {
    return null;
  }
}

export async function resolveAuthConfig(
  issuer: string,
  options: { refresh?: boolean } = {},
): Promise<MarfaAuthConfig> {
  // A failed re-read keeps the cached document. The fallback is narrower
  // than a day-old copy of what this server actually offers.
  const doc = options.refresh
    ? ((await fetchDocument(issuer)) ?? (await readCache(issuer)))
    : ((await readCache(issuer)) ?? (await fetchDocument(issuer)));
  return interpretDiscovery(doc, issuer);
}
