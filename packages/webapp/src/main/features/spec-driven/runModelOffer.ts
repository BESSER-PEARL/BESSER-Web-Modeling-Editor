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
import { useCallback, useState } from 'react';
import { toast } from 'react-toastify';
import i18n from '../../shared/i18n';
import { ApiError } from '../../shared/api/api-client';
import { fetchSpecDrivenRunModel } from '../../shared/api/specDriven';
import { reportError } from '../../shared/services/errors/reportError';
import { storeRepoModelAsProject } from '../../shared/services/project-import/projectImport';
import { getProjectGitHubLink, modelContentFingerprint } from '../../shared/services/storage/projectGitHubLink';
import {
  closeRunModelOffer,
  projectHoldsRunSeed,
  readRunSeed,
  recordRunResultModel,
} from '../../shared/services/storage/specDrivenRunRecords';
import type { BesserProject, ProjectDiagram } from '../../shared/types/project';
import { useAppDispatch, useAppSelector } from '../../app/store/hooks';
import { loadProjectThunk, selectProject } from '../../app/store/workspaceSlice';

/** `offer`: the canvas holds the model the run started from; `edited`: it may not, so taking it replaces edits. */
export type RunModelOfferState = 'none' | 'offer' | 'edited';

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
  const seed = readRunSeed(runId);
  if (seed.resultContent !== undefined || seed.modelOfferClosed) return 'none';
  return projectHoldsRunSeed(runId, project) ? 'offer' : 'edited';
}

/** The class diagram the run changed is not in the project any more. */
class RunDiagramGoneError extends Error {}

type ModelElements = Record<string, Record<string, unknown>>;
type ClassModel = Record<string, unknown> & { elements?: ModelElements; relationships?: ModelElements };

/** `run`'s elements, each keeping what the server's round trip leaves out of it (its colours). */
const withLocalExtras = (local: ModelElements | undefined, run: ModelElements | undefined): ModelElements =>
  Object.fromEntries(Object.entries(run ?? {}).map(([id, element]) => [id, { ...local?.[id], ...element }]));

/**
 * `project` with the class diagram the run's model sync changed replaced by the run's,
 * matched by diagram id. Every other diagram and project field stays the editor's:
 * the run's export is the generation request's project, which leaves some of them out.
 */
export function withRunClassDiagram(project: BesserProject, runExport: Record<string, unknown>): BesserProject {
  const run = (runExport.project ?? runExport) as Partial<BesserProject>;
  const runDiagrams = run.diagrams?.ClassDiagram ?? [];
  const index = Math.min(Math.max(run.currentDiagramIndices?.ClassDiagram ?? 0, 0), runDiagrams.length - 1);
  const runDiagram = runDiagrams[index];
  const local = project.diagrams?.ClassDiagram ?? [];
  if (!runDiagram?.id || !local.some((diagram) => diagram.id === runDiagram.id)) {
    throw new RunDiagramGoneError(i18n.t('assistant.runCard.modelOffer.diagramGone', {
      defaultValue: 'The class diagram this run changed is no longer in the project.',
    }));
  }
  const merge = (diagram: ProjectDiagram): ProjectDiagram => {
    const mine = (diagram.model ?? {}) as ClassModel;
    const theirs = runDiagram.model as ClassModel;
    const model = {
      ...mine,
      ...theirs,
      elements: withLocalExtras(mine.elements, theirs.elements),
      relationships: withLocalExtras(mine.relationships, theirs.relationships),
    };
    return { ...diagram, model } as ProjectDiagram;
  };
  return {
    ...project,
    diagrams: {
      ...project.diagrams,
      ClassDiagram: local.map((diagram) => (diagram.id === runDiagram.id ? merge(diagram) : diagram)),
    },
  };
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
  const updated = storeRepoModelAsProject(withRunClassDiagram(project, runExport), project.id);
  recordRunResultModel(runId, modelContentFingerprint(updated));
  return updated;
}

export interface RunModelOffer {
  state: RunModelOfferState;
  busy: boolean;
  /** "Update my diagram" (`replaceEdits` false) or "Replace my diagram" (true). */
  take: (replaceEdits: boolean) => Promise<void>;
  /** "Not now". */
  close: () => void;
}

/** The offer on run `runId`'s card, for the open project. */
export function useRunModelOffer(runId: string | undefined, wholeResult: boolean): RunModelOffer {
  const project = useAppSelector(selectProject);
  const dispatch = useAppDispatch();
  const [settled, setSettled] = useState(false);
  const [busy, setBusy] = useState(false);
  const state = !runId || settled ? 'none' : runModelOfferState(runId, project, wholeResult);

  const take = useCallback(async (replaceEdits: boolean) => {
    if (!runId || !project) return;
    setBusy(true);
    try {
      const updated = await takeRunModel(runId, project, { replaceEdits });
      if (!updated) return;
      setSettled(true);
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
    setSettled(true);
  }, [runId]);

  return { state, busy, take, close };
}
