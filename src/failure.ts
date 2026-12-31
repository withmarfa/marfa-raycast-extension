import {
  ContractMismatchError,
  SignInInterruptedError,
  SignInMismatchError,
  SignInRefusedError,
} from '@withmarfa/client';

export type FailureKind =
  | 'contract'
  | 'setup'
  | 'unreachable'
  | 'unauthorized'
  | 'forbidden'
  | 'conflict'
  | 'gone'
  | 'refused';

export interface Failure {
  kind: FailureKind;
  title: string;
  message: string;
}

export class MarfaRequestError extends Error {
  readonly status: number;
  readonly code: string;
  readonly body: unknown;

  constructor(status: number, body: unknown) {
    const envelope = readEnvelope(body);
    super(envelope?.message ?? `The server answered ${String(status)}.`);
    this.name = 'MarfaRequestError';
    this.status = status;
    this.code = envelope?.code ?? 'unknown';
    this.body = body;
  }
}

// The message never repeats the key, since it ends up on screen.
export class SetupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SetupError';
  }
}

function readEnvelope(body: unknown): { code: string; message: string } | undefined {
  if (typeof body !== 'object' || body === null || !('error' in body)) return undefined;
  const error = (body as { error: unknown }).error;
  if (typeof error !== 'object' || error === null) return undefined;
  const { code, message } = error as { code?: unknown; message?: unknown };
  return typeof code === 'string' && typeof message === 'string' ? { code, message } : undefined;
}

export const SETUP_KINDS: ReadonlySet<FailureKind> = new Set([
  'contract',
  'setup',
  'unreachable',
  'unauthorized',
]);

const REDIRECTS: Failure = {
  kind: 'setup',
  title: 'The Server URL redirects',
  message: 'Enter the address it redirects to, which may start with https.',
};

const UNREACHABLE: Failure = {
  kind: 'unreachable',
  title: 'Could not reach the server',
  message:
    'Nothing answered at the Server URL. Check that the server is running and the URL is right.',
};

const NOT_MARFA: Failure = {
  kind: 'setup',
  title: 'The Server URL is not a Marfa server',
  message:
    'Nothing at this address answers as Marfa. Enter the server’s own address, with no path.',
};

const COLLISION_CODES = new Set(['version_conflict', 'ancestor_unavailable']);

export function describeFailure(error: unknown): Failure {
  if (error instanceof ContractMismatchError) {
    return {
      kind: 'contract',
      title: 'This server speaks another contract',
      message:
        error.served === null
          ? `The server answered ${String(error.status)} without a contract version. This extension reads contract ${String(error.expected)}.`
          : `The server speaks contract ${error.served}; this extension reads contract ${String(error.expected)}. Update whichever of the two is behind.`,
    };
  }
  if (error instanceof SetupError) {
    return { kind: 'setup', title: 'The preferences need a change', message: error.message };
  }
  if (error instanceof MarfaRequestError) return describeRefusal(error);
  if (error instanceof SignInMismatchError) {
    if (error.reason === 'redirected') return REDIRECTS;
    if (!error.issuer) return NOT_MARFA;
    return {
      kind: 'setup',
      title: 'The server signs in at another address',
      message: `Enter ${error.issuer} as the Server URL.`,
    };
  }
  if (error instanceof SignInInterruptedError) {
    // With a cause, Marfa's own answer may have begun and then broken off.
    if (error.status === undefined || error.cause !== undefined) return UNREACHABLE;
    return {
      ...UNREACHABLE,
      message: `Something in front of the server answered ${String(error.status)} in its place. Check your network connection, then try again.`,
    };
  }
  if (error instanceof SignInRefusedError) {
    return {
      kind: 'refused',
      title: 'Marfa refused the sign-in',
      message: `The server answered ${String(error.status)} ${error.code}. Run the command again to try once more.`,
    };
  }
  // Node's fetch reports every transport failure as this TypeError, the cause saying which. The
  // client refuses redirects, which surface as cause `unexpected redirect` (checked on Node 26).
  if (error instanceof TypeError && error.message === 'fetch failed') {
    const cause = error.cause instanceof Error ? error.cause.message : '';
    return cause === 'unexpected redirect' ? REDIRECTS : UNREACHABLE;
  }
  return {
    kind: 'refused',
    title: 'Something went wrong',
    message: error instanceof Error ? error.message : String(error),
  };
}

