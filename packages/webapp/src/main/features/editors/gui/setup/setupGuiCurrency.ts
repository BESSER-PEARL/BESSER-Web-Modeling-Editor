import type { Editor } from 'grapesjs';

export const DEFAULT_CURRENCY = 'USD';

const KEY = 'besserCurrency';

/** The ISO 4217 code amounts are shown in, for the whole GUI. */
export const getGuiCurrency = (editor: Editor): string => editor.getModel().get(KEY) || DEFAULT_CURRENCY;

/** Set the currency and save the project. */
export function setGuiCurrency(editor: Editor, currency: string): void {
  editor.getModel().set(KEY, currency);
  void editor.store();
}

/** Keep the project's `currency` from load to save: GrapesJS drops the keys of a project it does not know. */
export function setupGuiCurrency(editor: Editor): void {
  editor.on('project:load', ({ project }) => editor.getModel().set(KEY, project.currency));
  editor.on('project:get', ({ project }) => {
    const currency = getGuiCurrency(editor);
    if (currency !== DEFAULT_CURRENCY) project.currency = currency;
  });
}
