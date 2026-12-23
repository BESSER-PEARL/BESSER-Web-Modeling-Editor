/**
 * Pictures live inside the project, which the browser keeps in a store of about 5 MB: one phone photo would fill it and
 * stop every later save. So a photo is made smaller when it is added, and stored once.
 */
import type { Editor } from 'grapesjs';
import i18n from '@/main/shared/i18n';
import { reportError } from '../../../../shared/services/errors/reportError';

const MAX_SIDE = 1600;
const TARGET_CHARS = 400_000; // of the data: URI, about 300 KB of picture
const MAX_CHARS = 1_400_000; // about 1 MB
/** Drawings and animations: a canvas would turn them into one still picture. */
const KEEP_AS_IS = ['image/svg+xml', 'image/gif'];

const readAsDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

/** The picture as a data: URI, scaled down until it is about TARGET_CHARS long. */
export async function toEmbeddedImage(file: File): Promise<string> {
  const original = await readAsDataUrl(file);
  if (KEEP_AS_IS.includes(file.type) || original.length <= TARGET_CHARS) return original;

  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  let smallest = original;
  for (let side = MAX_SIDE; side >= 400; side = Math.round(side / 1.5)) {
    const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    // WebP keeps transparency. A browser that cannot write it returns PNG, which is still smaller than the photo.
    const candidate = canvas.toDataURL('image/webp', 0.8);
    if (candidate.length < smallest.length) smallest = candidate;
    if (smallest.length <= TARGET_CHARS) break;
  }
  bitmap.close();
  return smallest;
}

/** `assetManager.uploadFile`: files dropped on or chosen for an image. */
export async function addImageFiles(editor: Editor, event: DragEvent, done?: (result: { data: object[] }) => void): Promise<void> {
  const input = event.target as HTMLInputElement | null;
  const files = Array.from(event.dataTransfer?.files ?? input?.files ?? []).filter((file) => file.type.startsWith('image/'));
  const data: object[] = [];
  for (const file of files) {
    let src: string | undefined;
    try {
      src = await toEmbeddedImage(file);
    } catch (error) {
      console.warn('[Images] Could not read', file.name, error);
    }
    if (!src || src.length > MAX_CHARS) {
      reportError(i18n.t(src ? 'editors.gui.images.tooLarge' : 'editors.gui.images.unreadable', { name: file.name }));
      continue;
    }
    data.push({ type: 'image', src, name: file.name });
  }
  if (input && 'value' in input) input.value = ''; // so that the same file can be chosen again
  if (!data.length) return;
  editor.Assets.add(data as any, { at: 0 });
  done?.({ data });
}

const isEmbedded = (src: unknown): src is string => typeof src === 'string' && src.startsWith('data:');

/** The project without its list of embedded pictures: the elements that show them hold them already. */
export const withoutEmbeddedAssets = <T extends { assets?: any[] }>(project: T): T => ({
  ...project,
  assets: (project.assets ?? []).filter((asset) => !isEmbedded(typeof asset === 'string' ? asset : asset?.src)),
});

/** Offer the pictures on the pages in the image chooser again. */
export function listEmbeddedImages(editor: Editor): void {
  const pictures = new Set<string>();
  editor.Pages.getAll().forEach((page) =>
    page.getMainComponent()?.onAll((component) => {
      const src = component.get('src');
      if (isEmbedded(src)) pictures.add(src);
    }),
  );
  editor.UndoManager.skip(() => editor.Assets.add([...pictures] as any));
}
