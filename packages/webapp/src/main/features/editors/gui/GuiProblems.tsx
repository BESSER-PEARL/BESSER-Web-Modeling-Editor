import React, { useCallback, useEffect, useState } from 'react';
import type { Component, Editor, Page } from 'grapesjs';
import { AlertTriangle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { descendants } from './defaultScreens';
import { getScreenClasses } from './diagram-helpers';
import { removePage } from './screenAdditions';
import { checkGuiModel, type GuiProblem } from './utils/checkGuiModel';
import { readableLabel } from './utils/displayNames';
import { problemText } from './utils/problemText';

/** Says that pages show classes or fields that the class diagram does not have any more, and offers to repair them. */
export const GuiProblems: React.FC<{ editor: Editor }> = ({ editor }) => {
  const { t } = useTranslation();
  const [problems, setProblems] = useState<GuiProblem[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const check = useCallback(() => setProblems(checkGuiModel(editor.getProjectData())), [editor]);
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

  const pageOf = (problem: GuiProblem): Page => editor.Pages.get(problem.pageId)!;
  const componentOf = (problem: GuiProblem): Component | undefined =>
    descendants(pageOf(problem).getMainComponent()).find((component) => problem.componentId && component.getId() === problem.componentId);

  const show = (problem: GuiProblem) => {
    editor.Pages.select(pageOf(problem));
    setIsOpen(false);
    const component = componentOf(problem);
    if (component) editor.select(component);
  };
  const repair = async (change: () => unknown) => {
    await change();
    await editor.store();
    check();
  };
  const chooseClass = (problem: GuiProblem, classId: string) => {
    const component = componentOf(problem);
    if (!component) pageOf(problem).set('record_class' as any, classId);
    else {
      component.addAttributes({ 'data-source': classId });
      component.set('data-source' as any, classId);
    }
  };
  // A chart keeps its class in each series, a button in its method: those are chosen in the settings
  const canChooseClass = (problem: GuiProblem): boolean =>
    problem.missing === 'class' && (!problem.componentId || Boolean(componentOf(problem)?.getAttributes()['data-source']));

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
            {problems.map((problem, index) => (
              <li key={index} className="space-y-2 py-3 text-sm">
                <p>{problemText(problem)}</p>
                <div className="flex flex-wrap items-center gap-2">
                  {canChooseClass(problem) && (
                    <Select onValueChange={(classId) => void repair(() => chooseClass(problem, classId))}>
                      <SelectTrigger className="h-8 w-56" aria-label={t('editors.gui.problems.chooseClass')}>
                        <SelectValue placeholder={t('editors.gui.problems.chooseClass')} />
                      </SelectTrigger>
                      <SelectContent>
                        {getScreenClasses().map(({ value, label }) => <SelectItem key={value} value={value}>{readableLabel(label)}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  )}
                  <Button variant="outline" size="sm" onClick={() => show(problem)}>{t('editors.gui.problems.show')}</Button>
                  {problem.missing === 'class' && editor.Pages.getAll().length > 1 && (
                    <Button variant="outline" size="sm" onClick={() => void repair(() => removePage(editor, pageOf(problem)))}>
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
