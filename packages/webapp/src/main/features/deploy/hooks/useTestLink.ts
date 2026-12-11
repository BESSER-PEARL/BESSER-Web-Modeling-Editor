/**
 * The project's test link: its web app deployed to the BESSER app host.
 *
 * One app per project. The first deploy creates it (POST) and its name and key
 * are kept with the project (`testAppStorage`); later deploys replace it (PUT).
 * The app is either the generator's web app (`deploy`) or the one a finished
 * Spec-Driven Agent run wrote (`deployRun`). A deploy is answered at once and
 * then built on the app host, so its status is polled until it is ready or
 * failed. A replacement starts only once it works, so while it is built, and
 * after it failed, the version shown so far keeps running (`previous`). The
 * state lives in the shell, not in the dialog, so closing the dialog does not
 * lose a deploy.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import { ApiError } from '../../../shared/api/api-client';
import {
  createTestApp,
  createTestAppFromRun,
  getTestAppStatus,
  redeployTestApp,
  redeployTestAppFromRun,
  removeTestApp,
  type TestAppDeploy,
  type TestAppStatus,
} from '../../../shared/api/appHost';
import { isAppHostAvailable } from '../../../shared/api/github';
import { elapsedMs, errorProperties, track, type AnalyticsEvents } from '../../../shared/services/analytics/events';
import { reportError } from '../../../shared/services/errors/reportError';
import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import {
  clearProjectTestApp,
  getProjectTestApp,
  setProjectTestApp,
  type StoredTestApp,
  type TestAppSource,
} from '../../../shared/services/storage/testAppStorage';
import { diagramHasContent, type BesserProject } from '../../../shared/types/project';
import { describeNetworkError } from '../../../shared/utils/describeNetworkError';
import { buildProjectPayloadForBackend } from '../../../shared/utils/projectExportUtils';
import { normalizeProjectName } from '../../../shared/utils/projectName';
import { restoreBaseAgentModels, stripAgentConfigToSystem } from '../utils/restoreBaseAgentModels';

export type { TestAppSource };

export const TEST_LINK_POLL_MS = 2000;

/** A running version of the app. `deployedAt` changes with each new version. */
export interface RunningApp {
  url: string;
  expires: number | null;
  deployedAt: number | null;
  source: TestAppSource;
}

export type TestLinkView =
  | { kind: 'intro' }
  /** Reading the stored app's status. */
  | { kind: 'checking' }
  /** The deploy request is on its way; the app host has not answered yet. `previous` keeps running meanwhile. */
  | { kind: 'starting'; previous?: RunningApp }
  | { kind: 'deploying'; previous?: RunningApp }
  | ({ kind: 'ready' } & RunningApp)
  /** `previous` is still running; `runId` is the agent run whose deploy failed, so Retry deploys it again. */
  | { kind: 'failed'; message: string; previous?: RunningApp; runId?: string }
  /** The app expired or was removed; its name and key are forgotten. */
  | { kind: 'expired' };

/** The version on screen: the ready app, or the one that keeps running during and after a replacement. */
export const shownApp = (view: TestLinkView): RunningApp | undefined => {
  if (view.kind === 'ready')
    return { url: view.url, expires: view.expires, deployedAt: view.deployedAt, source: view.source };
  return 'previous' in view ? view.previous : undefined;
};

/**
 * Whether to deploy a finished agent run's app. A click always does (`automatic`
 * false). A run that just finished does only to update the open project's
 * existing test app, and only when it was clean: no blockers, not incomplete.
 * The first test app is a public link, so it only ever comes from a click.
 */
export const shouldDeployRun = (
  request: { automatic: boolean; clean: boolean; projectId?: string },
  open: { projectId: string; hasApp: boolean },
): boolean => !request.automatic || (request.projectId === open.projectId && open.hasApp && request.clean);

/** A web app needs a class diagram and a GUI with content. */
export const hasWebApp = (project: BesserProject | null): boolean =>
  !!project &&
  project.diagrams.ClassDiagram.some(diagramHasContent) &&
  project.diagrams.GUINoCodeDiagram.some(diagramHasContent);

/** The project as `/generate-output-from-project` gets it for a web app (the backend sets the generator). */
const testAppPayload = (project: BesserProject) => ({
  ...buildProjectPayloadForBackend(stripAgentConfigToSystem(restoreBaseAgentModels(project))),
  name: normalizeProjectName(project.name || 'project'),
});

/** The backend's own refusal of an app key (BESSER `app_host_router._require_key`). */
const WRONG_APP_KEY = 'Missing or wrong key for this app.';

/**
 * The stored key no longer proves the app (the server's token changed): forget it.
 * Only on the backend's own refusal: a 403 from a proxy in front of it says nothing
 * about the key, and forgetting then would leave an app nobody can remove.
 */
const forgetIfRejected = (projectId: string, error: unknown) => {
  if (error instanceof ApiError && error.status === 403 && error.detail === WRONG_APP_KEY) {
    clearProjectTestApp(projectId);
  }
};

/** Analytics of one deploy (`automatic`: started by a finished agent run, without a click); never the app's name, key or link. */
type DeployProperties = AnalyticsEvents['test_link_deploy_started'];

