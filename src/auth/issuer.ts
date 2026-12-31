import { SetupError } from '../failure';

export function serverOrigin(serverUrl: string): string {
  const trimmed = serverUrl.trim();
  const url = URL.parse(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
  if (url?.href !== `${url?.origin}/`) {
    throw new SetupError('The Server URL is the server’s own address, with no path.');
  }
  return url.origin;
}
