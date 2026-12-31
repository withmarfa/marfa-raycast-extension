import { fileURLToPath } from 'node:url';
import TurndownService from 'turndown';
import type { PlannedField } from './capture-plan';
import { BOOKMARK_TYPE, FILE_TYPE, IMAGE_TYPE } from './display';

export interface ClipboardSnapshot {
  text: string;
  html: string;
  file: string | null;
}

export function selectionSnapshot(selection: string | undefined): ClipboardSnapshot | null {
  if (!selection?.trim()) return null;
  return { text: selection, html: '', file: null };
}

export function isWebUrl(value: string): boolean {
  if (/\s/.test(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

// Without one of these, plain text beats markdown with every `*` and `_` escaped.
const FORMATTING = /<(h[1-6]|strong|b|em|i|a\s[^>]*href|ul|ol|blockquote|pre|table|hr)\b/i;

// The part of a DOM node the rules read: turndown parses with its own DOM (domino) in Node, and this project has no browser DOM types.
interface Element {
  nodeName: string;
  textContent: string | null;
  getAttribute(name: string): string | null;
  parentNode: Element | null;
  nextSibling: unknown;
  children: ArrayLike<Element>;
}
const element = (node: unknown) => node as Element;

let turndown: TurndownService | undefined;

function converter(): TurndownService {
  if (turndown) return turndown;
  turndown = new TurndownService({
    headingStyle: 'atx',
    codeBlockStyle: 'fenced',
    bulletListMarker: '-',
    emDelimiter: '*',
    hr: '---',
  });
  turndown.remove(['head', 'meta', 'style', 'script', 'title', 'noscript']);
  // Turndown 7.2.5 fences only `pre > code` and escapes the rest, but highlighters copy a
  // `<pre>` of coloured spans.
  turndown.addRule('preformatted', {
    filter: (node) => element(node).nodeName === 'PRE',
    replacement: (_content, node) => {
      const code = (element(node).textContent ?? '').replace(/\n$/, '');
      const fence = code.includes('```') ? '````' : '```';
      return `\n\n${fence}\n${code}\n${fence}\n\n`;
    },
  });
  turndown.addRule('table', {
    filter: (node) => element(node).nodeName === 'TABLE',
    replacement: (_content, node) => {
      const rows = tableRows(element(node));
      if (rows.length === 0) return '';
      const width = Math.max(...rows.map((row) => row.length));
      const line = (cells: string[]) =>
        `| ${Array.from({ length: width }, (_, i) => cells[i] ?? '').join(' | ')} |`;
      const [head, ...body] = rows;
      return `\n\n${[line(head), line(Array(width).fill('---')), ...body.map(line)].join('\n')}\n\n`;
    },
  });
  // Google Docs wraps a whole copy in a `<b>` styled back to normal weight.
  turndown.addRule('unboldened', {
    filter: (node) =>
      element(node).nodeName === 'B' &&
      /font-weight:\s*normal/i.test(element(node).getAttribute('style') ?? ''),
    replacement: (content) => content,
  });
  turndown.addRule('inlineImage', {
    filter: (node) =>
      element(node).nodeName === 'IMG' &&
      (element(node).getAttribute('src') ?? '').startsWith('data:'),
    replacement: () => '',
  });
  // Turndown 7.2.5 puts three spaces after a list marker; one is used here.
  turndown.addRule('listItem', {
    filter: 'li',
    replacement: (content, node, options) => {
      const parent = element(node).parentNode;
      let prefix = `${options.bulletListMarker ?? '-'} `;
      if (parent?.nodeName === 'OL') {
        const start = Number(parent.getAttribute('start') ?? '1');
        const index = Array.prototype.indexOf.call(parent.children, node) as number;
        prefix = `${String((Number.isFinite(start) ? start : 1) + index)}. `;
      }
      const body = content
        .replace(/^\n+/, '')
        .replace(/\n+$/, '\n')
        .replace(/\n/gm, `\n${' '.repeat(prefix.length)}`);
      return prefix + body + (element(node).nextSibling && !body.endsWith('\n') ? '\n' : '');
    },
  });
  return turndown;
}

function tableRows(table: Element): string[][] {
  const rows: string[][] = [];
  const visit = (node: Element) => {
    for (const child of Array.from(node.children)) {
      if (child.nodeName === 'TR') {
        rows.push(
          Array.from(child.children)
            .filter((cell) => cell.nodeName === 'TD' || cell.nodeName === 'TH')
            .map((cell) =>
              (cell.textContent ?? '').replace(/\s+/g, ' ').trim().replace(/[\\|]/g, '\\$&'),
            ),
        );
      } else {
        visit(child);
      }
    }
  };
  visit(table);
  return rows.filter((row) => row.length > 0);
}

const UNBOLDENED = /<b\b[^>]*font-weight:\s*normal[^>]*>/gi;

export function htmlToMarkdown(html: string): string | undefined {
  if (!FORMATTING.test(html.replace(UNBOLDENED, ''))) return undefined;
  const markdown = converter()
    .turndown(html)
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return markdown || undefined;
}

export function clipboardBody(snapshot: Pick<ClipboardSnapshot, 'text' | 'html'>): string {
  const text = snapshot.text.trim();
  if (!snapshot.html.trim()) return text;
  return htmlToMarkdown(snapshot.html) ?? text;
}

const MIME_BY_EXTENSION: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  heic: 'image/heic',
  bmp: 'image/bmp',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  svg: 'image/svg+xml',
  pdf: 'application/pdf',
  txt: 'text/plain',
  md: 'text/markdown',
  csv: 'text/csv',
  json: 'application/json',
  html: 'text/html',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  wav: 'audio/wav',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  zip: 'application/zip',
};

export function filePath(pathOrUrl: string): string {
  return pathOrUrl.startsWith('file://') ? fileURLToPath(pathOrUrl) : pathOrUrl;
}

export function mimeForFile(path: string): string {
  const name = path.split('/').pop() ?? path;
  const extension = name.includes('.') ? (name.split('.').pop() ?? '').toLowerCase() : '';
  return MIME_BY_EXTENSION[extension] ?? 'application/octet-stream';
}

export function captureFromFile(pathOrUrl: string): {
  path: string;
  type: string;
  mimeType: string;
  title: string;
} {
  const path = filePath(pathOrUrl);
  const title = path.split('/').pop() || path;
  const mimeType = mimeForFile(path);
  return { path, type: mimeType.startsWith('image/') ? IMAGE_TYPE : FILE_TYPE, mimeType, title };
}

export function clipboardType(snapshot: ClipboardSnapshot, preferred: string): string {
  if (snapshot.file) return captureFromFile(snapshot.file).type;
  if (isWebUrl(snapshot.text.trim())) return BOOKMARK_TYPE;
  return preferred;
}

export function clipboardSeed(
  snapshot: ClipboardSnapshot,
  field: PlannedField,
  hints: { titleField?: string; bodyField?: string; urlField?: string },
): string | undefined {
  const text = snapshot.text.trim();
  const link = isWebUrl(text);
  if (link && field.name === hints.urlField) return text;
  if (field.name === hints.titleField) {
    if (link) return hints.urlField ? undefined : text;
    if (snapshot.file) return captureFromFile(snapshot.file).title;
    return undefined;
  }
  if (field.name === hints.bodyField && !link && !snapshot.file) {
    return clipboardBody(snapshot) || undefined;
  }
  return undefined;
}
