import i18n from '@/main/shared/i18n';
import type { ModelNews } from '../modelNews';
import type { GuiProblem } from './checkGuiModel';

/** A problem of a page as a sentence. */
export function problemText({ page, isPage, widget, missing, name }: GuiProblem): string {
  const values = { page, name, widget: widget ? `"${widget}"` : i18n.t('editors.gui.problems.component') };
  if (isPage) return i18n.t('editors.gui.problems.pageClass', values);
  if (missing === 'value' || missing === 'relation' || missing === 'page' || missing === 'agent') return i18n.t(`editors.gui.problems.${missing}`, values);
  if (missing === 'field') return i18n.t(name ? 'editors.gui.problems.field' : 'editors.gui.problems.someField', values);
  return i18n.t(missing === 'class' ? 'editors.gui.problems.class' : 'editors.gui.problems.method', values);
}

/** What one deletion leaves behind in several places is one entry: a field or a value, of one class or enumeration. */
export const groupProblems = (problems: GuiProblem[]): GuiProblem[][] => [...problems.reduce((groups, problem, index) => {
  const { missing, of, called } = problem;
  const key = (missing === 'field' || missing === 'value') && of && called ? JSON.stringify([missing, of, called]) : String(index);
  return groups.set(key, [...(groups.get(key) ?? []), problem]);
}, new Map<string, GuiProblem[]>()).values()];

/** The problems of one group as a sentence. */
export function groupText(group: GuiProblem[]): string {
  if (group.length === 1) return problemText(group[0]);
  const [{ missing, name, ownName }] = group;
  const pages = [...new Set(group.map(({ page }) => page))].join(', ');
  return i18n.t(`editors.gui.problems.${missing === 'value' ? 'valueOn' : 'fieldOn'}`, { name: ownName ?? name, pages });
}

/** Something new in the class diagram that no page shows, as a sentence. */
export const newsText = ({ kind, owner, name }: ModelNews): string => i18n.t(`editors.gui.news.${kind}`, { owner, name });
