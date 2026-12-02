import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Editor } from 'grapesjs';
import grapesjs from 'grapesjs';
import { setupKeyboardShortcuts } from '../setup/keyboardShortcuts';

// GrapesJS's keymaster only knows '⌘' (or 'command') for the Mac key; 'cmd+c' never fired.
const press = (keyCode: number, mods: { metaKey?: boolean; ctrlKey?: boolean; shiftKey?: boolean }) => {
  const modCode = mods.metaKey ? 91 : mods.ctrlKey ? 17 : undefined;
  const fire = (type: string, code: number, init: KeyboardEventInit) => {
    const ev = new KeyboardEvent(type, { bubbles: true, cancelable: true, ...init });
    Object.defineProperty(ev, 'keyCode', { get: () => code });
    Object.defineProperty(ev, 'which', { get: () => code });
    document.dispatchEvent(ev);
    return ev;
  };
  if (modCode) fire('keydown', modCode, mods);
  if (mods.shiftKey) fire('keydown', 16, mods);
  const down = fire('keydown', keyCode, mods);
  fire('keyup', keyCode, mods);
  if (mods.shiftKey) fire('keyup', 16, {});
  if (modCode) fire('keyup', modCode, {});
  return down;
};

let editor: Editor | undefined;

afterEach(() => {
  editor?.destroy();
  editor = undefined;
  document.body.innerHTML = '';
});

const makeEditor = () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  editor = grapesjs.init({ container, storageManager: false, panels: { defaults: [] } });
  // GrapesJS's default W/S/A/D navigation throws in jsdom (no canvas frame) and would stop
  // keymaster's dispatch before our handlers run.
  ['core:component-next', 'core:component-prev', 'core:component-enter', 'core:component-exit'].forEach((id) =>
    editor!.Keymaps.remove(id),
  );
  setupKeyboardShortcuts(editor);
  editor.trigger('load');
  return editor;
};

describe('GUI editor keyboard shortcuts', () => {
  it.each([
    ['C', 'core:copy', 67],
    ['V', 'core:paste', 86],
    ['Z', 'core:undo', 90],
  ])('Cmd+%s runs %s on a Mac', (_key, command, keyCode) => {
    const ed = makeEditor();
    const run = vi.spyOn(ed, 'runCommand');
    press(keyCode, { metaKey: true });
    expect(run).toHaveBeenCalledWith(command);
  });

  it('Ctrl+C still runs core:copy', () => {
    const ed = makeEditor();
    const run = vi.spyOn(ed, 'runCommand');
    press(67, { ctrlKey: true });
    expect(run).toHaveBeenCalledWith('core:copy');
  });

  // Cmd+S / P / D / E / J would also open the browser's Save / Print / Bookmark / ... dialog.
  it.each([
    ['S', 83],
    ['P', 80],
    ['Z', 90],
    ['D', 68],
    ['E', 69],
    ['J', 74],
  ])('Cmd+%s prevents the browser default', (_key, keyCode) => {
    // The real preview / export commands throw in jsdom; only the default matters here.
    vi.spyOn(makeEditor(), 'runCommand').mockReturnValue(undefined);
    expect(press(keyCode, { metaKey: true }).defaultPrevented).toBe(true);
  });

  it('Cmd+C leaves the native copy alone', () => {
    makeEditor();
    expect(press(67, { metaKey: true }).defaultPrevented).toBe(false);
  });

  it('Cmd+Shift+Z runs core:redo, not core:undo', () => {
    const ed = makeEditor();
    const run = vi.spyOn(ed, 'runCommand');
    press(90, { metaKey: true, shiftKey: true });
    expect(run).toHaveBeenCalledWith('core:redo');
    expect(run).not.toHaveBeenCalledWith('core:undo');
  });

  // An unknown modifier ('cmd+d') parsed to no modifier and fired on the bare letter.
  it.each([
    ['S', 83],
    ['P', 80],
    ['Z', 90],
    ['C', 67],
    ['V', 86],
    ['D', 68],
    ['E', 69],
    ['J', 74],
  ])('a bare %s runs no shortcut', (_key, keyCode) => {
    const ed = makeEditor();
    const run = vi.spyOn(ed, 'runCommand');
    const store = vi.spyOn(ed, 'store');
    press(keyCode, {});
    expect(run).not.toHaveBeenCalled();
    expect(store).not.toHaveBeenCalled();
  });
});
