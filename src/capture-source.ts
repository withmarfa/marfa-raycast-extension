import { Clipboard, getPreferenceValues, getSelectedText } from '@raycast/api';
import { type ClipboardSnapshot, selectionSnapshot } from './clipboard';

export async function readSelection(): Promise<ClipboardSnapshot | null> {
  const { preferSelectedText } = getPreferenceValues<Preferences>();
  if (!preferSelectedText) return null;
  // getSelectedText rejects when nothing is selected (@raycast/api 2.14).
  return selectionSnapshot(await getSelectedText().catch(() => undefined));
}

export async function readClipboard(): Promise<ClipboardSnapshot> {
  const content = await Clipboard.read();
  return { text: content.text ?? '', html: content.html ?? '', file: content.file ?? null };
}
