import type { Editor } from 'grapesjs';
import i18n from '@/main/shared/i18n';
import { getGuiCurrency, setGuiCurrency } from '../setup/setupGuiCurrency';

/** Every currency the browser can write, by name in the language of the editor. */
function currencyOptions(current: string): { value: string; label: string }[] {
  const names = new Intl.DisplayNames([i18n.language || 'en'], { type: 'currency' });
  const codes = new Set([...(Intl as any).supportedValuesOf('currency') as string[], current]);
  return Array.from(codes, (code) => ({ value: code, label: `${names.of(code)} (${code})` }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

/** The trait type `currency`: the one currency of the app, so it writes to the project and not to the component. */
export function registerCurrencyTrait(editor: Editor, onChange: () => void): void {
  editor.TraitManager.addType('currency', {
    eventCapture: [],
    createInput() {
      const select = document.createElement('select');
      const current = getGuiCurrency(editor);
      currencyOptions(current).forEach(({ value, label }) =>
        select.add(new Option(label, value, false, value === current)));
      select.addEventListener('change', (event) => {
        event.stopPropagation();
        setGuiCurrency(editor, select.value);
        onChange();
      });
      const hint = document.createElement('div');
      hint.className = 'trait-hint';
      hint.textContent = i18n.t('editors.gui.traits.currencyHint');
      const el = document.createElement('div');
      el.append(select, hint);
      return el;
    },
  } as never);
}

export const currencyTrait = () => ({ type: 'currency', name: 'currency', label: i18n.t('editors.gui.traits.currency') });
