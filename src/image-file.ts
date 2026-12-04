import { mkdir, readdir, rename, stat, unlink, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { IMAGE_PREVIEW_MAX_BYTES } from './image-preview';

const KEEP_MS = 7 * 24 * 60 * 60 * 1000;

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

async function pruneOld(dir: string): Promise<void> {
  const cutoff = Date.now() - KEEP_MS;
  for (const name of await readdir(dir)) {
    const path = join(dir, name);
    try {
      if ((await stat(path)).mtimeMs < cutoff) await unlink(path);
    } catch {
      // Another window removed it first, which is the same outcome.
    }
  }
}

// Written under another name, then renamed, so a half-written file is never drawn.
export async function storePreview(
  dir: string,
  name: string,
  download: () => Promise<ArrayBuffer>,
): Promise<string | null> {
  const path = join(dir, name);
  if (await exists(path)) {
    const now = new Date();
    await utimes(path, now, now).catch(() => undefined);
    return path;
  }
  const bytes = await download();
  if (bytes.byteLength > IMAGE_PREVIEW_MAX_BYTES) return null;
  await mkdir(dir, { recursive: true });
  const partial = `${path}.${String(process.pid)}.part`;
  await writeFile(partial, Buffer.from(bytes));
  await rename(partial, path);
  await pruneOld(dir).catch(() => undefined);
  return path;
}
