/** One phone photo filled the browser store, was kept twice, and every later save of the project failed. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import grapesjs, { type Editor } from 'grapesjs';
import { reportError } from '../../../../shared/services/errors/reportError';
import { addImageFiles, listEmbeddedImages, toEmbeddedImage, withoutEmbeddedAssets } from '../setup/embeddedImages';

vi.mock('../../../../shared/services/errors/reportError', () => ({ reportError: vi.fn() }));

const photo = (megabytes: number, name = 'photo.jpg', type = 'image/jpeg') =>
  new File([new Uint8Array(megabytes * 1024 * 1024)], name, { type });

let editor: Editor;
let written: string;

beforeEach(() => {
  written = 'data:image/webp;base64,' + 'A'.repeat(300_000);
  vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 4000, height: 3000, close: vi.fn() })));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: vi.fn() } as any);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(() => written);
  editor = grapesjs.init({ container: document.createElement('div'), headless: true, storageManager: false });
});

afterEach(() => {
  editor.destroy();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.mocked(reportError).mockClear();
});

const drop = (...files: File[]) => ({ dataTransfer: { files } }) as unknown as DragEvent;

describe('pictures in a project', () => {
  it('five photos together leave most of the store free', async () => {
    const done = vi.fn();
    await addImageFiles(editor, drop(...[1, 2, 3, 4, 5].map((n) => photo(3, `${n}.jpg`))), done);
    const { data } = done.mock.calls[0][0];
    expect(data).toHaveLength(5);
    expect(JSON.stringify(data).length).toBeLessThan(2_000_000);
  });

  it('leaves small files, drawings and animations as they are', async () => {
    const svg = await toEmbeddedImage(photo(1, 'logo.svg', 'image/svg+xml'));
    expect(svg).toMatch(/^data:image\/svg\+xml/);
    expect(await toEmbeddedImage(new File(['tiny'], 'a.png', { type: 'image/png' }))).toMatch(/^data:image\/png/);
    expect(createImageBitmap).not.toHaveBeenCalled();
  });

  it('says which picture is too large, and does not add it', async () => {
    const done = vi.fn();
    await addImageFiles(editor, drop(photo(3, 'dance.gif', 'image/gif')), done);
    expect(vi.mocked(reportError).mock.calls[0][0]).toContain('dance.gif');
    expect(done).not.toHaveBeenCalled();
    expect(editor.Assets.getAll()).toHaveLength(0);
  });

  it('are stored once, on the page, and offered again after a reload', () => {
    const src = 'data:image/png;base64,AAAA';
    const stored = withoutEmbeddedAssets({ pages: [], assets: [src, { src }, { src: '/logo.png' }, '/other.png'] });
    expect(stored.assets).toEqual([{ src: '/logo.png' }, '/other.png']);

    editor.setComponents([{ type: 'image', attributes: { src } }] as any);
    listEmbeddedImages(editor);
    expect(editor.Assets.getAll().map((asset: any) => asset.getSrc())).toEqual([src]);
  });
});