function describeRefusal(error: MarfaRequestError): Failure {
  if (error.status === 401) {
    return {
      kind: 'unauthorized',
      title: 'The server refused the API key or sign-in',
      message:
        'Check the API Key in the extension preferences, or mint a new key for Raycast. If you signed in instead, open Status and choose Review What Marfa Shares.',
    };
  }
  if (error.status === 403) {
    const scope = requiredScope(error);
    return {
      kind: 'forbidden',
      title: 'The key does not reach this',
      message: scope
        ? `It needs the ${scope} permission, which the API key does not hold. Use a key minted with it.`
        : error.message,
    };
  }
  if (COLLISION_CODES.has(error.code)) {
    return { kind: 'conflict', title: 'Changed elsewhere', message: error.message };
  }
  if (error.code === 'key_not_found') {
    return {
      kind: 'gone',
      title: 'No longer there',
      message: 'This key is no longer available to manage.',
    };
  }
  if (error.code === 'item_not_found') {
    return {
      kind: 'gone',
      title: 'No longer there',
      message: 'It was moved to Trash or deleted elsewhere.',
    };
  }
  if (error.code === 'bulk_job_not_found') {
    return {
      kind: 'gone',
      title: 'No longer there',
      message: 'The server no longer knows this job. Refresh to see what the Trash holds.',
    };
  }
  // Any other 404 is no Marfa route, so the URL is wrong. The not-found codes above come first.
  if (error.status === 404) return NOT_MARFA;
  if (error.status >= 500 && error.code === 'unknown') {
    return {
      kind: 'refused',
      title: 'The server failed',
      message: `The server, or a proxy in front of it, answered ${String(error.status)}. Try again shortly.`,
    };
  }
  const fields = refusedFields(error);
  if (fields) {
    const listed = Object.entries(fields)
      .map(([field, message]) => `${field}: ${message}`)
      .join('; ');
    return { kind: 'refused', title: 'The server refused the values', message: listed };
  }
  return { kind: 'refused', title: 'The server refused', message: error.message };
}

function requiredScope(error: unknown): string | undefined {
  if (!(error instanceof MarfaRequestError) || error.status !== 403) return undefined;
  const details = (error.body as { error?: { details?: { required_scope?: unknown } } } | undefined)
    ?.error?.details;
  return typeof details?.required_scope === 'string' ? details.required_scope : undefined;
}

// `path` is a JSON pointer into what was sent, or the bare name of a query parameter (Marfa 0.0.167).
// A property is named by its own field, whatever inside it was wrong.
export function faultField(path: unknown): string {
  if (typeof path !== 'string') return '';
  const parts = path
    .split('/')
    .filter(Boolean)
    .map((part) => part.replaceAll('~1', '/').replaceAll('~0', '~'));
  return (parts[0] === 'properties' ? (parts[1] ?? parts[0]) : parts[0]) ?? '';
}

export function refusedFields(error: unknown): Record<string, string> | undefined {
  if (!(error instanceof MarfaRequestError)) return undefined;
  const envelope = (error.body as { error?: { details?: { errors?: unknown } } } | undefined)
    ?.error;
  const errors = envelope?.details?.errors;
  if (!Array.isArray(errors)) return undefined;
  const fields: Record<string, string> = {};
  for (const entry of errors) {
    const { path, message } = (entry ?? {}) as { path?: unknown; message?: unknown };
    const field = faultField(path);
    if (field && typeof message === 'string' && !(field in fields)) {
      fields[field] = message;
    }
  }
  return Object.keys(fields).length > 0 ? fields : undefined;
}

export function conflictCurrent(
  error: unknown,
): { version: number; properties: Record<string, unknown> } | undefined {
  if (!(error instanceof MarfaRequestError) || !COLLISION_CODES.has(error.code)) return undefined;
  const current = (error.body as { current?: unknown } | undefined)?.current;
  if (typeof current !== 'object' || current === null) return undefined;
  const { version, properties } = current as { version?: unknown; properties?: unknown };
  if (typeof version !== 'number' || typeof properties !== 'object' || properties === null) {
    return undefined;
  }
  return { version, properties: properties as Record<string, unknown> };
}
