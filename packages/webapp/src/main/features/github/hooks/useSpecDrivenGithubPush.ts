/**
 * useSpecDrivenGithubPush
 *
 * Drives the "Push to GitHub" action on a finished Spec-Driven Agent run
 * card. Owns:
 *   - the connect-first flow (sign in to GitHub before the dialog opens),
 *   - the project's linked repo (``projectGitHubLink``, shared with the
 *     GitHub sidebar) so a re-push updates the same repo instead of asking,
 *   - the actual push request to ``POST /spec-driven/push-to-github``, sent
 *     with the commit the project last synced so newer commits are merged,
 *   - what follows a push: the link's new base commit, the merged model and
 *     modify base after a merge, and the branch a conflict or a pull request
 *     waits on (the link's ``pendingChange``, shown in the GitHub menu).
 *   - the run's model replaces the canvas only while the canvas still holds
 *     the model the run started from; otherwise the user chooses.
 *
 * The dialog is APP-LEVEL and Redux-driven (mirroring ``SpecDrivenKeyDialogHost``):
 * whether it's open comes from ``specDriven.pushDialogRunId`` in the store,
 * NOT from local state inside the assistant drawer/widget, so dismissing it
 * (Escape / backdrop) never tears the drawer down. The card's button
 * dispatches ``openPushDialog(runId)``; this hook (mounted once, at
 * app level via ``SpecDrivenPushDialogHost``) reacts to that:
 *   - not signed in → stash the intent and start GitHub OAuth,
 *   - signed in     → load the linked repo and let the dialog render.
 *
 * The dialog UI lives in ``../dialogs/PushToGitHubDialog``; this hook exposes a
 * ``dialog`` bag to spread into that component.
 *
 * Reuses ``useGitHubAuth`` for the OAuth session (same instance pattern as
 * ``useDeployment``) and the shared ``buildGitHubExportEnvelope``.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'react-toastify';
import { reportError } from '../../../shared/services/errors/reportError';
import { errorProperties, track } from '../../../shared/services/analytics/events';
import i18n from '../../../shared/i18n';

import { ApiError } from '../../../shared/api/api-client';
import { buildGitHubExportEnvelope, type ProjectExportEnvelope } from '../../../shared/utils/projectExportUtils';
import {
  getProjectGitHubLink,
  markProjectGitHubSynced,
  modelFingerprint,
  setPendingGitHubChange,
  setProjectGitHubLink,
  type ProjectGitHubLink,
} from '../../../shared/services/storage/projectGitHubLink';
import { storeRepoModelAsProject } from '../../../shared/services/project-import/projectImport';
import { RunDiagramGoneError, withRunClassDiagram } from '../../../shared/services/project-import/runClassDiagram';
import {
  closeRunModelOffer,
  linksOpenedForRun,
  projectHoldsRunResult,
  projectHoldsRunSeed,
  readProjectLastRun,
  recordRunResult,
  writeProjectLastRun,
} from '../../../shared/services/storage/specDrivenRunRecords';
import { globalConfirm } from '../../../shared/services/confirm/globalConfirm';
import {
  clearSpecDrivenPushIntent,
  readSpecDrivenPushIntent,
  writeSpecDrivenPushIntent,
} from '../../../shared/services/storage/githubStorage';
import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import { emitDeliveryEvent } from '../../../shared/services/telemetry/pilotTelemetry';
import { isTraceabilityEnabled, useProjectTrace } from '../../../shared/traceability/traceStore';
import { diagramHasContent, getActiveDiagram, publishesAssistantConversation } from '../../../shared/types/project';
import type { BesserProject } from '../../../shared/types/project';
import { isDefaultDiagramTitle } from '../../../shared/utils/diagramTitles';
import { isDefaultProjectName } from '../../../shared/utils/projectName';
import { withLinksAsDrawn, type OpenedLink } from '../../../shared/utils/requiredLinks';
import { saveUnsavedPageEdits } from '../../../shared/utils/unsavedPageEdits';
import { setPublishAssistantConversation } from '../../../app/store/workspaceSlice';
import { useAppDispatch, useAppSelector } from '../../../app/store/hooks';
import type { AppDispatch } from '../../../app/store/store';
import { useProject } from '../../../app/hooks/useProject';
import {
  closePushDialog,
  openPushDialog,
  setLastRunForProject,
} from '../../spec-driven';
import { createPullRequest, importRepoAsRun, loadModel, pushRunToGitHub, saveModel } from '../../../shared/api/github';
import { useGitHubAuth } from '../../../shared/hooks/useGitHubAuth';
import type { components } from '../../../shared/api/generated/besser-openapi';

const DEFAULT_BRANCH = 'main';

export interface SpecDrivenPushConfig {
  /** True to push into an already-existing repo, false to create a new one. */
  useExisting: boolean;
  /** Owner of an existing repo (an organization, or another user); the signed-in user when omitted. */
  owner?: string;
  repoName: string;
  description?: string;
  isPrivate: boolean;
  branch?: string;
  commitMessage?: string;
  /** Commit straight to the branch, or open a pull request into it. */
  pushMode?: 'commit' | 'pull_request';
}

