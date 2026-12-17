/**
 * The architecture a Spec-Driven run planned before it wrote code (opt-in, `settings.planArchitecture`), as a
 * Component diagram of the project. A newly planned diagram is added as soon as it is planned, while the run goes on:
 * nothing is replaced but an empty tab. One a later run changed is offered on the run card, because the user may have
 * edited it.
 */
import { useCallback, useState } from 'react';
import type { AppDispatch, RootState } from '../../app/store/store';
import { useAppDispatch, useAppSelector } from '../../app/store/hooks';
import { bumpEditorRevision, openDiagramThunk, selectProject, syncProjectFromStorage } from '../../app/store/workspaceSlice';
import { ApiError } from '../../shared/api/api-client';
import { fetchSpecDrivenRunArchitecture, type PlannedDiagram } from '../../shared/api/specDriven';
import i18n from '../../shared/i18n';
import { globalConfirm } from '../../shared/services/confirm/globalConfirm';
import { reportError } from '../../shared/services/errors/reportError';
import { ProjectStorageRepository } from '../../shared/services/storage/ProjectStorageRepository';
import {
  getProjectGitHubLink,
  modelContentFingerprint,
  modelFingerprint,
  setProjectGitHubLink,
} from '../../shared/services/storage/projectGitHubLink';
import {
  projectHoldsRunResult,
  projectHoldsRunSeed,
  readRunModelOutcome,
  readRunSeed,
  recordPlanHandedOver,
  recordRunResult,
  recordRunSeedModel,
  withoutPlannedDiagrams,
} from '../../shared/services/storage/specDrivenRunRecords';
import { recordDiagramCreated, recordDiagramUpdate } from '../../shared/traceability/traceStore';
import { MAX_DIAGRAMS_PER_TYPE, diagramHasContent, type BesserProject, type ProjectDiagram } from '../../shared/types/project';
import { isPlannedDiagram, type PlannedArchitecture } from './types';

/**
 * `add`: the project lacks the diagram; `update`: it holds the version this run changed; `held`: it holds this
 * run's version or a later one; `none`: the run handed over no diagram.
 */
export type PlannedDiagramState = 'none' | 'add' | 'update' | 'held';

export function plannedDiagramState(
  plan: PlannedArchitecture | undefined,
  project: BesserProject | null | undefined,
): PlannedDiagramState {
  if (!project || !plan?.diagramId) return 'none';
  const diagram = project.diagrams.ComponentDiagram?.find((d) => d.id === plan.diagramId);
  if (!diagram) return 'add';
  return plan.replaces && diagram.plannedBy === plan.replaces ? 'update' : 'held';
}

/** The project already has as many Component diagrams as it can hold. */
export class ComponentDiagramLimitError extends Error {}

/**
 * `project` with the planned diagram in it: in place of its earlier version, else of an empty tab, else as a new one.
 * The diagram on the canvas is never replaced but by its own later version, also when it is still empty.
 */
export function withPlannedDiagram(project: BesserProject, planned: PlannedDiagram): BesserProject {
  const diagrams = [...(project.diagrams.ComponentDiagram ?? [])];
  const onCanvas = project.currentDiagramType === 'ComponentDiagram' ? project.currentDiagramIndices.ComponentDiagram ?? 0 : -1;
  let index = diagrams.findIndex((d) => d.id === planned.id);
  const earlier = diagrams[index];
  if (index < 0) index = diagrams.findIndex((d, i) => i !== onCanvas && !diagramHasContent(d));
  if (index < 0) index = diagrams.length;
  if (index >= MAX_DIAGRAMS_PER_TYPE) {
    throw new ComponentDiagramLimitError(i18n.t('assistant.runCard.architecture.limit', {
      defaultValue: 'This project already has {{max}} component diagrams. Delete one to add the planned architecture.',
      max: MAX_DIAGRAMS_PER_TYPE,
    }));
  }
  diagrams[index] = { ...earlier, ...planned, lastUpdate: new Date().toISOString() } as unknown as ProjectDiagram;
  return {
    ...project,
    diagrams: { ...project.diagrams, ComponentDiagram: diagrams },
    // Its tab is the one that opens, unless the user is on a Component diagram now.
    ...(onCanvas < 0 && {
      currentDiagramIndices: { ...project.currentDiagramIndices, ComponentDiagram: index },
    }),
    // A hidden diagram type would hide it.
    ...(project.settings?.perspectives && {
      settings: { ...project.settings, perspectives: { ...project.settings.perspectives, ComponentDiagram: true } },
    }),
  };
}

/**
 * Store the diagram run `runId` planned in its project, which need not be the open one. Synchronous from the read to
 * the write: the user works on the project meanwhile.
 */
