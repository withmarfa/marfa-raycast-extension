import { pathToFileURL } from 'node:url';

// An inline data URI of a real photo stalls Raycast's window, so the page names a file instead.
export const IMAGE_PREVIEW_MAX_BYTES = 25 * 1024 * 1024;

const EXTENSIONS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'image/heic': 'heic',
  'image/bmp': 'bmp',
  'image/tiff': 'tiff',
};

// Null for a reference that is not a hash, because the name becomes a path.
export function previewFileName(blobRef: string, mimeType: string): string | null {
  const hash = blobRef.includes(':') ? blobRef.slice(blobRef.indexOf(':') + 1) : blobRef;
  if (!/^[0-9a-f]{64}$/.test(hash)) return null;
  return `${hash}.${EXTENSIONS[mimeType] ?? 'img'}`;
}

export function withinPreviewLimit(sizeBytes: number | undefined): boolean {
  return sizeBytes === undefined || sizeBytes <= IMAGE_PREVIEW_MAX_BYTES;
}

// `raycast-height`: https://developers.raycast.com/api-reference/user-interface/detail
export function previewUrl(path: string, height?: number): string {
  const url = pathToFileURL(path).href;
  return height ? `${url}?raycast-height=${String(height)}` : url;
}