/**
 * `POST /spec-driven/push-to-github`. `pull_request_branch`: the branch the pull
 * request merges (status `pull_request`); `warnings`: e.g. the app's previous
 * deploy settings were kept; `project_export`: the model the push wrote when the
 * run changed it, null when it is the editor's own.
 */
export type SpecDrivenPushResult = components['schemas']['PushSmartToGitHubResponse'];

/** Friendly discriminated outcome so the dialog can react per error class. */
export type SpecDrivenPushErrorCode =
  | 'expired'
  | 'repo_missing'
  | 'auth'
  | 'forbidden'
  | 'conflict'
  | 'branch_moved'
  | 'other';
export type SpecDrivenPushOutcome =
  | { ok: true; result: SpecDrivenPushResult }
  | { ok: false; code: SpecDrivenPushErrorCode; message: string };

/**
 * What a failed push means, from the status and the backend's ``detail``:
 * ``POST /spec-driven/push-to-github`` answers 404 ``run_expired`` or
 * ``repo_missing``, and 409 for both a taken repo name and a branch that
 * moved during the push (GitHub's 422s).
 */
const t = (key: string, defaultValue: string, values: Record<string, unknown> = {}): string =>
  i18n.t(`github.push.errors.${key}`, { defaultValue, ...values });

export function describePushError(error: unknown): { code: SpecDrivenPushErrorCode; message: string } {
  if (!(error instanceof ApiError)) {
    return { code: 'other', message: error instanceof Error ? error.message : t('failed', 'Save to GitHub failed.') };
  }
  const detail = error.message;
  switch (error.status) {
    case 401:
      return { code: 'auth', message: t('auth', 'Your GitHub session expired. Reconnect and try again.') };
    case 403:
      return {
        code: 'forbidden',
        message: t('forbidden', 'GitHub refused the push: your account cannot write to this repository. ({{detail}})', { detail }),
      };
    case 404:
      return detail === 'repo_missing'
        ? {
            code: 'repo_missing',
            message: t('repoMissing', 'This repository no longer exists, or your GitHub account cannot see it. Pick another repository or create a new one.'),
          }
        : { code: 'expired', message: t('expired', 'This generation expired — re-generate to push.') };
    case 409:
      return /already exists/i.test(detail)
        ? { code: 'conflict', message: t('nameTaken', 'A repository with that name already exists — push to it as an existing repo.') }
        : { code: 'branch_moved', message: t('branchMoved', 'The branch changed on GitHub during the push. Try again. ({{detail}})', { detail }) };
    default:
      return { code: 'other', message: detail || t('failed', 'Save to GitHub failed.') };
  }
}

/**
 * Whether the run's model may replace the project's: yes while the project still
 * holds the model run `runId` started from (`projectHoldsRunSeed`). Otherwise only
 * if the user says so.
 */
