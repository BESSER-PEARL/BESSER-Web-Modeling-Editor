import './recordFieldsTrait.css';
import type { Component, Editor } from 'grapesjs';
import i18n from '@/main/shared/i18n';
import { PROVIDER_NAMES, SIGN_IN_WAYS, signInAttributes, signInWays } from '../utils/signInWays';

/** The trait type `sign-in-ways`: a checkbox for each way to sign in. The last one stays, or nobody could sign in. */
export function registerSignInTrait(editor: Editor): void {
  const draw = (el: HTMLElement, component: Component) => {
    const chosen = signInWays(component.getAttributes());
    const rows = SIGN_IN_WAYS.map((way) => {
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.checked = chosen.includes(way);
      box.disabled = box.checked && chosen.length === 1;
      box.addEventListener('change', () => {
        component.addAttributes(signInAttributes(box.checked ? [...chosen, way] : chosen.filter((other) => other !== way)));
      });
      const row = document.createElement('label');
      row.append(box, way === 'password' ? i18n.t('editors.gui.login.userPassword') : PROVIDER_NAMES[way]);
      return row;
    });
    const hint = document.createElement('p');
    const hints = ['hint'];
    if (!chosen.includes('password')) hints.push('passwordStays');
    if (chosen.some((way) => way !== 'password')) hints.push('providerNeeds');
    hint.textContent = hints.map((key) => i18n.t(`editors.gui.login.${key}`)).join(' ');
    el.replaceChildren(...rows, hint);
  };

  editor.TraitManager.addType('sign-in-ways', {
    // The boxes store the ways themselves
    eventCapture: [],
    createInput: () => Object.assign(document.createElement('div'), { className: 'record-fields-choice sign-in-ways' }),
    onUpdate: ({ elInput, component }: { elInput: HTMLElement; component: Component }) => draw(elInput, component),
  } as never);
}

/** The setting is kept in two attributes: its value names both, so that a change of either draws it again. */
export const signInTrait = () => ({
  type: 'sign-in-ways', name: 'data-providers', label: i18n.t('editors.gui.login.ways'),
  getValue: ({ component }: { component: Component }) => signInWays(component.getAttributes()).join(','),
});
