/**
 * The model an edit run's model sync changed, offered on the run's card
 * (`done.updatedModel`). The server derives it with one model call and the user
 * may have edited the diagram during the run, so it is never loaded unasked:
 * "Update my diagram" loads it while the canvas still holds the model the run
 * started from, and otherwise only as an explicit "Replace my diagram".
 *
 * A project whose link pushes every finished run gets the model from that push
 * (useSpecDrivenGithubPush), so its card offers nothing.
 */
import { useCallback, useReducer, useState } from 'react';
import { toast } from 'react-toastify';
import i18n from '../../shared/i18n';
import { ApiError } from '../../shared/api/api-client';
import { fetchSpecDrivenRunModel } from '../../shared/api/specDriven';
import { reportError } from '../../shared/services/errors/reportError';
import { storeRepoModelAsProject } from '../../shared/services/project-import/projectImport';
import { RunDiagramGoneError, withRunClassDiagram } from '../../shared/services/project-import/runClassDiagram';
import { getProjectGitHubLink } from '../../shared/services/storage/projectGitHubLink';
import {
  closeRunModelOffer,
  linksOpenedForRun,
  projectHoldsRunSeed,
  readRunModelOutcome,
  recordRunResult,
  reopenRunModelOffer,
} from '../../shared/services/storage/specDrivenRunRecords';
import type { BesserProject } from '../../shared/types/project';
import { withLinksAsDrawn } from '../../shared/utils/requiredLinks';
import { useAppDispatch, useAppSelector } from '../../app/store/hooks';
import { loadProjectThunk, selectProject } from '../../app/store/workspaceSlice';

/**
 * `offer`: the canvas holds the model the run started from; `edited`: it may not, so taking it
 * replaces edits; `closed`: folded to one line ("Not now"), which opens it again.
 */
export type RunModelOfferState = 'none' | 'offer' | 'edited' | 'closed';

/**
 * What run `runId`'s card offers. `wholeResult`: the run finished with its whole output,
 * which a link set to push every run pushes (useAutoPushFinishedRuns).
 */
export function runModelOfferState(
  runId: string,
  project: BesserProject | null | undefined,
  wholeResult: boolean,
): RunModelOfferState {
  if (!project || (wholeResult && getProjectGitHubLink(project.id)?.pushRuns)) return 'none';
  const outcome = readRunModelOutcome(runId);
  if (outcome.resultContent !== undefined) return 'none';
  if (outcome.closed) return 'closed';
  return projectHoldsRunSeed(runId, project) ? 'offer' : 'edited';
}

/**
 * Load run `runId`'s model into `project` and remember it as the run's own result, not
 * an edit by the user. Null, with nothing changed, when the canvas may hold edits made
 * since the run started and `replaceEdits` is false.
 */
export async function takeRunModel(
  runId: string,
  project: BesserProject,
  { replaceEdits }: { replaceEdits: boolean },
): Promise<BesserProject | null> {
  if (!replaceEdits && !projectHoldsRunSeed(runId, project)) return null;
  const { project_export: runExport } = await fetchSpecDrivenRunModel(runId);
  const asDrawn = withLinksAsDrawn(runExport, linksOpenedForRun(runId, project));
  const updated = storeRepoModelAsProject(withRunClassDiagram(project, asDrawn), project.id);
  recordRunResult(runId, updated);
  return updated;
}

export interface RunModelOffer {
  state: RunModelOfferState;
  busy: boolean;
  /** "Update my diagram" (`replaceEdits` false) or "Replace my diagram" (true). */
  take: (replaceEdits: boolean) => Promise<void>;
  /** "Not now". */
  close: () => void;
  /** Open a folded offer again. */
  reopen: () => void;
}

/** The offer on run `runId`'s card, for the open project. */
export function useRunModelOffer(runId: string | undefined, wholeResult: boolean): RunModelOffer {
  const project = useAppSelector(selectProject);
  const dispatch = useAppDispatch();
  // The state is read from storage: re-render once this card changed it.
  const [, rerender] = useReducer((revision: number) => revision + 1, 0);
  const [busy, setBusy] = useState(false);
  const state = runId ? runModelOfferState(runId, project, wholeResult) : 'none';

  const take = useCallback(async (replaceEdits: boolean) => {
    if (!runId || !project) return;
    setBusy(true);
    try {
      const updated = await takeRunModel(runId, project, { replaceEdits });
      if (!updated) return;
      rerender();
      await dispatch(loadProjectThunk(project.id));
      toast.info(i18n.t('assistant.runCard.modelOffer.updated', {
        defaultValue: 'Your diagram now includes what the run added to the model.',
      }));
    } catch (error) {
      reportError(
        error instanceof ApiError && error.status === 404
          ? i18n.t('assistant.runCard.modelOffer.expired', {
              defaultValue: "The run's model is no longer on the server. Generate again to get it.",
            })
          : error instanceof RunDiagramGoneError
            ? error.message
            : i18n.t('assistant.runCard.modelOffer.failed', { defaultValue: "Could not load the run's model." }),
        { error },
      );
    } finally {
      setBusy(false);
    }
  }, [runId, project, dispatch]);

  const close = useCallback(() => {
    if (!runId) return;
    closeRunModelOffer(runId);
    rerender();
  }, [runId]);

  const reopen = useCallback(() => {
    if (!runId) return;
    reopenRunModelOffer(runId);
    rerender();
  }, [runId]);

  return { state, busy, take, close, reopen };
}
