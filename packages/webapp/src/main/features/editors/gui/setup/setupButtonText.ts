import type { Component, Editor } from 'grapesjs';
import i18n from '@/main/shared/i18n';

const NAME = 'button-text';

/**
 * Give a plain <button>, as the assistant writes them, a Text setting. Its text cannot be edited on the canvas: browsers
 * do not type into a button. The palette's own button has the setting already.
 */
export function setupButtonText(editor: Editor): void {
  editor.on('component:selected', (component: Component) => {
    if (component.get('tagName') !== 'button' || component.get('type') === 'action-button') return;
    const children = component.components();
    const holdsOnlyText = children.length ? children.every((child: Component) => child.is('textnode')) : true;
    if (!holdsOnlyText || component.getTrait(NAME)) return;
    component.addTrait({
      type: 'text',
      name: NAME,
      label: i18n.t('editors.gui.traits.buttonLabel'),
      getValue: () => [component, ...children.models].map((part) => part.get('content') ?? '').join(''),
      setValue: ({ value }: { value: string }) => {
        component.components({ type: 'textnode', content: value } as any);
      },
    } as any, { at: 0 });
  });
}