export async function mayReplaceWithRunModel(runId: string, project: BesserProject): Promise<boolean> {
  if (projectHoldsRunSeed(runId, project)) return true;
  return globalConfirm({
    title: i18n.t('github.push.modelChoice.title', { defaultValue: "Keep your model or take the run's?" }),
    description: i18n.t('github.push.modelChoice.description', {
      defaultValue:
        "This run changed the model, and the model on the canvas changed after the run started. Take the run's model and lose the edits you made since, or keep your model and save it to GitHub later.",
    }),
    confirmLabel: i18n.t('github.push.modelChoice.takeRun', { defaultValue: "Take the run's model" }),
    cancelLabel: i18n.t('github.push.modelChoice.keepMine', { defaultValue: 'Keep my model' }),
  });
}

/** `project` with the class diagram the push wrote for the run; null when that diagram is no longer in it. */
function withPushedRunModel(project: BesserProject, runExport: Record<string, unknown>): BesserProject | null {
  try {
    return withRunClassDiagram(project, runExport);
  } catch (error) {
    if (error instanceof RunDiagramGoneError) return null;
    throw error;
  }
}

/** Project `project` as it is stored now, with what was edited since `project` was read. */
const projectNow = (project: BesserProject): BesserProject => ProjectStorageRepository.loadProject(project.id) ?? project;

const classDiagramsFingerprint = (project: BesserProject): string =>
  modelFingerprint({ ...project, diagrams: { ClassDiagram: project.diagrams?.ClassDiagram } } as BesserProject);

/** The link at `sha` with the project's model counted as not saved there. */
const linkedWithUnsavedModel = (link: ProjectGitHubLink, sha: string): ProjectGitHubLink => {
  const { syncedModel: _synced, baselinePending: _pending, ...rest } = link;
  return { ...rest, baseCommitSha: sha, lastSyncedAt: new Date().toISOString() };
};

/**
 * A push writes the model a run changed as the run got it, with the links `opened` for its forms. Saves it as drawn to
 * the branch the push went to, for whoever opens the project from there. Resolves to the commit that branch is at then,
 * with the run that holds its code (`base_run_id`), or null when that failed.
 */
async function saveLinksAsDrawn(
  githubSession: string, res: SpecDrivenPushResult, opened: OpenedLink[],
): Promise<Partial<SpecDrivenPushResult> | null> {
  const branch = res.conflict_branch || res.pull_request_branch || res.branch;
  try {
    // A merge also holds what others changed.
    const pushed = res.status === 'merged'
      ? (await loadModel(githubSession, res.owner, res.repo_name, branch)).project
      : res.project_export;
    const asDrawn = withLinksAsDrawn(pushed, opened);
    if (!asDrawn || asDrawn === pushed) return {};
    const { status, commit_sha } = await saveModel(githubSession, {
      owner: res.owner,
      repo: res.repo_name,
      branch,
      commit_message: i18n.t('github.push.linksAsDrawnMessage', { defaultValue: 'Keep the links of the class diagram as drawn' }),
      project_data: asDrawn.project as BesserProject,
      project_export: asDrawn as unknown as ProjectExportEnvelope,
      base_commit_sha: res.commit_sha,
    });
    if (status !== 'pushed') return null;
    if (branch !== res.branch) return { commit_sha };
    // The server starts the next run from the commit of the push. From there GitHub would have to merge with this one.
    const head = await importRepoAsRun(githubSession, res.owner, res.repo_name, branch).catch(() => null);
    return { commit_sha, ...(head?.commit_sha === commit_sha ? { base_run_id: head.run_id } : {}) };
  } catch (error) {
    console.warn('The links could not be saved to GitHub as drawn', error);
    return null;
  }
}

/** Whether two project files hold the same project and trace, apart from what the server adds and each copy has of its own. */
function isSameProject(a: unknown, b: unknown): boolean {
  const [one, other] = [a, b].map((file: any) => {
    const { id: _id, createdAt: _createdAt, attribution: _attribution, ...project } = file?.project ?? file ?? {};
    return JSON.stringify([project, file?.trace], (_key, value) =>
      value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).sort()) : value);
  });
  return one === other;
}

