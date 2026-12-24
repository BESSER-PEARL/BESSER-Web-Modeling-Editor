import React, { useCallback, useEffect, useState } from 'react';
import type { Component, Editor, Page } from 'grapesjs';
import { AlertTriangle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { descendants } from './defaultScreens';
import { nodeOf, pointLinkAt } from './navigation/pageLinks';
import { getClassMetadata, getScreenClasses } from './diagram-helpers';
import { listPageOf, removePage } from './screenAdditions';
import { parseSeries, type SeriesItem } from './traits/registerSeriesManagerTrait';
import { checkGuiModel, lostInColumn, lostInFilter, OPTIONAL_FIELDS, type GuiProblem } from './utils/checkGuiModel';
import { storeSetting } from './utils/componentSettings';
import { formatConditions, parseConditions } from './utils/conditions';
import { pluralize, readableLabel } from '../../../shared/utils/displayNames';
import { pageRoute } from './utils/pageUtils';
import { problemText } from './utils/problemText';
import { defaultTableColumns } from './utils/tableColumns';
import { readList } from './utils/traitValues';

/** The pages as they are saved, with the id of every component: a saved page leaves out the ids that no rule uses. */
export const liveModel = (editor: Editor) => ({
  pages: editor.Pages.getAll().map((page) => ({
    id: page.getId(), name: page.getName(), route_path: pageRoute(page), record_class: page.get('record_class' as any),
    frames: [{ component: withIds(page.getMainComponent()) }],
  })),
});
const withIds = (component: Component): object => ({
  type: component.get('type'),
  tagName: component.get('tagName'),
  content: component.get('content'),
  attributes: { ...component.getAttributes(), id: component.getId() },
  components: component.components().models.map(withIds),
});

/** A card is named after the class it counts, and leads to its list. */
function retitleCard(editor: Editor, card: Component, classId: string): void {
  const title = readableLabel(pluralize(getClassMetadata(classId)!.name));
  card.addAttributes({ 'metric-title': title });
  card.set('metric-title' as any, title);
  const list = listPageOf(editor.Pages.getAll(), classId);
  if (list && card.parent()?.get('type') === 'link') pointLinkAt(nodeOf(card.parent()!), list);
}

const changeSeries = (component: Component, change: (series: SeriesItem) => SeriesItem): void =>
  storeSetting(component, 'series', JSON.stringify(parseSeries(component.getAttributes().series).map(change)));

/** Let what a page shows of a deleted class show another one. */
function replaceClass(editor: Editor, page: Page, lost: string, classId: string): void {
  if (page.get('record_class' as any) === lost) page.set('record_class' as any, classId);
  descendants(page.getMainComponent()).forEach((component) => {
    const { 'data-source': source, series } = component.getAttributes();
    if (source === lost) {
      component.addAttributes({ 'data-source': classId });
      component.set('data-source' as any, classId);
      if (component.get('type') === 'table') storeSetting(component, 'columns', defaultTableColumns(classId));
      if (component.get('type') === 'metric-card') retitleCard(editor, component, classId);
    }
    if (parseSeries(series).some((one) => one['data-source'] === lost)) {
      changeSeries(component, (one) => (one['data-source'] === lost ? { ...one, 'data-source': classId } : one));
    }
  });
}

/** Let a setting name another relation or page; without a value it names none. */
function repairSetting(editor: Editor, component: Component, setting: string, value: string): void {
  const page = editor.Pages.get(value.replace(/^page:/, ''));
  if (setting === 'data-navigate-to' && page) pointLinkAt(nodeOf(component), page);
  // The settings of a button and a form are kept without "data-", and written as attributes by the component
  else if (setting.startsWith('data-')) component.set(setting.slice('data-'.length) as any, value);
  else storeSetting(component, setting, value);
}

/** The conditions without those on a lost field. A text that rows cannot show stays whole: its conditions are not known. */
function withoutField(source: unknown, filter: string, name: string): string {
  const conditions = parseConditions(filter);
  return conditions && lostInFilter(source, filter).includes(name) ? formatConditions(conditions.filter(({ field }) => field !== name)) : filter;
}

/** Take out the lost column, condition or setting, or else the whole component, with the link it leaves empty. */
function removeLost(component: Component, { setting = '', name }: GuiProblem): void {
  const { 'data-source': source, filter, series, [setting]: stored } = component.getAttributes();
  if (setting === 'columns' || setting === 'fields') {
    return storeSetting(component, setting, readList(stored).filter((column) => lostInColumn(source, column) !== name));
  }
  if (setting === 'filter') {
    if (filter) storeSetting(component, setting, withoutField(source, filter, name));
    if (series) changeSeries(component, (one) => (one.filter ? { ...one, filter: withoutField(one['data-source'], one.filter, name) } : one));
    return;
  }
  if (OPTIONAL_FIELDS.includes(setting)) return storeSetting(component, setting, '');
  const parent = component.parent();
  component.remove();
  if (parent?.get('type') === 'link' && parent.components().length === 0) parent.remove();
}

const CHOOSE: Partial<Record<GuiProblem['missing'], string>> = {
  relation: 'editors.gui.problems.chooseRelation', page: 'editors.gui.problems.choosePage', agent: 'editors.gui.problems.chooseAgent',
};

/** Says that pages name classes, fields, relations, pages or agents that were deleted or renamed, and offers to repair them. */
export const GuiProblems: React.FC<{ editor: Editor }> = ({ editor }) => {
  const { t } = useTranslation();
  const [problems, setProblems] = useState<GuiProblem[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const check = useCallback(() => setProblems(checkGuiModel(liveModel(editor))), [editor]);
  const hasProblems = problems.length > 0;

  useEffect(() => {
    check();
    editor.on('load', check);
    return () => void editor.off('load', check);
  }, [editor, check]);

  // Editing the pages makes no new problem, but it solves one
  useEffect(() => {
    if (!hasProblems) return;
    editor.on('storage:end:store', check);
    return () => void editor.off('storage:end:store', check);
  }, [editor, check, hasProblems]);

  if (!hasProblems) return null;

  const componentOf = ({ componentId }: GuiProblem, page: Page): Component | undefined =>
    descendants(page.getMainComponent()).find((component) => component.getId() === componentId);
  /** Whether the lost name can be taken out: not out of a filter that rows cannot show. */
  const canRemove = (problem: GuiProblem): boolean => {
    const page = editor.Pages.get(problem.pageId);
    const component = page && componentOf(problem, page);
    if (problem.setting !== 'filter' || !component) return true;
    const { 'data-source': source, filter, series } = component.getAttributes();
    return [{ 'data-source': source, filter }, ...parseSeries(series)]
      .every((one) => parseConditions(one.filter) !== null || !lostInFilter(one['data-source'], one.filter).includes(problem.name));
  };
  const show = (problem: GuiProblem) => {
    const page = editor.Pages.get(problem.pageId)!;
    editor.Pages.select(page);
    setIsOpen(false);
    const component = componentOf(problem, page);
    if (component) editor.select(component);
  };
  const repair = async (change: (page: Page) => unknown, { pageId }: GuiProblem) => {
    await change(editor.Pages.get(pageId)!);
    await editor.store();
    check();
  };

  // A table or a form without a page to open is of use; a link or a button is not
  const opensNothing = ({ setting }: GuiProblem) => setting === 'row-screen' || setting === 'data-success-screen';
  const choice = (label: string, options: { value: string; label: string }[], onChoose: (value: string) => void) => (
    <Select onValueChange={onChoose}>
      <SelectTrigger className="h-8 w-56" aria-label={label}><SelectValue placeholder={label} /></SelectTrigger>
      <SelectContent>
        {options.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}
      </SelectContent>
    </Select>
  );

  return (
    <>
      <div className="absolute bottom-3 left-3 z-20 flex items-center gap-2 rounded-full border border-warning/50 bg-background/95 py-1 pl-3 pr-1 text-xs shadow-sm" role="status">
        <AlertTriangle className="size-3.5 text-warning" aria-hidden="true" />
        <span>{t('editors.gui.problems.notice', { count: problems.length })}</span>
        <Button variant="ghost" size="sm" className="h-6 rounded-full px-2 text-xs" onClick={() => setIsOpen(true)}>
          {t('editors.gui.problems.review')}
        </Button>
      </div>
      <Dialog open={isOpen} onOpenChange={setIsOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('editors.gui.problems.title')}</DialogTitle>
            <DialogDescription>{t('editors.gui.problems.intro')}</DialogDescription>
          </DialogHeader>
          <ul className="max-h-[55vh] divide-y overflow-y-auto">
            {problems.map((problem) => (
              <li key={`${problem.pageId} ${problem.componentId} ${problem.missing} ${problem.setting} ${problem.name}`} className="space-y-2 py-3 text-sm">
                <p>{problemText(problem)}</p>
                <div className="flex flex-wrap items-center gap-2">
                  {problem.reference && choice(t('editors.gui.problems.chooseClass'),
                    getScreenClasses().map(({ value, label }) => ({ value, label: readableLabel(label) })),
                    (classId) => void repair((page) => replaceClass(editor, page, problem.reference!, classId), problem))}
                  {problem.choices && problem.choices.length > 0 && choice(
                    t(CHOOSE[problem.missing]!), problem.choices,
                    (value) => void repair((page) => repairSetting(editor, componentOf(problem, page)!, problem.setting!, value), problem))}
                  <Button variant="outline" size="sm" onClick={() => show(problem)}>{t('editors.gui.problems.show')}</Button>
                  {opensNothing(problem) ? (
                    <Button variant="outline" size="sm" onClick={() => void repair((page) => repairSetting(editor, componentOf(problem, page)!, problem.setting!, ''), problem)}>
                      {t('editors.gui.problems.openNoPage')}
                    </Button>
                  ) : !problem.isPage && canRemove(problem) && (
                    <Button variant="outline" size="sm" onClick={() => void repair((page) => removeLost(componentOf(problem, page)!, problem), problem)}>
                      {t('editors.gui.problems.remove')}
                    </Button>
                  )}
                  {problem.isWholePage && editor.Pages.getAll().length > 1 && (
                    <Button variant="outline" size="sm" onClick={() => void repair((page) => removePage(editor, page), problem)}>
                      {t('editors.gui.problems.removePage', { page: problem.page })}
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>
    </>
  );
};
