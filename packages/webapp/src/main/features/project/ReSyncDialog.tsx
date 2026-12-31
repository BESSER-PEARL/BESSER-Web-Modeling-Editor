import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useAppDispatch } from '../../app/store/hooks';
import { applyResyncThunk, setTraceabilityEnabledThunk } from '../../app/store/workspaceSlice';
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
  /**
   * The source was read already, from the project's repository on GitHub: the dialog opens on its review, with no
   * source to give. `recordTrace`: the user asked for a trace, so applying turns recording on if it is off.
   */
  read?: { response: DbResyncResponse; fileName: string; recordTrace: boolean };
}

/**
 * Read the source of an imported project again and merge what changed into the class diagram: the source is given
 * again (a dump or a connection), the changes are shown first, and nothing is applied until the user accepts.
 */
export const ReSyncDialog: React.FC<ReSyncDialogProps> = ({ project, open, onOpenChange, read }) => {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const imported = project.sourceImport;
  const [source, setSource] = useState<DatabaseSourceValue>({ kind: imported?.kind ?? 'ddl', dialect: (imported?.dialect ?? 'mysql') as DatabaseSourceValue['dialect'], source: '' });
  const [result, setResult] = useState<DbResyncResponse | null>(read?.response ?? null);
  const [busy, setBusy] = useState(false);
  const [affected, setAffected] = useState<AffectedFile[]>([]);

  // What the changes reach in the code generated before: by the trace links of the changed elements.
  const affectedBy = async (response: DbResyncResponse): Promise<AffectedFile[]> =>
    isTraceabilityEnabled(project) && !response.unchanged
      ? affectedFiles(await loadProjectTrace(project.id), response.changes.map((change) => change.elementId))
      : [];

  useEffect(() => {
    if (!read) return;
    let current = true;
    void affectedBy(read.response).then((files) => {
      if (current) setAffected(files);
    });
    return () => {
      current = false;
    };
    // The files depend on the read and the project it is merged into, not on this render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [read?.response, project.id]);

  if (!imported?.baseDiagram) return null;
  const base = imported.baseDiagram;
  // Nothing to merge from a source that did not change, yet the trace of that read is still wanted.
  const recordsTrace = !!read?.recordTrace && !isTraceabilityEnabled(project);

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
      setAffected(await affectedBy(response));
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
      // Recording starts before the merge, so the trace of this read is kept with it.
      if (recordsTrace) await dispatch(setTraceabilityEnabledThunk(true)).unwrap();
      await dispatch(applyResyncThunk({
        merged: result.model as Record<string, unknown>,
        trace: result.trace,
        components: result.componentDiagram ?? undefined,
        pipeline: result.pipelineDiagram ?? undefined,
        report: {
          ...imported,
          name: read ? read.fileName : source.kind === 'ddl' ? source.fileName ?? imported.name : imported.name,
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
          <DialogDescription>{read ? t('project.resync.fromRepoDescription') : t('project.resync.description')}</DialogDescription>
        </DialogHeader>
        {result ? (
          <div className="flex max-h-[50vh] flex-col gap-3 overflow-auto text-sm" data-testid="resync-result">
            {result.unchanged ? (
              <>
                <p>{t('project.resync.unchanged')}</p>
                {recordsTrace && <p>{t('project.resync.recordOnly')}</p>}
              </>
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
            <Button onClick={apply} disabled={busy || (result.unchanged && !recordsTrace)} data-testid="resync-apply">{t('project.resync.apply')}</Button>
          ) : (
            <Button onClick={compare} disabled={busy || !isDatabaseSourceComplete(source)} data-testid="resync-compare">{t('project.resync.compare')}</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