/** What a push needs besides its configuration: the run, the project it updates and how to reload it. */
export interface PushRunContext {
  project: BesserProject;
  runId: string;
  githubSession: string;
  /** The project's link; the push merges with it when it targets that repository. */
  linkedRepo: ProjectGitHubLink | null;
  loadProject: (projectId: string) => Promise<unknown>;
  dispatch: AppDispatch;
  /** Started by "Push generated code to GitHub", not from the dialog: only marks the analytics. */
  automatic?: boolean;
}

/**
 * Push run `runId` with `config` and bring the project's link (and, when the run
 * changed it, its model) up to date: the one push behind the dialog and the
 * automatic push of a finished run.
 */
export async function pushRunToRepo(
  { project, runId: id, githubSession, linkedRepo, loadProject, dispatch, automatic }: PushRunContext,
  config: SpecDrivenPushConfig,
): Promise<SpecDrivenPushOutcome> {
  const pushesToLink =
    !!linkedRepo && config.useExisting && linkedRepo.repo.toLowerCase() === config.repoName.toLowerCase()
    && (!config.owner || linkedRepo.owner.toLowerCase() === config.owner.toLowerCase());
  try {
    const projectExport = await buildGitHubExportEnvelope(project);

    const response = await pushRunToGitHub(githubSession, {
      run_id: id,
      projectExport,
      deploy_config: {
        repo_name: config.repoName,
        ...(config.useExisting && config.owner ? { owner: config.owner } : {}),
        ...(config.description ? { description: config.description } : {}),
        is_private: config.isPrivate,
        use_existing: config.useExisting,
        ...(config.branch ? { branch: config.branch } : {}),
        ...(config.commitMessage ? { commit_message: config.commitMessage } : {}),
        // Only the linked repo has a known base; any other repo is new to this project.
        ...(pushesToLink && linkedRepo?.baseCommitSha ? { base_commit_sha: linkedRepo.baseCommitSha } : {}),
        push_mode: config.pushMode ?? 'commit',
      },
    });

    let res: SpecDrivenPushResult = response;

    if (!res.success) {
      const message = t('failed', 'Save to GitHub failed.');
      track('github_push_failed', { code: 'other', new_repo: !config.useExisting, ...(automatic ? { automatic } : {}) });
      reportError(message);
      return { ok: false, code: 'other', message };
    }

    // The run's model has the links open that were opened for its forms: it goes to GitHub and to the canvas as drawn.
    const opened = res.project_export ? linksOpenedForRun(id, project) : [];
    const drawn = opened.length > 0 ? await saveLinksAsDrawn(githubSession, res, opened) : {};
    res = { ...res, ...drawn, project_export: withLinksAsDrawn(res.project_export, opened) };

    const link: ProjectGitHubLink = {
      ...(pushesToLink && linkedRepo ? linkedRepo : {}),
      owner: res.owner,
      repo: res.repo_name,
      branch: res.branch || config.branch || linkedRepo?.branch || DEFAULT_BRANCH,
      // A pull request or a conflict leaves the branch as it was.
      ...(res.status === 'pushed' || res.status === 'merged'
        ? { hasCode: true, recap: res.recap ?? undefined }
        : {}),
    };
    // After a merge the branch can hold what others changed. Read before the project is, so that no edit comes between.
    const merged = res.status === 'merged'
      ? loadModel(githubSession, res.owner, res.repo_name, link.branch).then((branch) => withLinksAsDrawn(branch.project, opened))
      : null;
    await merged?.catch(() => undefined); // reported below, where it is needed
    // The run changed the model; it replaces the canvas only if the canvas
    // still holds the model the run started from, or the user agrees. A canvas
    // that took it from the run's card already holds it: nothing to take or ask.
    // The editors stay open during the push: what counts is the project as it is now.
    const current = projectNow(project);
    const holder = res.project_export ? [project, current].find((held) => projectHoldsRunResult(id, held)) : undefined;
    const holdsRunModel = !!holder;
    // Only the class diagram the run changed is taken: the rest of its export is the generation request's.
    // So an edit elsewhere during the push is no reason to ask.
    const judged = classDiagramsFingerprint(current) === classDiagramsFingerprint(project) ? project : current;
    const takeRunModel = !!res.project_export && !holdsRunModel && !!withPushedRunModel(current, res.project_export)
      && (await mayReplaceWithRunModel(id, judged));
    // The user kept their model: the run's card folds its offer of the run's.
    const keepsOwnModel = !!res.project_export && !holdsRunModel && !takeRunModel;
    if (keepsOwnModel) closeRunModelOffer(id);
    // When the model on the branch is the one this push sent, nobody else changed it.
    const onBranch = keepsOwnModel ? null : await merged;
    const isAsSent = res.status === 'pushed' || (!!onBranch && isSameProject(onBranch, res.project_export ?? projectExport));
    if (takeRunModel || (onBranch && !isAsSent)) await saveUnsavedPageEdits();
    const latest = projectNow(project);
    const runProject = takeRunModel && res.project_export ? withPushedRunModel(latest, res.project_export) : null;
    const wasEdited = modelFingerprint(latest) !== modelFingerprint(project);
    // Loading the merge would drop what was edited during the push: the branch stays ahead instead, as after a save.
    const staysBehind = !isAsSent && !!onBranch && wasEdited;
    if (isAsSent && res.project_export && !holdsRunModel) {
      if (runProject) {
        // Load what the repo now holds, so the editor shows it and a later save cannot revert it.
        const updated = storeRepoModelAsProject(runProject, project.id);
        recordRunResult(id, updated);
        if (wasEdited) setProjectGitHubLink(project.id, linkedWithUnsavedModel(link, res.commit_sha));
        else markProjectGitHubSynced(link, updated, res.commit_sha, { loadedFromRepo: true });
        await loadProject(project.id);
      } else {
        // The user's model stays, unsaved against the run's commit until they save it.
        setProjectGitHubLink(project.id, linkedWithUnsavedModel(link, res.commit_sha));
      }
    } else if (isAsSent) {
      markProjectGitHubSynced(link, holder ?? project, res.commit_sha);
    } else if (res.status === 'merged' && keepsOwnModel) {
      setProjectGitHubLink(project.id, linkedWithUnsavedModel(link, res.commit_sha));
    } else if (staysBehind) {
      setProjectGitHubLink(project.id, link);
      if (runProject) {
        recordRunResult(id, storeRepoModelAsProject(runProject, project.id));
        await loadProject(project.id);
      }
    } else if (res.status === 'merged') {
      // The branch now holds this run and the commits made since: load
      // that model, and start the next run from that code.
      const updated = storeRepoModelAsProject(onBranch, project.id);
      recordRunResult(id, updated);
      markProjectGitHubSynced(link, updated, res.commit_sha, { loadedFromRepo: true });
      await loadProject(project.id);
    } else {
      // A pull request or a conflict leaves the branch as it was, so the
      // link keeps its base; the change waits on its own branch.
      setProjectGitHubLink(project.id, link);
      const branch = res.status === 'conflict' ? res.conflict_branch : res.pull_request_branch;
      if (branch) {
        setPendingGitHubChange(project.id, {
          kind: res.status === 'conflict' ? 'conflict' : 'pull_request',
          branch,
          ...(config.commitMessage ? { title: config.commitMessage } : {}),
          ...(res.pull_request_url ? { pullRequestUrl: res.pull_request_url } : {}),
          createdAt: new Date().toISOString(),
        });
      }
      if (runProject) {
        // The run's code has the model it changed: show that model, unsaved
        // against the branch until its pull request is merged.
        const updated = storeRepoModelAsProject(runProject, project.id);
        recordRunResult(id, updated);
        await loadProject(project.id);
      }
    }
    if (res.base_run_id && (isAsSent || onBranch) && !staysBehind) {
      const lastRun = readProjectLastRun(project.id);
      if (isAsSent && lastRun?.runId === id) {
        writeProjectLastRun(project.id, id, lastRun.at, res.base_run_id);
      } else if (res.status === 'merged') {
        const at = Date.now();
        writeProjectLastRun(project.id, res.base_run_id, at);
        dispatch(setLastRunForProject({ projectId: project.id, runId: res.base_run_id, at }));
      }
    }
    if (!drawn && !staysBehind && (res.status === 'pushed' || res.status === 'merged')) {
      // GitHub still has them open: the model counts as unsaved, and saving it puts them right.
      setProjectGitHubLink(project.id, linkedWithUnsavedModel(getProjectGitHubLink(project.id) ?? link, res.commit_sha));
    }
    // Opt-in research telemetry: a completed push is a delivery action.
    // Fire-and-forget; no-op unless the tab was opened with `?pilot=<label>`.
    emitDeliveryEvent('push_github', id);
    if (res.status === 'conflict') {
      toast.warn(i18n.t('github.push.toasts.conflict', { defaultValue: 'GitHub could not merge this push automatically.' }));
    } else {
      const repo = `${res.owner}/${res.repo_name}`;
      toast.success(
        res.is_first_push
          ? i18n.t('github.push.toasts.created', { defaultValue: 'Pushed to {{repo}}', repo })
          : res.status === 'pull_request'
            ? i18n.t('github.push.toasts.pullRequest', { defaultValue: 'Opened a pull request on {{repo}}', repo })
            : i18n.t('github.push.toasts.updated', { defaultValue: 'Updated {{repo}}', repo }),
      );
    }
    if (takeRunModel) {
      toast.info(i18n.t('github.push.toasts.modelUpdated', { defaultValue: 'The model now includes the classes the agent added.' }));
    }
    track('github_push_completed', {
      status: res.status,
      new_repo: !config.useExisting,
      to_linked_repo: pushesToLink,
      is_private: config.useExisting ? undefined : config.isPrivate,
      push_mode: config.pushMode ?? 'commit',
      is_first_push: res.is_first_push,
      files_uploaded: res.files_uploaded,
      warnings_count: res.warnings?.length ?? 0,
      took_run_model: takeRunModel,
      ...(automatic ? { automatic } : {}),
    });
    return { ok: true, result: res };
  } catch (error) {
    const { code, message } = describePushError(error);
    track('github_push_failed', { code, new_repo: !config.useExisting, ...(automatic ? { automatic } : {}), ...errorProperties(error) });
    reportError(message, { error });
    return { ok: false, code, message };
  }
}

