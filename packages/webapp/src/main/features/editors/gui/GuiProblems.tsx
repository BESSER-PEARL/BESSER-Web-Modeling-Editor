import React, { useCallback, useEffect, useState } from 'react';
import type { Component, Editor, Page } from 'grapesjs';
import { AlertTriangle, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { descendants } from './defaultScreens';
import { nodeOf, pointLinkAt } from './navigation/pageLinks';
import { getClassMetadata, getEnumerationLiterals, getScreenClasses } from './diagram-helpers';
import { listPageOf, removePage } from './screenAdditions';
import { switchVariant } from './setup/setupPageSystem';
import { parseSeries, type SeriesItem } from './traits/registerSeriesManagerTrait';
import { changeReferences, followModel, MODEL_FOLLOWED, modelNamesOf } from './followModel';
import { dismissNews, findNews, pagesOf, showNews, type ModelNews } from './modelNews';
import { checkGuiModel, fieldOnPages, type GuiProblem } from './utils/checkGuiModel';
import { resolveClassId } from './utils/chartBinding';
import { storeSetting } from './utils/componentSettings';
import { formatConditions, parseConditions } from './utils/conditions';
import type { ModelNames } from '../../../shared/types/project';
import { VERSION_FIELDS } from '../../../shared/utils/buildWebAppVersions';
import { pluralize, readableLabel } from '../../../shared/utils/displayNames';
import { nameOnPages } from './utils/modelNames';
import { pageRoute } from './utils/pageUtils';
import { attributeAt, OPTIONAL_FIELDS, readOptions, writeOptions, type Place } from './utils/references';
import { groupProblems, groupText, newsText } from './utils/problemText';
import { defaultTableColumns } from './utils/tableColumns';
import { readList } from './utils/traitValues';

/** The pages as they are saved, with the id of every component: a saved page leaves out the ids that no rule uses. */
export const liveModel = (editor: Editor) => ({
  modelNames: modelNamesOf(editor),
  pages: editor.Pages.getAll().map((page) => ({
    id: page.getId(), name: page.getName(), route_path: pageRoute(page), record_class: page.get('record_class' as any),
    ...Object.fromEntries(VERSION_FIELDS.map((field) => [field, page.get(field as any)])),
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

/** Whether a condition is on the lost field of the class, or compares a field of the enumeration with its lost value. */
const isLostIn = ({ missing, of, lost }: GuiProblem, classId: string, field: string, value: string): boolean =>
  (missing === 'value' ? value === lost && attributeAt(classId, field)?.type === of : field === lost && classId === of);

/** Puts a choice in the place of what is lost, wherever the component names it in that setting. */
function replaceLost(component: Component, page: Page, problem: GuiProblem, choice: string, known: ModelNames | undefined): void {
  const { setting, item, missing, of, lost } = problem;
  const isIt = (reference: string | undefined, at: Place) => reference === lost
    && (setting === 'filter' ? at.setting === setting || at.key === setting : at.setting === setting && at.item === item);
  const literal = missing === 'value' ? getEnumerationLiterals(of!)?.find(({ name }) => name === choice) : undefined;
  changeReferences(component, page, {
    source: (reference) => reference,
    field: (classId, field, at) => {
      if (missing !== 'field' || classId !== of || !isIt(field.id || field.name, at)) return field;
      const holdsBoth = ['columns', 'fields', 'data-field-name'].includes(at.setting) && at.key !== 'expression';
      const attribute = holdsBoth ? attributeAt(classId, choice) : undefined;
      return attribute ? { id: attribute.id, name: nameOnPages(known, attribute) } : { name: fieldOnPages(classId, choice, known) };
    },
    end: (classId, role, at) => (isIt(role, at) ? fieldOnPages(classId, choice, known) : role),
    method: (_, method, at) => (isIt(method, at) ? choice : method),
    value: (classId, field, value, at) => (missing === 'value' && isIt(value, at) && isLostIn(problem, classId, field, value)
      ? nameOnPages(known, literal ?? { id: '', name: choice }) : value),
  });
}

/** The conditions without those on what is lost; undefined when there are none, or when rows cannot show the filter. */
function withoutLost(filter: unknown, source: unknown, problem: GuiProblem): string | undefined {
  const classId = resolveClassId(source as string | undefined);
  const conditions = parseConditions(filter);
  const kept = conditions?.filter(({ field, op, value }) => !classId || (problem.missing === 'value' && op === 'contains') || !isLostIn(problem, classId, field, value));
  // One without it stays as it was written
  return kept && kept.length < conditions!.length ? formatConditions(kept) : undefined;
}

/** Whether the lost name can be taken out: not out of a filter that rows cannot show. */
function canRemove(component: Component, { setting, lost }: GuiProblem): boolean {
  if (setting !== 'filter' || !component) return true;
  const { filter, series } = component.getAttributes();
  return [filter, ...parseSeries(series).map((one) => one.filter)].every((one) => parseConditions(one) !== null || !String(one).includes(lost!));
}

/** Whether the component is nothing without what it lost, here or in the other problems of the group, and goes with it. */
function goesWith(component: Component, { setting = '', componentId }: GuiProblem, group: GuiProblem[]): boolean {
  if (['filter', 'data-options', 'data-default-value', 'columns', 'fields', ...OPTIONAL_FIELDS].includes(setting)) return false;
  // A chart or a map shows its other series or layers
  const isLost = (_: unknown, index: number) => group.some((one) => one.componentId === componentId && one.setting === setting && one.item === index);
  return !['series', 'map-layers'].includes(setting) || readList(component.getAttributes()[setting]).every(isLost);
}

/** Take out the lost column, condition, choice, layer or setting, or else the whole component, with the link it leaves empty. */
function removeLost(component: Component, problem: GuiProblem): void {
  const { setting = '', item, lost } = problem;
  const { 'data-source': source, filter, series, [setting]: stored } = component.getAttributes();
  if (setting === 'filter') {
    if (filter) storeSetting(component, setting, withoutLost(filter, source, problem) ?? filter);
    if (series) changeSeries(component, (one) => (one.filter ? { ...one, filter: withoutLost(one.filter, one['data-source'], problem) ?? one.filter } : one));
    return;
  }
  if (setting === 'data-options') return void component.set('select-options' as any, writeOptions(readOptions(stored).filter((option) => option !== lost)));
  if (setting === 'data-default-value') return void component.set('default-value' as any, '');
  if (OPTIONAL_FIELDS.includes(setting)) return storeSetting(component, setting, '');
  const rest = readList(stored).filter((_, index) => index !== item);
  if (setting === 'columns' || setting === 'fields') return storeSetting(component, setting, rest);
  if (!goesWith(component, problem, [problem])) return storeSetting(component, setting, JSON.stringify(rest));
  const parent = component.parent();
  component.remove();
  if (parent?.get('type') === 'link' && parent.components().length === 0) parent.remove();
}

const CHOOSE: Partial<Record<GuiProblem['missing'], string>> = {
  field: 'editors.gui.problems.chooseField', method: 'editors.gui.problems.chooseMethod', value: 'editors.gui.problems.chooseValue',
  relation: 'editors.gui.problems.chooseRelation', page: 'editors.gui.problems.choosePage', agent: 'editors.gui.problems.chooseAgent',
};

/** Says that pages name classes, fields, relations, pages or agents that were deleted or renamed, and offers to repair them. */
export const GuiProblems: React.FC<{ editor: Editor }> = ({ editor }) => {
  const { t } = useTranslation();
  const [problems, setProblems] = useState<GuiProblem[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [news, setNews] = useState<ModelNews[]>([]);
  const check = useCallback(() => {
    const model = liveModel(editor);
    setProblems(checkGuiModel(model));
    setNews(findNews(model));
  }, [editor]);
  const hasProblems = problems.length > 0;
  const hasNotice = hasProblems || news.length > 0;

  useEffect(() => {
    check();
    editor.on(`load ${MODEL_FOLLOWED}`, check);
    return () => void editor.off(`load ${MODEL_FOLLOWED}`, check);
  }, [editor, check]);

  // Editing the pages makes no new problem, but it solves one
  useEffect(() => {
    if (!hasNotice) return;
    editor.on('storage:end:store', check);
    return () => void editor.off('storage:end:store', check);
  }, [editor, check, hasNotice]);

  if (!hasNotice) return null;

  // The page can be deleted elsewhere while the list is open
  const componentOf = ({ componentId }: GuiProblem, page: Page | undefined): Component | undefined =>
    page && descendants(page.getMainComponent()).find((component) => component.getId() === componentId);
  const canRemoveNow = (problem: GuiProblem): boolean => {
    const component = componentOf(problem, editor.Pages.get(problem.pageId));
    return !problem.isPage && problem.version === undefined && (!component || canRemove(component, problem));
  };
  const show = (problem: GuiProblem) => {
    const page = editor.Pages.get(problem.pageId)!;
    editor.Pages.select(page);
    setIsOpen(false);
    if (problem.version !== undefined) {
      switchVariant(editor, page, problem.version);
      check();
    }
    const component = componentOf(problem, page);
    if (component) editor.select(component);
  };
  /**
   * From the last to the first: taking an entry out of a list moves those behind it. A version of a page that is not open
   * is repaired once it is shown. What waited for the name that is free now gets it.
   */
  const repair = async (change: (page: Page, problem: GuiProblem) => unknown, group: GuiProblem[]) => {
    for (const problem of group.filter(({ version }) => version === undefined).reverse()) await change(editor.Pages.get(problem.pageId)!, problem);
    if (modelNamesOf(editor)) followModel(editor);
    await editor.store();
    check();
  };

  const answer = async (one: ModelNews, isShown: boolean) => {
    if (isShown) await showNews(editor, one);
    else {
      dismissNews(editor, one);
      await editor.store();
    }
    check();
  };

  const choose = (group: GuiProblem[], value: string) => {
    const label = group[0].choices!.find((option) => option.value === value)!.label;
    return repair((page, problem) => {
      // A column names an attribute by its id, a form and a condition by its name
      const its = group.length > 1 ? problem.choices?.find((option) => option.label === label)?.value : value;
      const component = componentOf(problem, page);
      if (its === undefined || !component) return;
      if (problem.lost === undefined) repairSetting(editor, component, problem.setting!, its);
      else replaceLost(component, page, problem, its, modelNamesOf(editor));
    }, group);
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
      <div className="absolute bottom-3 left-3 z-20 flex items-center gap-2 rounded-full border max-sm:bottom-20 max-sm:right-3 max-sm:rounded-2xl bg-background/95 py-1 pl-3 pr-1 text-xs shadow-sm" role="status">
        {hasProblems ? <AlertTriangle className="size-3.5 text-warning" aria-hidden="true" /> : <Sparkles className="size-3.5 text-muted-foreground" aria-hidden="true" />}
        <span>{hasProblems ? t('editors.gui.problems.notice', { count: problems.length }) : t('editors.gui.news.notice', { count: news.length })}</span>
        <Button variant="ghost" size="sm" className="h-6 rounded-full px-2 text-xs" onClick={() => setIsOpen(true)}>
          {t('editors.gui.problems.review')}
        </Button>
      </div>
      <Dialog open={isOpen} onOpenChange={setIsOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t(hasProblems ? 'editors.gui.problems.title' : 'editors.gui.news.title')}</DialogTitle>
            <DialogDescription>{t(hasProblems ? 'editors.gui.problems.intro' : 'editors.gui.news.intro')}</DialogDescription>
          </DialogHeader>
          <ul className="max-h-[55vh] divide-y overflow-y-auto">
            {groupProblems(problems).map((group) => {
              const [problem] = group;
              const removable = group.filter(canRemoveNow);
              const isOpenPage = group.some(({ version }) => version === undefined);
              const goingWithIt = removable.map((one) => [componentOf(one, editor.Pages.get(one.pageId)), one] as const)
                .filter(([component, one]) => component && goesWith(component, one, removable));
              const going = new Set(goingWithIt.map(([component]) => component)).size;
              return (
                <li key={`${problem.pageId} ${problem.componentId} ${problem.missing} ${problem.setting} ${problem.item} ${problem.lost ?? problem.name}`} className="space-y-2 py-3 text-sm">
                  <p>{groupText(group)}</p>
                  <div className="flex flex-wrap items-center gap-2">
                    {isOpenPage && problem.reference && choice(t('editors.gui.problems.chooseClass'),
                      getScreenClasses().map(({ value, label }) => ({ value, label: readableLabel(label) })),
                      (classId) => void repair((page) => replaceClass(editor, page, problem.reference!, classId), group))}
                    {isOpenPage && problem.choices && problem.choices.length > 0 && choice(
                      t(CHOOSE[problem.missing]!), problem.choices, (value) => void choose(group, value))}
                    <Button variant="outline" size="sm" onClick={() => show(problem)}>{t('editors.gui.problems.show')}</Button>
                    {opensNothing(problem) && isOpenPage ? (
                      <Button variant="outline" size="sm" onClick={() => void repair((page) => repairSetting(editor, componentOf(problem, page)!, problem.setting!, ''), group)}>
                        {t('editors.gui.problems.openNoPage')}
                      </Button>
                    ) : removable.length > 0 && (
                      <Button variant="outline" size="sm" className="h-auto min-h-8 whitespace-normal text-left" onClick={() => void repair((page, one) => {
                        const component = componentOf(one, page);
                        if (component) removeLost(component, one);
                      }, removable)}>
                        {t(removable.length > 1 ? 'editors.gui.problems.removeAll' : 'editors.gui.problems.remove')}
                        {going > 0 && ` (${t('editors.gui.problems.parts', { count: going })})`}
                      </Button>
                    )}
                    {problem.isWholePage && editor.Pages.getAll().length > 1 && (
                      <Button variant="outline" size="sm" onClick={() => void repair((page) => removePage(editor, page), group)}>
                        {t('editors.gui.problems.removePage', { page: problem.page })}
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
            {news.map((one) => (
              <li key={one.id} className="space-y-2 py-3 text-sm">
                <p>{newsText(one)}</p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="outline" size="sm" className="h-auto min-h-8 whitespace-normal text-left" onClick={() => void answer(one, true)}>
                    {one.kind === 'class' ? t('editors.gui.news.addPages') : t('editors.gui.news.show', { pages: pagesOf(one) })}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => void answer(one, false)}>{t('editors.gui.news.notNow')}</Button>
                </div>
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>
    </>
  );
};
