import React, { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import { FileCode2, Upload, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { TEXT_IMPORT_EXTENSIONS, useImportTextToProject, type TextImportResult } from './useImportTextToProject';

interface TextImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** A class diagram from a SQL script or a UML drawing: a file, or its text pasted. */
export const TextImportDialog: React.FC<TextImportDialogProps> = ({ open, onOpenChange }) => {
  const { t } = useTranslation();
  const importText = useImportTextToProject();
  const fileInput = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [text, setText] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<TextImportResult | null>(null);

  const chooseFile = (chosen: File | undefined) => {
    if (!chosen || isImporting) return;
    const isKnown = TEXT_IMPORT_EXTENSIONS.some((extension) => chosen.name.toLowerCase().endsWith(extension));
    setFile(isKnown ? chosen : null);
    setError(isKnown ? '' : t('import.text.unknownFile', { name: chosen.name }));
  };

  const changeOpen = (next: boolean) => {
    if (isImporting) return;
    if (!next) {
      setFile(null);
      setText('');
      setError('');
      setResult(null);
    }
    onOpenChange(next);
  };

  const runImport = async () => {
    setError('');
    setIsImporting(true);
    try {
      const imported = await importText(file ?? new File([text], `${t('import.text.pastedTitle')}.txt`));
      if (imported.leftOut.length > 0) {
        setResult(imported);
      } else {
        toast.success(t('import.text.imported', { title: imported.title }));
        setFile(null);
        setText('');
        onOpenChange(false);
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : t('import.errors.unknownOccurred'));
    } finally {
      setIsImporting(false);
    }
  };

  if (result) {
    return (
      <Dialog open={open} onOpenChange={changeOpen}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{t('import.text.imported', { title: result.title })}</DialogTitle>
            <DialogDescription>{t('import.text.leftOut')}</DialogDescription>
          </DialogHeader>
          <ul className="max-h-[50vh] list-disc space-y-2 overflow-y-auto pl-5 text-sm [overflow-wrap:anywhere]">
            {result.leftOut.map((message) => (
              <li key={message}>{message}</li>
            ))}
          </ul>
          <DialogFooter>
            <Button onClick={() => changeOpen(false)} className="bg-brand text-brand-foreground hover:bg-brand-dark">
              {t('common.close')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogContent
        className="sm:max-w-xl"
        // Anywhere in the dialog: a file dropped beside the marked area would open in the browser instead.
        onDragOver={(event) => {
          event.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setIsDragging(false);
          chooseFile(event.dataTransfer.files[0]);
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('import.text.title')}</DialogTitle>
          <DialogDescription>{t('import.text.description')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <input
            ref={fileInput}
            type="file"
            hidden
            data-testid="text-import-file"
            accept={TEXT_IMPORT_EXTENSIONS.join(',')}
            onChange={(event) => {
              chooseFile(event.target.files?.[0]);
              event.target.value = ''; // the same file can be chosen again
            }}
          />
          {file ? (
            <div className="flex items-center gap-3 rounded-lg border border-border px-4 py-3">
              <FileCode2 className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate text-sm font-medium">{file.name}</span>
              <Button
                variant="ghost"
                size="icon"
                aria-label={t('import.text.removeFile')}
                disabled={isImporting}
                onClick={() => setFile(null)}
              >
                <X className="size-4" />
              </Button>
            </div>
          ) : (
            <>
              <button
                type="button"
                disabled={isImporting}
                onClick={() => fileInput.current?.click()}
                className={cn(
                  'flex w-full flex-col items-center gap-1 rounded-xl border-2 border-dashed p-6 text-center transition-colors hover:border-brand/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/40',
                  isDragging ? 'border-brand bg-brand/[0.06]' : 'border-border',
                )}
              >
                <Upload className="mb-1 size-6 text-muted-foreground" aria-hidden="true" />
                <span className="text-sm font-medium">{t('import.text.drop')}</span>
                <span className="text-xs text-muted-foreground">.sql, .puml, .plantuml, .drawio, .xml</span>
              </button>
              <div className="space-y-1.5">
                <Label htmlFor="text-import-pasted">{t('import.text.paste')}</Label>
                <Textarea
                  id="text-import-pasted"
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                  disabled={isImporting}
                  spellCheck={false}
                  placeholder={'CREATE TABLE customer (\n  id INTEGER PRIMARY KEY,\n  name VARCHAR(80) NOT NULL\n);'}
                  className="h-36 font-mono text-xs"
                />
              </div>
            </>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive [overflow-wrap:anywhere]">
              {error}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => changeOpen(false)} disabled={isImporting}>
            {t('common.cancel')}
          </Button>
          <Button
            onClick={() => void runImport()}
            disabled={isImporting || !(file || text.trim())}
            className="bg-brand text-brand-foreground hover:bg-brand-dark"
          >
            {isImporting ? t('assistant.import.importing') : t('assistant.import.import')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
