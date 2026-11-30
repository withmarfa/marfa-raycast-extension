/**
 * Endpoints and scopes from the server's RFC 8414 document.
 *
 * The issuer is the server's own origin. The document is
 * `GET /.well-known/oauth-authorization-server`.
 */
import { LocalStorage } from '@raycast/api';
import { chooseScopes } from './scopes';

const DISCOVERY_PATH = '/.well-known/oauth-authorization-server';
const DISCOVERY_TTL_MS = 24 * 60 * 60 * 1000;

export interface MarfaAuthConfig {
  authorizationEndpoint: string;
  tokenEndpoint: string;
  registrationEndpoint: string;
  scopes: string[];
  /** False when the document could not be read and the fallback is in use. */
  fromServer: boolean;
}

interface DiscoveryDocument {
  authorization_endpoint?: unknown;
  token_endpoint?: unknown;
  registration_endpoint?: unknown;
  scopes_supported?: unknown;
}

function cacheKey(issuer: string): string {
  return `marfa.discovery:${issuer}`;
}

function httpUrl(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return fallback;
    return value;
  } catch {
    return fallback;
  }
}

function supportedScopes(doc: DiscoveryDocument): string[] | undefined {
  if (!Array.isArray(doc.scopes_supported)) return undefined;
  return doc.scopes_supported.filter((scope): scope is string => typeof scope === 'string');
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
  return {
    authorizationEndpoint: httpUrl(doc?.authorization_endpoint, `${issuer}/oauth/authorize`),
    tokenEndpoint: httpUrl(doc?.token_endpoint, `${issuer}/oauth/token`),
    registrationEndpoint: httpUrl(doc?.registration_endpoint, `${issuer}/oauth/register`),
    scopes: chooseScopes(doc ? supportedScopes(doc) : undefined),
    fromServer: Boolean(doc),
  };
}
