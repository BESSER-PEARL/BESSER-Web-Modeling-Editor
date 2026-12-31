import React, { useState } from 'react';
import type { Editor, Page } from 'grapesjs';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { standaloneClassIds } from './defaultScreens';
import { getScreenClasses } from './diagram-helpers';
import { findAdditions, hasContent, type Addition } from './screenAdditions';
import { pagesOfClasses, type PageOfClass, type PageRename } from './screenRenames';
import { inheritedNaming, NO_NAMING, pageNamesOf, type NamingMode, type ScreenNaming } from './screenNames';
import { readableLabel } from '../../../shared/utils/displayNames';

/** What the user asked for. */
export type ScreensRequest =
  /** `naming`: what the pages are called, when that is not what the classes are (else as the classes are, or in `add` as the pages there). */
  | { kind: 'create'; classIds: string[]; naming?: ScreenNaming }
  /** `renames`: the pages there are that get another name; `additions` can be empty then. */
  | { kind: 'add'; additions: Addition[]; naming?: ScreenNaming; renames?: PageRename[] }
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
const NAMING_MODES: NamingMode[] = ['default', 'prefix', 'suffix'];

/** The same naming without what makes no difference: a word without a mode or a blank name. The word is kept as typed. */
const normalized = ({ mode, text, custom }: ScreenNaming): ScreenNaming => {
  const hasWord = text.trim() !== '';
  return {
    mode: hasWord ? mode : 'default',
    text: hasWord && mode !== 'default' ? text : '',
    custom: Object.fromEntries(Object.entries(custom).filter(([, name]) => name.trim()).map(([id, name]) => [id, name.trim()])),
  };
};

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
    return {
      hasPages, pagesCount: pages.length,
      choices: hasPages ? findAdditions(editor) : all, all, classes: getScreenClasses(),
      // The classes that have a page, with the name it has
      named: hasPages ? pagesOfClasses(editor) : [],
      pageNames: pages.map((page) => page.getName()),
      // New pages are called as the pages there are, unless the user says otherwise
      inherited: inheritedNaming(pages),
    };
  });
  const [chosen, setChosen] = useState(() => start.choices.filter((choice) => choice.suggested).map((choice) => choice.id));
  const [naming, setNaming] = useState<ScreenNaming>(start.inherited);
  const [classId, setClassId] = useState(start.all[0]?.id ?? '');
  // The names the user typed for pages there are, by class id
  const [renamed, setRenamed] = useState<Record<string, string>>({});
  const mode = start.all.length === 0 ? 'none' : !start.hasPages ? 'create' : fillOpenPage ? 'fill' : 'add';

  const request = (what: ScreensRequest) => {
    onClose();
    onRequest(what);
  };
  // The pages that the chosen classes get now, each with a name the user can change
  const classOf = (choice: Addition) => {
    const classId = mode === 'create' ? choice.id : choice.id.slice(choice.id.indexOf(':') + 1);
    return start.classes.find(({ value }) => value === classId);
  };
  // A page that is filled keeps its name
  const namedChoices = mode === 'fill' ? [] : start.choices.filter((choice) => ['screens', 'record'].includes(choice.kind) && chosen.includes(choice.id) && classOf(choice));
  const suggestedName = (choice: Addition): string => {
    const names = pageNamesOf(classOf(choice)!, { ...naming, custom: {} });
    return choice.kind === 'record' ? names.record[0] : names.list;
  };
  /** What the user chose, left out when it is what the request means without it. */
  const namingChosen = (): { naming?: ScreenNaming } => {
    const ids = namedChoices.filter(({ kind }) => kind === 'screens').map((choice) => classOf(choice)!.value);
    const chosenNaming = normalized({ ...naming, custom: Object.fromEntries(Object.entries(naming.custom).filter(([id]) => ids.includes(id))) });
    const implied = normalized(mode === 'add' ? start.inherited : NO_NAMING);
    return JSON.stringify(chosenNaming) === JSON.stringify(implied) ? {} : { naming: chosenNaming };
  };
  // The pages there are, each with its class: a word before or after the names proposes new names, a name typed in wins
  const existing = mode === 'add' ? start.named : [];
  const wordApplies = naming.mode !== 'default' && naming.text.trim() !== '';
  const proposedName = (row: PageOfClass): string => {
    const cls = start.classes.find(({ value }) => value === row.classId);
    if (!cls || !wordApplies || row.isCustom) return row.pageName;
    const names = pageNamesOf(cls, { ...naming, custom: {} });
    return row.hasTable ? names.list : names.record[0];
  };
  const shownName = (row: PageOfClass): string => renamed[row.classId] ?? proposedName(row);
  const renames: PageRename[] = existing.flatMap((row) => {
    const name = shownName(row).trim();
    if (!name || name === row.pageName) return [];
    const word = renamed[row.classId] === undefined && naming.mode !== 'default' ? { word: { mode: naming.mode, text: naming.text } } : {};
    return [{ classId: row.classId, name, ...word }];
  });
  // The names the pages would have: a name that two pages have is refused, as the pages could not be told apart
  const namesAfter = start.pageNames.map((name) => name.toLowerCase());
  renames.forEach(({ classId: id, name }) => {
    namesAfter[namesAfter.indexOf(start.named.find((one) => one.classId === id)!.pageName.toLowerCase())] = name.toLowerCase();
  });
  const isTaken = (id: string): boolean => {
    const name = renames.find((one) => one.classId === id)?.name.toLowerCase();
    return name !== undefined && namesAfter.filter((other) => other === name).length > 1;
  };
  const hasTakenName = renames.some(({ classId: id }) => isTaken(id));
  const confirm = () => {
    if (mode === 'fill') request({ kind: 'fill', page: editor.Pages.getSelected()!, classId });
    else if (mode === 'create') request({ kind: 'create', classIds: chosen, ...namingChosen() });
    else {
      request({
        kind: 'add', additions: start.choices.filter(({ id }) => chosen.includes(id)), ...namingChosen(), ...(renames.length > 0 && { renames }),
      });
    }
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

  const hasNames = namedChoices.length > 0 || existing.length > 0;
  const namesSection = hasNames && (
    <fieldset className="space-y-3 border-t pt-4 first:border-t-0 first:pt-0">
      <legend className="sr-only">{t('editors.gui.generateScreens.naming.title')}</legend>
      <div>
        <p className="text-sm font-medium">{t('editors.gui.generateScreens.naming.title')}</p>
        <p className="text-xs text-muted-foreground">{t('editors.gui.generateScreens.naming.intro')}</p>
      </div>
      <div className="flex gap-2">
        <Select value={naming.mode} onValueChange={(value) => setNaming((current) => ({ ...current, mode: value as NamingMode }))}>
          <SelectTrigger aria-label={t('editors.gui.generateScreens.naming.mode')}><SelectValue /></SelectTrigger>
          <SelectContent>
            {NAMING_MODES.map((one) => <SelectItem key={one} value={one}>{t(`editors.gui.generateScreens.naming.modes.${one}`)}</SelectItem>)}
          </SelectContent>
        </Select>
        {naming.mode !== 'default' && (
          <Input
            aria-label={t('editors.gui.generateScreens.naming.word')}
            placeholder={t('editors.gui.generateScreens.naming.word')}
            value={naming.text}
            onChange={(event) => setNaming((current) => ({ ...current, text: event.target.value }))}
          />
        )}
      </div>
      {naming.mode !== 'default' && <p className="-mt-1 text-xs text-muted-foreground">{t('editors.gui.generateScreens.naming.wordHint')}</p>}
      {namedChoices.length > 0 && (
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] items-center gap-x-3 gap-y-2 text-sm">
          <span className="text-xs font-medium text-muted-foreground">{t('editors.gui.generateScreens.naming.className')}</span>
          <span className="text-xs font-medium text-muted-foreground">{t('editors.gui.generateScreens.naming.pageName')}</span>
          {namedChoices.map((choice) => {
            const classId = classOf(choice)!.value;
            return (
              <React.Fragment key={choice.id}>
                <Label htmlFor={`name-${choice.id}`} className="font-normal">{choice.label}</Label>
                <Input
                  id={`name-${choice.id}`}
                  aria-label={t('editors.gui.generateScreens.naming.pageNameFor', { name: choice.label })}
                  placeholder={suggestedName(choice)}
                  // The name of a page for one record follows from the name of the table: only a table is named here
                  readOnly={choice.kind === 'record'}
                  value={choice.kind === 'record' ? suggestedName(choice) : naming.custom[classId] ?? suggestedName(choice)}
                  onChange={(event) => setNaming((current) => ({ ...current, custom: { ...current.custom, [classId]: event.target.value } }))}
                />
              </React.Fragment>
            );
          })}
        </div>
      )}
      {existing.length > 0 && (
        <div className="space-y-2">
          <div>
            <p className="text-sm font-medium">{t('editors.gui.generateScreens.naming.currentTitle')}</p>
            <p className="text-xs text-muted-foreground">{t('editors.gui.generateScreens.naming.currentIntro')}</p>
          </div>
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] items-center gap-x-3 gap-y-2 text-sm">
            <span className="text-xs font-medium text-muted-foreground">{t('editors.gui.generateScreens.naming.className')}</span>
            <span className="text-xs font-medium text-muted-foreground">{t('editors.gui.generateScreens.naming.pageName')}</span>
            {existing.map((row) => (
              <React.Fragment key={row.classId}>
                <Label htmlFor={`current-name-${row.classId}`} className="font-normal">{readableLabel(row.className)}</Label>
                <div>
                  <Input
                    id={`current-name-${row.classId}`}
                    aria-label={t('editors.gui.generateScreens.naming.currentPageNameFor', { name: readableLabel(row.className) })}
                    aria-invalid={isTaken(row.classId) || undefined}
                    value={shownName(row)}
                    onChange={(event) => setRenamed((current) => ({ ...current, [row.classId]: event.target.value }))}
                  />
                  {isTaken(row.classId) && <p className="mt-1 text-xs text-destructive">{t('editors.gui.generateScreens.naming.nameTakenShort')}</p>}
                </div>
              </React.Fragment>
            ))}
          </div>
        </div>
      )}
    </fieldset>
  );
  const isUpToDate = mode === 'add' && start.choices.length === 0;
  const canConfirm = mode === 'fill' || ((chosen.length > 0 || renames.length > 0) && !hasTakenName);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent {...(mode === 'add' && { 'aria-describedby': undefined })}>
        <DialogHeader>
          <DialogTitle>{t(`editors.gui.generateScreens.title.${mode}`)}</DialogTitle>
          {mode !== 'add' && <DialogDescription>{t(`editors.gui.generateScreens.intro.${mode}`)}</DialogDescription>}
        </DialogHeader>

        {mode === 'fill' && (
          <Select value={classId} onValueChange={setClassId}>
            <SelectTrigger aria-label={t('editors.gui.generateScreens.class')}><SelectValue /></SelectTrigger>
            <SelectContent>
              {start.all.map(({ id, label }) => <SelectItem key={id} value={id}>{label}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
        {(mode === 'create' || mode === 'add') && (
          <div className="max-h-[45vh] space-y-5 overflow-y-auto pr-1">
            {GROUPS.map(list)}
            {namesSection}
          </div>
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
          <Button variant="outline" onClick={onClose}>{t(mode === 'none' || (isUpToDate && start.named.length === 0) ? 'common.close' : 'common.cancel')}</Button>
          {mode !== 'none' && (!isUpToDate || start.named.length > 0) && (
            <Button onClick={confirm} disabled={!canConfirm}>
              {t(`editors.gui.generateScreens.confirm.${mode === 'add' && chosen.length === 0 ? 'rename' : mode}`)}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