export interface UseSpecDrivenGithubPushOptions {
  currentProject: BesserProject | null | undefined;
}

export interface SpecDrivenPushDialogState {
  open: boolean;
  runId: string | null;
  projectName: string;
  linkedRepo: ProjectGitHubLink | null;
  githubSession: string | null;
  isPushing: boolean;
  result: SpecDrivenPushResult | null;
  onOpenChange: (open: boolean) => void;
  onChangeRepo: () => void;
  push: (config: SpecDrivenPushConfig) => Promise<SpecDrivenPushOutcome>;
  /** Open a pull request for a push GitHub could not merge; returns its URL. */
  openConflictPullRequest: () => Promise<string | null>;
  conversationTurns: number;
  traceOperations: number;
  publishConversation: boolean;
  onPublishConversationChange: (publish: boolean) => void;
  defaultNames: { projectName?: string; diagramTitle?: string };
}

/** The project name and the class diagram title (the generated app's name) still at the editor's default. */
function defaultNamesOf(project: BesserProject): SpecDrivenPushDialogState['defaultNames'] {
  const classDiagram = project.diagrams && project.currentDiagramIndices ? getActiveDiagram(project, 'ClassDiagram') : undefined;
  return {
    ...(isDefaultProjectName(project.name) ? { projectName: project.name } : {}),
    ...(classDiagram && diagramHasContent(classDiagram) && isDefaultDiagramTitle('ClassDiagram', classDiagram.title)
      ? { diagramTitle: classDiagram.title }
      : {}),
  };
}

