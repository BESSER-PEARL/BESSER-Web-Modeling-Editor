/** Preview: the page without the editor around it. Menu links and buttons lead to the other pages, as in the app. */
import type { Editor, Page } from 'grapesjs';
import i18n from '@/main/shared/i18n';
import { buildNavigationGraph } from '../navigation/navigationGraph';

/** The page that the link or button around an element of the canvas opens. */
export function pageBehind(editor: Editor, element: Element): Page | undefined {
  const from = editor.Pages.getSelected()?.getId();
  const { links } = buildNavigationGraph(editor.Pages.getAll());
  for (let el: Element | null = element; el; el = el.parentElement) {
    const link = links.find(({ fromPageId, componentId }) => fromPageId === from && componentId === el!.id);
    // A form opens its page from its button, a table from a row: not from everything in them
    const part = el.matches('form') ? 'button' : el.querySelector('tbody') && 'tbody tr';
    if (link && part && !element.closest(part)) continue;
    if (link) return link.toPageId ? editor.Pages.get(link.toPageId) ?? undefined : undefined;
  }
  return undefined;
}

export function setupPreview(editor: Editor): void {
  let exit: HTMLButtonElement | undefined;
  let startPage: Page | null | undefined;
  const follow = (event: Event) => {
    // The canvas is an iframe with its own Element class, so no instanceof.
    const target = event.target as Element | null;
    if (!target?.closest) return;
    if (target.closest('a[href]')) event.preventDefault();
    const page = pageBehind(editor, target);
    if (page) editor.Pages.select(page);
  };
  const leaveOnEscape = (event: KeyboardEvent) => {
    if (event.key === 'Escape') editor.stopCommand('preview');
  };
  const listen = (on: boolean) => {
    const canvas = editor.Canvas.getDocument();
    const method = on ? 'addEventListener' : 'removeEventListener';
    canvas?.[method]('click', follow, true);
    canvas?.[method]('keydown', leaveOnEscape as EventListener);
  };

  editor.on('command:run:preview', () => {
    startPage = editor.Pages.getSelected();
    listen(true);
    document.addEventListener('keydown', leaveOnEscape);
    exit = document.createElement('button');
    exit.type = 'button';
    exit.className = 'gui-exit-preview';
    exit.textContent = i18n.t('editors.gui.toolbar.exitPreview');
    exit.addEventListener('click', () => editor.stopCommand('preview'));
    editor.getEl()?.appendChild(exit);
  });
  editor.on('command:stop:preview', () => {
    listen(false);
    document.removeEventListener('keydown', leaveOnEscape);
    exit?.remove();
    // GrapesJS selects again what was selected, also when that is on another page now.
    if (editor.Pages.getSelected() !== startPage) editor.select();
  });
  // Another page is another canvas document, which the canvas gives only once the page is selected.
  editor.on('canvas:frame:load:body page:select', () => editor.Commands.isActive('preview') && listen(true));
  // GrapesJS turns selecting on again for a new or resized canvas.
  editor.on('frame:updated', () => {
    if (editor.Commands.isActive('preview')) editor.getModel().stopDefault();
  });
  editor.on('destroy', () => document.removeEventListener('keydown', leaveOnEscape));
}
