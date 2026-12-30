import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useAppDispatch } from '../../app/store/hooks';
import { applyResyncThunk } from '../../app/store/workspaceSlice';
import { reportError } from '../../shared/services/errors/reportError';
import { getActiveDiagram, type BesserProject } from '../../shared/types/project';
import { affectedFiles, type AffectedFile } from '../../shared/traceability/resyncImpact';
import { isTraceabilityEnabled, loadProjectTrace } from '../../shared/traceability/traceStore';
import type { components } from '../../shared/api/generated/besser-openapi';
import {
  DatabaseSourceFields,
  deviationsOf,
  isDatabaseSourceComplete,
  requestDatabaseResync,
  type DatabaseSourceValue,
} from './DatabaseSourceFields';

type DbResyncResponse = components['schemas']['DbResyncResponse'];

interface ReSyncDialogProps {
  project: BesserProject;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Read the source of an imported project again and merge what changed into the class diagram: the source is given
 * again (a dump or a connection), the changes are shown first, and nothing is applied until the user accepts.
 */
export const ReSyncDialog: React.FC<ReSyncDialogProps> = ({ project, open, onOpenChange }) => {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const imported = project.sourceImport;
  const [source, setSource] = useState<DatabaseSourceValue>({ kind: imported?.kind ?? 'ddl', dialect: (imported?.dialect ?? 'mysql') as DatabaseSourceValue['dialect'], source: '' });
  const [result, setResult] = useState<DbResyncResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [affected, setAffected] = useState<AffectedFile[]>([]);

  if (!imported?.baseDiagram) return null;
  const base = imported.baseDiagram;

  const close = (next: boolean) => {
    if (!next) {
      setResult(null);
      setAffected([]);
    }
    onOpenChange(next);
  };

  const compare = async () => {
    const ours = getActiveDiagram(project, 'ClassDiagram')?.model as unknown as Record<string, unknown> | undefined;
    if (!ours) return;
    try {
      setBusy(true);
      const response = await requestDatabaseResync(source, base, ours, t('project.resync.failed'));
      setResult(response);
      // What the changes reach in the code generated before: by the trace links of the changed elements.
      setAffected(isTraceabilityEnabled(project) && !response.unchanged
        ? affectedFiles(await loadProjectTrace(project.id), response.changes.map((change) => change.elementId))
        : []);
    } catch (error) {
      reportError(t('project.resync.failedWith', { error: error instanceof Error ? error.message : t('project.hub.unknownError') }), { error });
    } finally {
      setBusy(false);
    }
  };

  const apply = async () => {
    if (!result) return;
    try {
      setBusy(true);
      await dispatch(applyResyncThunk({
        merged: result.model as Record<string, unknown>,
        trace: result.trace,
        report: {
          ...imported,
          name: source.kind === 'ddl' ? source.fileName ?? imported.name : imported.name,
          importedAt: new Date().toISOString(),
          deviations: deviationsOf(result),
          baseDiagram: result.recovery,
        },
      })).unwrap();
      toast.success(t('project.resync.applied'));
      close(false);
    } catch (error) {
      reportError(t('project.resync.failedWith', { error: error instanceof Error ? error.message : t('project.hub.unknownError') }), { error });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-w-xl" data-testid="resync-dialog">
        <DialogHeader>
          <DialogTitle>{t('project.resync.title')}</DialogTitle>
          <DialogDescription>{t('project.resync.description')}</DialogDescription>
        </DialogHeader>
        {result ? (
          <div className="flex max-h-[50vh] flex-col gap-3 overflow-auto text-sm" data-testid="resync-result">
            {result.unchanged ? (
              <p>{t('project.resync.unchanged')}</p>
            ) : (
              <>
                <p>{t('project.resync.changes', { count: result.changes.length })}</p>
                <ul className="list-disc pl-5 text-xs">
                  {result.changes.map((change) => (
                    <li key={`${change.kind}:${change.elementId}`}>
                      {change.kind.replace('_', ' ')}: {change.name}{change.detail ? ` (${change.detail})` : ''}
                    </li>
                  ))}
                </ul>
                {affected.length > 0 && (
                  <div className="rounded-md border p-2 text-xs" data-testid="resync-affected">
                    <p className="font-medium">{t('project.resync.affected', { count: affected.length })}</p>
                    <ul className="list-disc pl-5">
                      {affected.map((file) => (
                        <li key={file.path}>
                          {file.path}{file.lines.length > 0 ? ` (${file.lines.map(([from, to]) => `${from}-${to}`).join(', ')})` : ''}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {result.migration?.trim() && (
                  <div className="text-xs" data-testid="resync-migration">
                    <p className="font-medium">{t('project.resync.migration')}</p>
                    <pre className="mt-1 max-h-40 overflow-auto rounded-md bg-muted p-2">{result.migration}</pre>
                  </div>
                )}
                {result.conflicts.length > 0 && (
                  <div className="rounded-md border border-warning p-2 text-xs" data-testid="resync-conflicts">
                    <p className="font-medium">{t('project.resync.conflicts', { count: result.conflicts.length })}</p>
                    <ul className="list-disc pl-5">
                      {result.conflicts.map((conflict) => <li key={conflict.elementId}>{conflict.name ?? conflict.elementId}</li>)}
                    </ul>
                  </div>
                )}
              </>
            )}
          </div>
        ) : (
          <DatabaseSourceFields value={source} onChange={setSource} disabled={busy} />
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => close(false)} disabled={busy}>{t('common.cancel')}</Button>
          {result ? (
            <Button onClick={apply} disabled={busy || result.unchanged} data-testid="resync-apply">{t('project.resync.apply')}</Button>
          ) : (
            <Button onClick={compare} disabled={busy || !isDatabaseSourceComplete(source)} data-testid="resync-compare">{t('project.resync.compare')}</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
