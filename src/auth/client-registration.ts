/**
 * Where this extension keeps the client it registered, per issuer. The key
 * names are the ones a previous install wrote, so an old record is found.
 */
import { LocalStorage } from '@raycast/api';
import type { StoredClientRegistration } from './client-record';
import { stripTrailingSlash } from './issuer';

export function clientIdStorageKey(issuer: string): string {
  return `marfa.client_id:${stripTrailingSlash(issuer)}`;
}

export function clientScopeStorageKey(issuer: string): string {
  return `marfa.client_scope:${stripTrailingSlash(issuer)}`;
}

export function clientEpochStorageKey(issuer: string): string {
  return `marfa.client_epoch:${stripTrailingSlash(issuer)}`;
}

export class RaycastClientRegistrationStore {
  async read(issuer: string): Promise<StoredClientRegistration | null> {
    const [clientId, claimed, epoch] = await Promise.all([
      LocalStorage.getItem<string>(clientIdStorageKey(issuer)),
      LocalStorage.getItem<string>(clientScopeStorageKey(issuer)),
      LocalStorage.getItem<string>(clientEpochStorageKey(issuer)),
    ]);
    if (!clientId) return null;
    return {
      clientId,
      issuer: stripTrailingSlash(issuer),
      claimedScope: claimed ?? '',
      epoch: Number(epoch ?? 0) || 0,
    };
  }

  async write(record: StoredClientRegistration): Promise<void> {
    await Promise.all([
      LocalStorage.setItem(clientIdStorageKey(record.issuer), record.clientId),
      LocalStorage.setItem(clientScopeStorageKey(record.issuer), record.claimedScope),
      LocalStorage.setItem(clientEpochStorageKey(record.issuer), String(record.epoch)),
    ]);
  }

  async clear(issuer: string): Promise<void> {
    await Promise.all([
      LocalStorage.removeItem(clientIdStorageKey(issuer)),
      LocalStorage.removeItem(clientScopeStorageKey(issuer)),
      LocalStorage.removeItem(clientEpochStorageKey(issuer)),
    ]);
  }
}
