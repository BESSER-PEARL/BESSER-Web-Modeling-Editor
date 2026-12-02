import type { Editor } from 'grapesjs';

// ============================================
// KEYBOARD SHORTCUTS
// ============================================

/**
 * Setup keyboard shortcuts. GrapesJS's keymaster only knows '⌘' (or 'command') for the Mac key, so
 * '⌘+s' never fired on macOS.
 */
export function setupKeyboardShortcuts(editor: Editor) {
  editor.on('load', () => {
    const keymaps = editor.Keymaps;
    // Keymaps ignores a handler's return value; only opts.prevent stops the browser's own
    // Save / Print / Bookmark dialog. Copy and paste keep the default so native text copy works.
    const prevent = { prevent: true };

    const shortcuts = [
      {
        id: 'core:save',
        keys: 'ctrl+s, ⌘+s',
        action: () => {
          editor.store();
        },
        opts: prevent,
      },
      {
        id: 'core:preview-toggle',
        keys: 'ctrl+p, ⌘+p',
        action: () => {
          editor.runCommand('preview');
        },
        opts: prevent,
      },
      {
        id: 'core:undo',
        keys: 'ctrl+z, ⌘+z',
        action: () => {
          editor.runCommand('core:undo');
        },
        opts: prevent,
      },
      {
        id: 'core:redo',
        keys: 'ctrl+shift+z, ⌘+shift+z',
        action: () => {
          editor.runCommand('core:redo');
        },
        opts: prevent,
      },
      {
        id: 'core:copy',
        keys: 'ctrl+c, ⌘+c',
        action: () => {
          editor.runCommand('core:copy');
          return false;
        },
      },
      {
        id: 'core:paste',
        keys: 'ctrl+v, ⌘+v',
        action: () => {
          editor.runCommand('core:paste');
          return false;
        },
      },
      {
        id: 'core:component-delete',
        keys: 'delete, backspace',
        action: () => {
          const selected = editor.getSelected();
          if (selected) selected.remove();
          return false;
        },
      },
      {
        id: 'core:component-duplicate',
        keys: 'ctrl+d, ⌘+d',
        action: () => {
          const selected = editor.getSelected();
          if (selected) {
            const cloned = selected.clone();
            const parent = selected.parent();
            if (parent) {
              parent.append(cloned);
              editor.select(cloned);
            }
          }
        },
        opts: prevent,
      },
      {
        id: 'core:component-select-parent',
        keys: 'escape',
        action: () => {
          const selected = editor.getSelected();
          if (selected) {
            const parent = selected.parent();
            if (parent && parent.get('type') !== 'wrapper') {
              editor.select(parent);
            }
          }
          return false;
        },
      },
      {
        id: 'core:export',
        keys: 'ctrl+e, ⌘+e',
        action: () => {
          editor.runCommand('export-template');
        },
        opts: prevent,
      },
      {
        id: 'core:show-json',
        keys: 'ctrl+j, ⌘+j',
        action: () => {
          editor.runCommand('show-json');
        },
        opts: prevent,
      },
    ];

    shortcuts.forEach(
      ({
        id,
        keys,
        action,
        opts,
      }: {
        id: string;
        keys: string;
        action: () => unknown;
        opts?: { prevent: boolean };
      }) => {
        keymaps.add(id, keys, action, opts);
      },
    );

    // console.log('[Keyboard] Shortcuts registered');
  });
}
