import type { Editor } from 'grapesjs';

// ============================================
// KEYBOARD SHORTCUTS
// ============================================

/**
 * Setup keyboard shortcuts
 */
/**
 * Setup keyboard shortcuts
 */
export function setupKeyboardShortcuts(editor: Editor) {
  editor.on('load', () => {
    const keymaps = editor.Keymaps;

    const shortcuts = [
      {
        id: 'core:save',
        keys: 'ctrl+s, cmd+s',
        action: () => {
          editor.store();
          return false;
        },
      },
      {
        id: 'core:preview-toggle',
        keys: 'ctrl+p, cmd+p',
        action: () => {
          editor.runCommand('preview');
          return false;
        },
      },
      {
        id: 'core:undo',
        keys: 'ctrl+z, cmd+z',
        action: () => {
          editor.runCommand('core:undo');
          return false;
        },
      },
      {
        id: 'core:redo',
        keys: 'ctrl+shift+z, cmd+shift+z',
        action: () => {
          editor.runCommand('core:redo');
          return false;
        },
      },
      {
        id: 'core:copy',
        keys: 'ctrl+c, cmd+c',
        action: () => {
          editor.runCommand('core:copy');
          return false;
        },
      },
      {
        id: 'core:paste',
        keys: 'ctrl+v, cmd+v',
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
        keys: 'ctrl+d, cmd+d',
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
          return false;
        },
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
        keys: 'ctrl+e, cmd+e',
        action: () => {
          editor.runCommand('export-template');
          return false;
        },
      },
      {
        id: 'core:show-json',
        keys: 'ctrl+j, cmd+j',
        action: () => {
          editor.runCommand('show-json');
          return false;
        },
      },
    ];

    shortcuts.forEach(({ id, keys, action }) => {
      keymaps.add(id, keys, action);
    });

    // console.log('[Keyboard] Shortcuts registered');
  });
}
