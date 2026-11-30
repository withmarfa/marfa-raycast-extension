/**
 * What a discovery document may be used for. Pure: fetching it is elsewhere.
 *
 * The issuer has to be the server the person set. An endpoint on another
 * origin, or on plain HTTP when that server is HTTPS, is ignored.
 */
import { chooseScopes } from './scopes';
import { stripTrailingSlash } from './issuer';

export interface DiscoveryDocument {
  issuer?: unknown;
  authorization_endpoint?: unknown;
  token_endpoint?: unknown;
  registration_endpoint?: unknown;
  scopes_supported?: unknown;
}

export interface ResolvedDiscovery {
  authorizationEndpoint: string;
  tokenEndpoint: string;
  registrationEndpoint: string;
  scopes: string[];
  /** False when the document is missing or names a different issuer. */
  fromServer: boolean;
}

function supportedScopes(doc: DiscoveryDocument): string[] | undefined {
  if (!Array.isArray(doc.scopes_supported)) return undefined;
  return doc.scopes_supported.filter((scope): scope is string => typeof scope === 'string');
}

/** The document's `issuer` is this server, scheme and path included. */
export function discoveryMatchesIssuer(doc: DiscoveryDocument, issuer: string): boolean {
  if (typeof doc.issuer !== 'string') return false;
  try {
    const claimed = new URL(doc.issuer);
    const configured = new URL(issuer);
    const path = (value: URL) => value.pathname.replace(/\/+$/, '') || '';
    return claimed.origin === configured.origin && path(claimed) === path(configured);
  } catch {
    return false;
  }
}

/** An endpoint on this issuer. Anything else, including an HTTP downgrade, uses the fallback. */
export function endpointOnIssuer(value: unknown, issuer: string, fallbackPath: string): string {
  const fallback = `${stripTrailingSlash(issuer)}${fallbackPath}`;
  if (typeof value !== 'string') return fallback;
  try {
    const url = new URL(value);
    const base = new URL(issuer);
    if (url.protocol !== base.protocol || url.origin !== base.origin) return fallback;
    return value;
  } catch {
    return fallback;
  }
}

export function interpretDiscovery(
  doc: DiscoveryDocument | null,
  issuer: string,
): ResolvedDiscovery {
  const usable = doc && discoveryMatchesIssuer(doc, issuer) ? doc : null;
  return {
    authorizationEndpoint: endpointOnIssuer(
      usable?.authorization_endpoint,
      issuer,
      '/oauth/authorize',
    ),
    tokenEndpoint: endpointOnIssuer(usable?.token_endpoint, issuer, '/oauth/token'),
    registrationEndpoint: endpointOnIssuer(
      usable?.registration_endpoint,
      issuer,
      '/oauth/register',
    ),
    scopes: chooseScopes(usable ? supportedScopes(usable) : undefined),
    fromServer: usable !== null,
  };
}
