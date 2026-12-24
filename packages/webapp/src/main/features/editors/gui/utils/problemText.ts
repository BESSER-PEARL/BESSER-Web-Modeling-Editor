import i18n from '@/main/shared/i18n';
import type { GuiProblem } from './checkGuiModel';

/** A problem of a page as a sentence. */
export function problemText({ page, isPage, widget, missing, name }: GuiProblem): string {
  const values = { page, name, widget: widget ? `"${widget}"` : i18n.t('editors.gui.problems.component') };
  if (isPage) return i18n.t('editors.gui.problems.pageClass', values);
  if (missing === 'relation' || missing === 'page' || missing === 'agent') return i18n.t(`editors.gui.problems.${missing}`, values);
  if (missing === 'field') return i18n.t(name ? 'editors.gui.problems.field' : 'editors.gui.problems.someField', values);
  return i18n.t(missing === 'class' ? 'editors.gui.problems.class' : 'editors.gui.problems.method', values);
}
