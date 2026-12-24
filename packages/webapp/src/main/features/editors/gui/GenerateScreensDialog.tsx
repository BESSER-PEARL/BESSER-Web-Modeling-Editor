import React, { useState } from 'react';
import type { Editor, Page } from 'grapesjs';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { standaloneClassIds } from './defaultScreens';
import { getScreenClasses } from './diagram-helpers';
import { findAdditions, hasContent, type Addition } from './screenAdditions';
import { readableLabel } from '../../../shared/utils/displayNames';

/** What the user asked for. */
export type ScreensRequest =
  | { kind: 'create'; classIds: string[] }
  | { kind: 'add'; additions: Addition[] }
  | { kind: 'fill'; page: Page; classId: string }
  | { kind: 'restore' };

interface GenerateScreensDialogProps {
  editor: Editor;
  /** Only the open page, which is empty, is to be filled. */
  fillOpenPage: boolean;
  canRestore: boolean;
  onClose: () => void;
  onRequest: (request: ScreensRequest) => void;
}

const GROUPS: Addition['kind'][] = ['screens', 'record', 'related', 'columns'];

/** Makes pages from the class diagram: all of them, those that are missing, or the content of one empty page. */
export const GenerateScreensDialog: React.FC<GenerateScreensDialogProps> = ({ editor, fillOpenPage, canRestore, onClose, onRequest }) => {
  const { t } = useTranslation();
  // Read once: the dialog is mounted when it opens
  const [start] = useState(() => {
    const pages = editor.Pages.getAll();
    const hasPages = pages.some(hasContent);
    const standalone = standaloneClassIds();
    const all = getScreenClasses().map((cls): Addition => ({
      id: cls.value, kind: 'screens', label: readableLabel(cls.label), names: cls.partOf.map(readableLabel), isLink: cls.isLink,
      suggested: standalone.includes(cls.value),
    }));
    return { hasPages, pagesCount: pages.length, choices: hasPages ? findAdditions(editor) : all, all };
  });
  const [chosen, setChosen] = useState(() => start.choices.filter((choice) => choice.suggested).map((choice) => choice.id));
  const [classId, setClassId] = useState(start.all[0]?.id ?? '');
  const mode = start.all.length === 0 ? 'none' : !start.hasPages ? 'create' : fillOpenPage ? 'fill' : 'add';

  const request = (what: ScreensRequest) => {
    onClose();
    onRequest(what);
  };
  const confirm = () => {
    if (mode === 'fill') request({ kind: 'fill', page: editor.Pages.getSelected()!, classId });
    else if (mode === 'create') request({ kind: 'create', classIds: chosen });
    else request({ kind: 'add', additions: start.choices.filter(({ id }) => chosen.includes(id)) });
  };

  const hint = ({ kind, names, isLink }: Addition): string => {
    if (kind !== 'screens') return names.join(', ');
    if (isLink) return t('editors.gui.generateScreens.isLink');
    return names.length > 0 ? t('editors.gui.generateScreens.partOf', { names: names.join(', ') }) : '';
  };
  const list = (kind: Addition['kind']) => {
    const choices = start.choices.filter((choice) => choice.kind === kind);
    if (choices.length === 0) return null;
    return (
      <fieldset key={kind} className="space-y-2">
        <legend className="mb-1 text-sm font-medium">{t(`editors.gui.generateScreens.groups.${kind}`)}</legend>
        {choices.map((choice) => (
          <div key={choice.id} className="flex items-start gap-2">
            <Checkbox
              id={`screens-${choice.id}`}
              className="mt-0.5"
              checked={chosen.includes(choice.id)}
              onCheckedChange={(checked) => setChosen((ids) => (checked ? [...ids, choice.id] : ids.filter((id) => id !== choice.id)))}
            />
            <Label htmlFor={`screens-${choice.id}`} className="font-normal leading-snug">
              {choice.label}
              {hint(choice) && <span className="block text-xs text-muted-foreground">{hint(choice)}</span>}
            </Label>
          </div>
        ))}
      </fieldset>
    );
  };

  const isUpToDate = mode === 'add' && start.choices.length === 0;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t(`editors.gui.generateScreens.title.${mode}`)}</DialogTitle>
          <DialogDescription>
            {t(isUpToDate ? 'editors.gui.generateScreens.upToDate' : `editors.gui.generateScreens.intro.${mode}`)}
          </DialogDescription>
        </DialogHeader>

        {mode === 'fill' && (
          <Select value={classId} onValueChange={setClassId}>
            <SelectTrigger aria-label={t('editors.gui.generateScreens.class')}><SelectValue /></SelectTrigger>
            <SelectContent>
              {start.all.map(({ id, label }) => <SelectItem key={id} value={id}>{label}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
        {(mode === 'create' || (mode === 'add' && !isUpToDate)) && (
          <div className="max-h-[45vh] space-y-5 overflow-y-auto pr-1">{GROUPS.map(list)}</div>
        )}
        {mode === 'add' && (
          <div className="rounded-md border p-3 text-sm">
            <p className="text-muted-foreground">{t('editors.gui.generateScreens.replaceHint')}</p>
            <Button variant="link" className="h-auto p-0 text-sm" onClick={() => request({ kind: 'create', classIds: standaloneClassIds() })}>
              {t('editors.gui.generateScreens.replace', { count: start.pagesCount })}
            </Button>
          </div>
        )}
        {canRestore && (
          <Button variant="link" className="h-auto justify-start p-0 text-sm" onClick={() => request({ kind: 'restore' })}>
            {t('editors.gui.generateScreens.restore')}
          </Button>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{t(isUpToDate || mode === 'none' ? 'common.close' : 'common.cancel')}</Button>
          {mode !== 'none' && !isUpToDate && (
            <Button onClick={confirm} disabled={mode !== 'fill' && chosen.length === 0}>
              {t(`editors.gui.generateScreens.confirm.${mode}`)}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
