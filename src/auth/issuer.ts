import { SetupError } from '../failure';

export function withScheme(serverUrl: string): string {
  const trimmed = serverUrl.trim();
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

export function serverOrigin(serverUrl: string): string {
  const url = URL.parse(withScheme(serverUrl));
  if (url?.href !== `${url?.origin}/`) {
    throw new SetupError('The Server URL is the server’s own address, with no path.');
  }
  return url.origin;
}