const storePlannedDiagram = (projectId: string, runId: string, diagram: PlannedDiagram) =>
  (dispatch: AppDispatch, getState: () => RootState): void => {
    const project = ProjectStorageRepository.loadProject(projectId);
    if (!project) return;
    const updated = withPlannedDiagram(project, diagram);
    const index = updated.diagrams.ComponentDiagram.findIndex((d) => d.id === diagram.id);
    const stored = updated.diagrams.ComponentDiagram[index];
    const earlier = project.diagrams.ComponentDiagram?.find((d) => d.id === diagram.id);
    // The offer and the push of the run's class model compare the project with the one the run started from:
    // this diagram is the run's own, not an edit made since.
    const heldSeed = projectHoldsRunSeed(runId, project);
    const heldResult = projectHoldsRunResult(runId, project);
    const link = getProjectGitHubLink(projectId);
    if (link?.baselinePending) {
      // The project still settles after a pull: take its saved state now, or this diagram would count as saved.
      const { baselinePending: _pending, ...settled } = link;
      setProjectGitHubLink(projectId, { ...settled, syncedModel: modelFingerprint(project) });
    }
    const latest = ProjectStorageRepository.getLatestProjectId();
    ProjectStorageRepository.withoutNotify(() => ProjectStorageRepository.saveProject(updated));
    // Saving makes a project the latest one, which a reload opens.
    if (latest) ProjectStorageRepository.setLatestProjectId(latest);
    recordPlanHandedOver(runId);
    if (heldSeed) {
      recordRunSeedModel(runId, modelFingerprint(updated), {
        ...readRunSeed(runId),
        content: modelContentFingerprint(updated),
        withoutPlan: modelFingerprint(withoutPlannedDiagrams(updated)),
      });
    }
    if (heldResult) recordRunResult(runId, updated);
    if (earlier) recordDiagramUpdate(updated, 'ComponentDiagram', stored, earlier.model, stored.model, 'assistant');
    else recordDiagramCreated(updated, 'ComponentDiagram', stored, 'assistant');
    if (selectProject(getState())?.id !== projectId) return;
    dispatch(syncProjectFromStorage(updated));
    if (updated.currentDiagramType === 'ComponentDiagram' && (updated.currentDiagramIndices.ComponentDiagram ?? 0) === index) {
      dispatch(bumpEditorRevision());
    }
  };

/**
 * Put the diagram a run newly planned in its project, once per run, whichever of its events, replays and tabs comes
 * first: one the user deleted since does not come back, one they edited is left alone. A changed version of a diagram
 * the project held is never put in unasked. `diagram` comes with the event; without it, it is fetched. A failure
 * leaves it to the run card, which offers it.
 */
export const addPlannedDiagram = (projectId: string, runId: string, plan: PlannedArchitecture, diagram?: PlannedDiagram | null) =>
  async (dispatch: AppDispatch): Promise<void> => {
    const wanted = () => {
      if (plan.status !== 'planned' || readRunModelOutcome(runId).planHandedOver) return false;
      return plannedDiagramState(plan, ProjectStorageRepository.loadProject(projectId)) === 'add';
    };
    if (!wanted()) return;
    try {
      const planned = isPlannedDiagram(diagram) ? diagram : (await fetchSpecDrivenRunArchitecture(runId)).diagram;
      if (wanted()) dispatch(storePlannedDiagram(projectId, runId, planned));
    } catch (error) {
      console.warn('[plannedArchitecture] the planned diagram was not added; the run card offers it', error);
    }
  };

/** What run `runId`'s card does with the architecture it planned. */
export function usePlannedDiagram(
  runId: string | undefined,
  plan: PlannedArchitecture | undefined,
  diagram?: PlannedDiagram,
) {
  const project = useAppSelector(selectProject);
  const dispatch = useAppDispatch();
  const [busy, setBusy] = useState(false);
  const state = plannedDiagramState(plan, project);

  const take = useCallback(async () => {
    if (!runId || !project) return;
    if (state === 'update' && !(await globalConfirm({
      title: i18n.t('assistant.runCard.architecture.replaceTitle', { defaultValue: 'Update the planned architecture?' }),
      description: i18n.t('assistant.runCard.architecture.replaceDescription', {
        defaultValue: 'The diagram is replaced by the one this run planned. Changes you made to it after the run started are lost.',
      }),
      confirmLabel: i18n.t('assistant.runCard.architecture.update', { defaultValue: 'Update the diagram' }),
    }))) return;
    setBusy(true);
    try {
      const planned = diagram ?? (await fetchSpecDrivenRunArchitecture(runId)).diagram;
      dispatch(storePlannedDiagram(project.id, runId, planned));
    } catch (error) {
      reportError(
        error instanceof ComponentDiagramLimitError
          ? error.message
          : error instanceof ApiError && error.status === 404
            ? i18n.t('assistant.runCard.architecture.expired', { defaultValue: 'The planned diagram is no longer on the server.' })
            : i18n.t('assistant.runCard.architecture.loadFailed', { defaultValue: 'Could not load the planned diagram.' }),
        { error },
      );
    } finally {
      setBusy(false);
    }
  }, [runId, project, state, diagram, dispatch]);

  const open = useCallback(() => {
    const index = project?.diagrams.ComponentDiagram?.findIndex((d) => d.id === plan?.diagramId) ?? -1;
    if (index >= 0) void dispatch(openDiagramThunk({ diagramType: 'ComponentDiagram', index }));
  }, [project, plan, dispatch]);

  return { state, busy, take, open };
}