export interface UseSpecDrivenGithubPushReturn {
  dialog: SpecDrivenPushDialogState;
}

export function useSpecDrivenGithubPush(
  { currentProject }: UseSpecDrivenGithubPushOptions,
): UseSpecDrivenGithubPushReturn {
  const { isAuthenticated, isChecking, githubSession, login } = useGitHubAuth();
  const { loadProject } = useProject();
  const dispatch = useAppDispatch();

  // The open/target-run state is OWNED BY REDUX so the card's button (in the
  // drawer/widget) can drive this single app-level dialog by dispatching
  // ``openPushDialog(runId)`` — no drawer-coupled local state.
  const pushDialogRunId = useAppSelector((s) => s.specDriven.pushDialogRunId);

  // Read the live project from a ref so async handlers never close over a
  // stale project without forcing every callback to re-create on each edit.
  const projectRef = useRef(currentProject);
  projectRef.current = currentProject;
  const traced = isTraceabilityEnabled(currentProject);
  const trace = useProjectTrace(traced ? currentProject?.id : undefined);
  const conversationTurns = currentProject?.assistantConversation?.turns?.length ?? 0;
  const traceOperations = traced ? trace?.operations.length ?? 0 : 0;
  const chatChoiceShown = conversationTurns > 0 || traceOperations > 0;

  const [linkedRepo, setLinkedRepo] = useState<ProjectGitHubLink | null>(null);
  const [isPushing, setIsPushing] = useState(false);
  const [result, setResult] = useState<SpecDrivenPushResult | null>(null);

  const runId = pushDialogRunId;

  // Connect-first + open handler. Reacts to ``pushDialogRunId`` being set
  // (dispatched by the card button or by the OAuth-return reopen effect):
  //   - no project  → toast + close (nothing to push into),
  //   - not signed in → stash the intent, close, and start GitHub OAuth so we
  //     can reopen for this run once the redirect returns,
  //   - signed in   → load the per-project linked repo and let the dialog show.
  // The dialog itself only renders once we're authenticated (see ``open``
  // below), so the unauthenticated branch never flashes the dialog open.
  useEffect(() => {
    if (pushDialogRunId === null) return;
    const project = projectRef.current;
    if (!project) {
      track('github_push_failed', { code: 'no_project' });
      reportError(i18n.t('github.push.toasts.noProject', { defaultValue: 'Open a project before pushing to GitHub.' }));
      dispatch(closePushDialog());
      return;
    }
    // A stored session is still being verified: wait for the answer (this effect re-runs).
    if (isChecking) return;
    if (!isAuthenticated) {
      // Connect-first: stash the intent so we can reopen the dialog for this
      // run once the OAuth redirect returns and the session is established.
      writeSpecDrivenPushIntent({ runId: pushDialogRunId, projectId: project.id });
      dispatch(closePushDialog());
      toast.info(i18n.t('github.push.toasts.connectFirst', { defaultValue: 'Connect GitHub to push your generated app.' }));
      login('spec_driven_push');
      return;
    }
    // Signed in: (re)load the linked repo for this run and clear any prior
    // result so the form starts fresh for this open.
    setLinkedRepo(getProjectGitHubLink(project.id));
    setResult(null);
  }, [pushDialogRunId, isAuthenticated, isChecking, dispatch, login]);

  // After an OAuth redirect, reopen the push dialog for the pending run once
  // we're authenticated AND the project it targeted is loaded. Consume-and-clear
  // so a re-render can't replay it. Dispatching ``openPushDialog`` re-enters the
  // effect above, which now finds us authenticated and loads the linked repo.
  useEffect(() => {
    if (!isAuthenticated) return;
    const project = projectRef.current;
    if (!project) return;
    const intent = readSpecDrivenPushIntent();
    if (!intent?.runId || intent.projectId !== project.id) return;
    clearSpecDrivenPushIntent();
    dispatch(openPushDialog(intent.runId));
  }, [isAuthenticated, currentProject?.id, dispatch]);

  // Only the dialog forgets the repo: the project's link changes when a push
  // to another repo succeeds, so Cancel keeps the link and its base commit.
  const onChangeRepo = useCallback(() => {
    setLinkedRepo(null);
    setResult(null);
  }, []);

  const onOpenChange = useCallback(
    (next: boolean) => {
      // The Radix dialog only ever calls this with ``false`` (Escape, backdrop,
      // the close X, or the Cancel/Done buttons). Closing clears the Redux
      // run id — it never touches the assistant drawer.
      if (!next) dispatch(closePushDialog());
    },
    [dispatch],
  );

  const push = useCallback(
    async (config: SpecDrivenPushConfig): Promise<SpecDrivenPushOutcome> => {
      let project = projectRef.current;
      // The dialog shows an unset chat choice as checked: pushing accepts it, and only that yes bundles the trace.
      if (project && chatChoiceShown && project.settings?.publishAssistantConversation === undefined) {
        dispatch(setPublishAssistantConversation({ projectId: project.id, publish: true }));
        project = { ...project, settings: { ...project.settings, publishAssistantConversation: true } };
      }
      const id = runId;
      if (!project || !id) {
        const message = i18n.t('github.push.toasts.nothingToPush', { defaultValue: 'Nothing to push.' });
        track('github_push_failed', { code: 'nothing_to_push' });
        reportError(message);
        return { ok: false, code: 'other', message };
      }
      if (!githubSession) {
        const message = t('auth', 'Your GitHub session expired. Reconnect and try again.');
        track('github_push_failed', { code: 'no_session', new_repo: !config.useExisting });
        reportError(message);
        return { ok: false, code: 'auth', message };
      }
      setIsPushing(true);
      setResult(null);
      try {
        const outcome = await pushRunToRepo({ project, runId: id, githubSession, linkedRepo, loadProject, dispatch }, config);
        if (outcome.ok) {
          setLinkedRepo(getProjectGitHubLink(project.id));
          setResult(outcome.result);
        }
        return outcome;
      } finally {
        setIsPushing(false);
      }
    },
    [runId, githubSession, linkedRepo, dispatch, loadProject, chatChoiceShown],
  );

  const openConflictPullRequest = useCallback(async (): Promise<string | null> => {
    if (!result?.conflict_branch || !githubSession) return null;
    try {
      const pr = await createPullRequest(githubSession, {
        owner: result.owner,
        repo: result.repo_name,
        head: result.conflict_branch,
        base: result.branch,
        title: getProjectGitHubLink(projectRef.current?.id ?? '')?.pendingChange?.title
          || 'Update from the BESSER Spec-Driven Agent',
      });
      const project = projectRef.current;
      const pending = project ? getProjectGitHubLink(project.id)?.pendingChange : undefined;
      if (project && pending?.branch === result.conflict_branch) {
        setPendingGitHubChange(project.id, { ...pending, pullRequestUrl: pr.html_url, pullRequestNumber: pr.number });
      }
      setResult({ ...result, status: 'pull_request', pull_request_url: pr.html_url });
      track('github_action_completed', { action: 'open_conflict_pull_request' });
      return pr.html_url;
    } catch (error) {
      track('github_action_failed', { action: 'open_conflict_pull_request', ...errorProperties(error) });
      reportError(error instanceof Error
        ? error.message
        : i18n.t('github.push.toasts.pullRequestFailed', { defaultValue: 'Could not open the pull request.' }), { error });
      return null;
    }
  }, [result, githubSession]);

  const onPublishConversationChange = useCallback(
    (publish: boolean) => {
      const project = projectRef.current;
      if (project) dispatch(setPublishAssistantConversation({ projectId: project.id, publish }));
    },
    [dispatch],
  );

  // The dialog only renders once a run is targeted AND we're authenticated —
  // the connect-first effect handles (and closes) the unauthenticated case.
  const open = pushDialogRunId !== null && isAuthenticated;

  return {
    dialog: {
      open,
      runId,
      projectName: currentProject?.name ?? '',
      linkedRepo,
      githubSession,
      isPushing,
      result,
      onOpenChange,
      onChangeRepo,
      push,
      openConflictPullRequest,
      conversationTurns,
      traceOperations,
      publishConversation: !currentProject || publishesAssistantConversation(currentProject),
      onPublishConversationChange,
      defaultNames: currentProject ? defaultNamesOf(currentProject) : {},
    },
  };
}
