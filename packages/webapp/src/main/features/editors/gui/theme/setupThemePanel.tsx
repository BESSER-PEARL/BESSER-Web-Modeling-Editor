import React from 'react';
import { createRoot } from 'react-dom/client';
import type { Editor } from 'grapesjs';
import { unmountReactRootLater } from '../component-registrars/unmountReactRootLater';
import { ThemePanel } from './ThemePanel';

/** Add the Theme tab to the side panel. Call it after setupPageSystem: the tabs stand in the order they are added. */
export function setupThemePanel(editor: Editor): void {
  let panel: HTMLElement | undefined;

  editor.Commands.add('open-theme', {
    run() {
      if (panel) panel.style.display = 'block';
    },
    stop() {
      if (panel) panel.style.display = 'none';
    },
  });

  editor.on('load', () => {
    const sidebar = editor.getEl()?.querySelector('.gjs-pn-views-container');
    if (!sidebar) return;
    panel = document.createElement('div');
    panel.id = 'gjs-theme-panel';
    panel.style.display = 'none';
    sidebar.appendChild(panel);

    const root = createRoot(panel);
    root.render(<ThemePanel editor={editor} />);
    editor.on('destroy', () => unmountReactRootLater({ __reactRoot: root }));

    editor.Panels.addButton('views', {
      id: 'open-theme',
      command: 'open-theme',
      togglable: false,
      label: '<svg viewBox="0 0 24 24" style="width: 18px; height: 18px; fill: currentColor;"><path d="M12,2A10,10 0 0,0 2,12A10,10 0 0,0 12,22C13.1,22 14,21.1 14,20C14,19.4 13.8,18.9 13.4,18.6C13.1,18.2 12.9,17.8 12.9,17.3C12.9,16.4 13.6,15.7 14.5,15.7H16.7C19.6,15.7 22,13.3 22,10.4C22,5.8 17.5,2 12,2M6.5,12A1.5,1.5 0 0,1 5,10.5A1.5,1.5 0 0,1 6.5,9A1.5,1.5 0 0,1 8,10.5A1.5,1.5 0 0,1 6.5,12M9.5,8A1.5,1.5 0 0,1 8,6.5A1.5,1.5 0 0,1 9.5,5A1.5,1.5 0 0,1 11,6.5A1.5,1.5 0 0,1 9.5,8M14.5,8A1.5,1.5 0 0,1 13,6.5A1.5,1.5 0 0,1 14.5,5A1.5,1.5 0 0,1 16,6.5A1.5,1.5 0 0,1 14.5,8M17.5,12A1.5,1.5 0 0,1 16,10.5A1.5,1.5 0 0,1 17.5,9A1.5,1.5 0 0,1 19,10.5A1.5,1.5 0 0,1 17.5,12Z" /></svg>',
    });
  });
}
