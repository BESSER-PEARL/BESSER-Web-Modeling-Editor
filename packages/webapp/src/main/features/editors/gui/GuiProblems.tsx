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
import { listPageOf, removePage, setColumns } from './screenAdditions';
import { checkGuiModel, lostColumns, type GuiProblem } from './utils/checkGuiModel';
import { pluralize, readableLabel } from './utils/displayNames';
import { pageRoute } from './utils/pageUtils';
import { problemText } from './utils/problemText';
import { defaultTableColumns } from './utils/tableColumns';

/** The pages as they are saved, with the id of every component: a saved page leaves out the ids that no rule uses. */
const liveModel = (editor: Editor) => ({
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

/** Let what a page shows of a deleted class show another one. */
function replaceClass(editor: Editor, page: Page, lost: string, classId: string): void {
  if (page.get('record_class' as any) === lost) page.set('record_class' as any, classId);
  descendants(page.getMainComponent()).forEach((component) => {
    const { 'data-source': source, series } = component.getAttributes();
    if (source === lost) {
      component.addAttributes({ 'data-source': classId });
      component.set('data-source' as any, classId);
      if (component.get('type') === 'table') setColumns(component, defaultTableColumns(classId));
      if (component.get('type') === 'metric-card') retitleCard(editor, component, classId);
    }
    if (typeof series === 'string' && series.includes(lost)) component.addAttributes({ series: series.split(lost).join(classId) });
  });
}

/** Let a setting name another relation or page; without a value it names none. */
function repairSetting(editor: Editor, component: Component, setting: string, value: string): void {
  const page = editor.Pages.get(value.replace(/^page:/, ''));
  if (setting === 'data-navigate-to' && page) pointLinkAt(nodeOf(component), page);
  // The settings of a button and a form are kept without "data-"
  else component.set(setting.replace(/^data-/, '') as any, value);
}

/** Take the lost columns out of a table or record, or the whole component off the page, with the link it leaves empty. */
function removeLost(component: Component, { missing }: GuiProblem): void {
  const attributes = component.getAttributes();
  const key = ['columns', 'fields'].find((name) => Array.isArray(attributes[name]));
  if (missing === 'field' && key) {
    const lost = lostColumns(attributes['data-source'], attributes[key]);
    const kept = attributes[key].filter((column: object) => !lost.includes(column));
    component.addAttributes({ [key]: kept });
    component.set(key as any, kept);
    return;
  }
  const parent = component.parent();
  component.remove();
  if (parent?.get('type') === 'link' && parent.components().length === 0) parent.remove();
}

/** Says that pages name classes, fields, relations or pages that were deleted or renamed, and offers to repair them. */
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
                    t(problem.missing === 'page' ? 'editors.gui.problems.choosePage' : 'editors.gui.problems.chooseRelation'), problem.choices,
                    (value) => void repair((page) => repairSetting(editor, componentOf(problem, page)!, problem.setting!, value), problem))}
                  <Button variant="outline" size="sm" onClick={() => show(problem)}>{t('editors.gui.problems.show')}</Button>
                  {opensNothing(problem) ? (
                    <Button variant="outline" size="sm" onClick={() => void repair((page) => repairSetting(editor, componentOf(problem, page)!, problem.setting!, ''), problem)}>
                      {t('editors.gui.problems.openNoPage')}
                    </Button>
                  ) : !problem.isPage && (
                    <Button variant="outline" size="sm" onClick={() => void repair((page) => removeLost(componentOf(problem, page)!, problem), problem)}>
                      {t('editors.gui.problems.remove')}
                    </Button>
                  )}
                  {problem.isWholePage && (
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
