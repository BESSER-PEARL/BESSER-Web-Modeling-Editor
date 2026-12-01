import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Editor } from 'grapesjs';
import grapesjs from 'grapesjs';
import { setupKeyboardShortcuts } from '../GraphicalUIEditor';

// GrapesJS's keymaster only knows '⌘' (or 'command') for the Mac key; 'cmd+c' never fired.
const press = (keyCode: number, mods: { metaKey?: boolean; ctrlKey?: boolean }) => {
  const modCode = mods.metaKey ? 91 : 17;
  const fire = (type: string, code: number, init: KeyboardEventInit) => {
    const ev = new KeyboardEvent(type, { bubbles: true, cancelable: true, ...init });
    Object.defineProperty(ev, 'keyCode', { get: () => code });
    Object.defineProperty(ev, 'which', { get: () => code });
    document.dispatchEvent(ev);
  };
  fire('keydown', modCode, mods);
  fire('keydown', keyCode, mods);
  fire('keyup', keyCode, mods);
  fire('keyup', modCode, {});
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
});