type PendingDeploy = DeployProperties & { startedAt: number; runId?: string };

const outcome = ({ is_redeployment, source, automatic, startedAt }: PendingDeploy) => ({
  is_redeployment,
  source,
  automatic,
  duration_ms: elapsedMs(startedAt),
});

/** `previewOpen`: the preview panel is open, so a switch to another project shows that project's app. */
export function useTestLink(project: BesserProject | null, { previewOpen = false }: { previewOpen?: boolean } = {}) {
  const { t } = useTranslation();
  const projectId = project?.id ?? null;
  const [available, setAvailable] = useState(false);
  const [view, setView] = useState<TestLinkView>({ kind: 'intro' });
  const [lifetimeHours, setLifetimeHours] = useState<number | null>(null);
  /** What may not work behind the test link, from the last deploy's answer; cleared by the next deploy. */
  const [warnings, setWarnings] = useState<string[]>([]);
  const [removing, setRemoving] = useState(false);
  /** Whether the project has a test app, and what its running version is; null without one. */
  const [appSource, setAppSource] = useState<TestAppSource | null>(null);
  const currentProjectId = useRef(projectId);
  // The deploy this page started, until its outcome is known.
  const pendingDeploy = useRef<PendingDeploy | null>(null);
  const previewOpenRef = useRef(previewOpen);
  previewOpenRef.current = previewOpen;

  useEffect(() => {
    let cancelled = false;
    void isAppHostAvailable().then((value) => !cancelled && setAvailable(value));
    return () => {
      cancelled = true;
    };
  }, []);

  const syncAppSource = useCallback((forProject: string) => {
    if (currentProjectId.current === forProject) setAppSource(getProjectTestApp(forProject)?.source ?? null);
  }, []);

  // Another project has its own app.
  useEffect(() => {
    currentProjectId.current = projectId;
    pendingDeploy.current = null;
    setView({ kind: 'intro' });
    setWarnings([]);
    setAppSource(projectId ? (getProjectTestApp(projectId)?.source ?? null) : null);
  }, [projectId]);

  /** Show `message`; the version on screen, if any, keeps running and stays shown. */
  const fail = useCallback(
    (message: string, runId?: string) =>
      setView((current) => ({ kind: 'failed', message, previous: shownApp(current), runId })),
    [],
  );

  const forget = useCallback(
    (forProject: string, error: unknown) => {
      forgetIfRejected(forProject, error);
      syncAppSource(forProject);
    },
    [syncAppSource],
  );

  const applyStatus = useCallback(
    (forProject: string, status: TestAppStatus) => {
      if (currentProjectId.current !== forProject) return;
      const deploy = pendingDeploy.current;
      if (status.status === 'deploying') {
        setView((current) => ({ kind: 'deploying', previous: shownApp(current) }));
        return;
      }
      pendingDeploy.current = null;
      if (status.status === 'ready') {
        const stored = getProjectTestApp(forProject);
        // The new version runs now: from here on it is what the app is.
        if (deploy && stored && stored.source !== deploy.source) {
          setProjectTestApp(forProject, { ...stored, source: deploy.source });
          syncAppSource(forProject);
        }
        if (status.expires && status.deployed_at)
          setLifetimeHours(Math.round((status.expires - status.deployed_at) / 3600));
        setView({
          kind: 'ready',
          url: status.url ?? stored?.url ?? '',
          expires: status.expires ?? null,
          deployedAt: status.deployed_at ?? null,
          source: deploy?.source ?? stored?.source ?? 'generator',
        });
        if (deploy) {
          track('test_link_deploy_succeeded', outcome(deploy));
        }
        return;
      }
      if (status.status === 'not_found') {
        clearProjectTestApp(forProject);
        syncAppSource(forProject);
        setView({ kind: 'expired' });
      } else {
        fail(status.error || t('deploy.testLink.failedFallback'), deploy?.runId);
      }
      if (deploy) track('test_link_deploy_failed', { ...outcome(deploy), stage: 'build' });
    },
    [fail, syncAppSource, t],
  );

  // While the app host builds the app, ask for its status every two seconds.
  useEffect(() => {
    if (view.kind !== 'deploying' || !projectId) return;
    const app = getProjectTestApp(projectId);
    if (!app) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      getTestAppStatus(app.name, app.key)
        .then((status) => !cancelled && applyStatus(projectId, status))
        .catch((error: unknown) => {
          if (cancelled) return;
          if (error instanceof ApiError) {
            // An answer, not a lost request: polling again would get the same one.
            forget(projectId, error);
            const runId = pendingDeploy.current?.runId;
            pendingDeploy.current = null;
            fail(describeNetworkError(error, t), runId);
          } else {
            setView((current) => ({ kind: 'deploying', previous: shownApp(current) })); // offline for a moment: try again
          }
        });
    }, TEST_LINK_POLL_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [view, projectId, applyStatus, fail, forget, t]);

  /** Read the stored app's status and show it. */
  const check = useCallback(
    async (forProject: string) => {
      const app = getProjectTestApp(forProject);
      if (!app) {
        // A first deploy that failed stays on screen until the user tries again.
        setView((current) => (current.kind === 'failed' ? current : { kind: 'intro' }));
        return;
      }
      // An app on screen stays there while it is checked, so the preview panel does not reload it.
      setView((current) => (shownApp(current) ? current : { kind: 'checking' }));
      try {
        applyStatus(forProject, await getTestAppStatus(app.name, app.key));
      } catch (error) {
        forget(forProject, error);
        if (currentProjectId.current === forProject) fail(describeNetworkError(error, t));
      }
    },
    [applyStatus, fail, forget, t],
  );

  /** Show the stored app's current state; called when the dialog or the panel opens. */
  const refresh = useCallback(async () => {
    if (!projectId || view.kind === 'checking' || view.kind === 'starting' || view.kind === 'deploying') return;
    await check(projectId);
  }, [projectId, view.kind, check]);

  // The open preview panel shows the new project's app after a switch. Not through `refresh`:
  // its `view` is still the previous project's here, and may be a deploy in progress.
  const checkedProjectId = useRef(projectId);
  useEffect(() => {
    if (checkedProjectId.current === projectId) return; // `check` changed (language), not the project
    checkedProjectId.current = projectId;
    if (projectId && previewOpenRef.current) void check(projectId);
  }, [projectId, check]);

  /** Upload a new version with `request`: a new app the first time, then a replacement of it. */
  const startDeploy = useCallback(
    async (
      forProject: string,
      request: (stored: StoredTestApp | null) => Promise<TestAppDeploy>,
      source: TestAppSource,
      { runId, automatic = false }: { runId?: string; automatic?: boolean } = {},
    ) => {
      const stored = getProjectTestApp(forProject);
      const properties: DeployProperties = { is_redeployment: stored !== null, source, automatic };
      const startedAt = performance.now();
      pendingDeploy.current = null;
      setWarnings([]);
      setView((current) => ({ kind: 'starting', previous: shownApp(current) }));
      track('test_link_deploy_started', properties);
      try {
        const answer = await request(stored);
        // A replacement keeps the running version's source until it is ready.
        setProjectTestApp(forProject, {
          name: answer.name,
          key: answer.key,
          url: answer.url,
          source: stored?.source ?? source,
        });
        syncAppSource(forProject);
        setLifetimeHours(answer.lifetime_hours);
        if (currentProjectId.current !== forProject) return;
        setWarnings(answer.warnings);
        pendingDeploy.current = { ...properties, startedAt, runId };
        setView((current) => ({ kind: 'deploying', previous: shownApp(current) }));
      } catch (error) {
        forget(forProject, error);
        track('test_link_deploy_failed', {
          ...properties,
          stage: 'request',
          duration_ms: elapsedMs(startedAt),
          ...errorProperties(error),
        });
        if (currentProjectId.current === forProject) fail(describeNetworkError(error, t), runId);
      }
    },
    [fail, forget, syncAppSource, t],
  );

  /** Deploy the web app the generator makes from the project. */
  const deploy = useCallback(async () => {
    if (!project) return;
    await startDeploy(
      project.id,
      (stored) => {
        const payload = testAppPayload(ProjectStorageRepository.loadProject(project.id) ?? project);
        return stored ? redeployTestApp(stored.name, stored.key, payload) : createTestApp(payload);
      },
      'generator',
    );
  }, [project, startDeploy]);

  /** Deploy the app the finished Spec-Driven Agent run `runId` wrote; `automatic` when no click started it. */
  const deployRun = useCallback(
    async (runId: string, { automatic = false }: { automatic?: boolean } = {}) => {
      if (!projectId) return;
      // Only an update: the stored app may have expired since the request (the first app is a click).
      if (automatic && !getProjectTestApp(projectId)) return;
      await startDeploy(
        projectId,
        (stored) => (stored ? redeployTestAppFromRun(stored.name, stored.key, runId) : createTestAppFromRun(runId)),
        'agent_run',
        { runId, automatic },
      );
    },
    [projectId, startDeploy],
  );

  const remove = useCallback(async () => {
    if (!projectId) return;
    const app = getProjectTestApp(projectId);
    if (!app) {
      setView({ kind: 'intro' });
      return;
    }
    setRemoving(true);
    try {
      await removeTestApp(app.name, app.key);
      clearProjectTestApp(projectId);
      track('test_link_removed', {});
      // Another project may be on screen by now.
      if (currentProjectId.current === projectId) setView({ kind: 'intro' });
      toast.success(t('deploy.testLink.removed'));
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        clearProjectTestApp(projectId);
        if (currentProjectId.current === projectId) setView({ kind: 'expired' });
      } else {
        reportError(describeNetworkError(error, t), { error });
      }
    } finally {
      syncAppSource(projectId);
      setRemoving(false);
    }
  }, [projectId, syncAppSource, t]);

  const canDeploy = useMemo(() => hasWebApp(project), [project]);

  return {
    available,
    canDeploy,
    view,
    appSource,
    lifetimeHours,
    warnings,
    removing,
    refresh,
    deploy,
    deployRun,
    remove,
  };
}
