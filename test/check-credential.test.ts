import { describe, expect, it, vi } from 'vitest';
import { checkCredential } from '../src/check-credential';
import type { ApiKey } from '../src/marfa';

const key = { label: 'Raycast' } as ApiKey;

function reads() {
  return { currentKey: vi.fn(async () => key), listTypes: vi.fn(async () => []) };
}

describe('what Status reads to check the credential', () => {
  it('shows the key an API Key names', async () => {
    expect(await checkCredential(true, reads())).toBe(key);
  });

  it('never asks a sign-in for its key, and still fails where its read fails', async () => {
    const calls = reads();
    expect(await checkCredential(false, calls)).toBeUndefined();
    expect(calls.currentKey).not.toHaveBeenCalled();
    calls.listTypes.mockRejectedValueOnce(new Error('refused'));
    await expect(checkCredential(false, calls)).rejects.toThrow('refused');
  });
});
