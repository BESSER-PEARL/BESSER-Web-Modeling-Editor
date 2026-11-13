/**
 * The project's test link: its web app deployed to the BESSER app host.
 *
 * One app per project. The first deploy creates it (POST) and its name and key
 * are kept with the project (`testAppStorage`); later deploys replace it (PUT).
 * A deploy is answered at once and then built on the app host, so its status is
 * polled until it is ready or failed. The state lives in the shell, not in the
 * dialog, so closing the dialog does not lose a deploy.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import { ApiError } from '../../../shared/api/api-client';
import {
  createTestApp,
  getTestAppStatus,
  redeployTestApp,
  removeTestApp,
  type TestAppStatus,
} from '../../../shared/api/appHost';
import { isAppHostAvailable } from '../../../shared/api/github';
import { elapsedMs, errorProperties, track } from '../../../shared/services/analytics/events';
import { reportError } from '../../../shared/services/errors/reportError';
import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import {
  clearProjectTestApp,
  getProjectTestApp,
  setProjectTestApp,
} from '../../../shared/services/storage/testAppStorage';
import { diagramHasContent, type BesserProject } from '../../../shared/types/project';
import { describeNetworkError } from '../../../shared/utils/describeNetworkError';
import { buildProjectPayloadForBackend } from '../../../shared/utils/projectExportUtils';
import { normalizeProjectName } from '../../../shared/utils/projectName';
import { restoreBaseAgentModels, stripAgentConfigToSystem } from '../utils/restoreBaseAgentModels';

export const TEST_LINK_POLL_MS = 2000;

export type TestLinkView =
  | { kind: 'intro' }
  /** Reading the stored app's status. */
  | { kind: 'checking' }
  /** The deploy request is on its way; the app host has not answered yet. */
  | { kind: 'starting' }
  | { kind: 'deploying' }
  | { kind: 'ready'; url: string; expires: number | null }
  | { kind: 'failed'; message: string }
  /** The app expired or was removed; its name and key are forgotten. */
  | { kind: 'expired' };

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

/** The stored key no longer proves the app (the server's token changed): forget it. */
const forgetIfRejected = (projectId: string, error: unknown) => {
  if (error instanceof ApiError && error.status === 403) clearProjectTestApp(projectId);
};

export function useTestLink(project: BesserProject | null) {
  const { t } = useTranslation();
  const projectId = project?.id ?? null;
  const [available, setAvailable] = useState(false);
  const [view, setView] = useState<TestLinkView>({ kind: 'intro' });
  const [lifetimeHours, setLifetimeHours] = useState<number | null>(null);
  const [removing, setRemoving] = useState(false);
  const currentProjectId = useRef(projectId);
  // The deploy this page started, until its outcome is known.
  const pendingDeploy = useRef<{ startedAt: number; isRedeployment: boolean } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void isAppHostAvailable().then((value) => !cancelled && setAvailable(value));
    return () => {
      cancelled = true;
    };
  }, []);

  // Another project has its own app.
  useEffect(() => {
    currentProjectId.current = projectId;
    pendingDeploy.current = null;
    setView({ kind: 'intro' });
  }, [projectId]);

  const fail = useCallback((message: string) => setView({ kind: 'failed', message }), []);

  const applyStatus = useCallback(
    (forProject: string, status: TestAppStatus) => {
      if (currentProjectId.current !== forProject) return;
      const deploy = pendingDeploy.current;
      if (status.status === 'deploying') {
        setView({ kind: 'deploying' });
        return;
      }
      pendingDeploy.current = null;
      if (status.status === 'ready') {
        if (status.expires && status.deployed_at)
          setLifetimeHours(Math.round((status.expires - status.deployed_at) / 3600));
        setView({
          kind: 'ready',
          url: status.url ?? getProjectTestApp(forProject)?.url ?? '',
          expires: status.expires ?? null,
        });
        if (deploy) {
          track('test_link_deploy_succeeded', {
            is_redeployment: deploy.isRedeployment,
            duration_ms: elapsedMs(deploy.startedAt),
          });
        }
        return;
      }
      if (status.status === 'not_found') {
        clearProjectTestApp(forProject);
        setView({ kind: 'expired' });
      } else {
        fail(status.error || t('deploy.testLink.failedFallback'));
      }
      if (deploy) {
        track('test_link_deploy_failed', {
          is_redeployment: deploy.isRedeployment,
          stage: 'build',
          duration_ms: elapsedMs(deploy.startedAt),
        });
      }
    },
    [fail, t],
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
            forgetIfRejected(projectId, error);
            pendingDeploy.current = null;
            fail(describeNetworkError(error, t));
          } else {
            setView({ kind: 'deploying' }); // offline for a moment: try again
          }
        });
    }, TEST_LINK_POLL_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [view, projectId, applyStatus, fail, t]);

  /** Show the stored app's current state; called when the dialog opens. */
  const refresh = useCallback(async () => {
    if (!projectId || view.kind === 'checking' || view.kind === 'starting' || view.kind === 'deploying') return;
    const app = getProjectTestApp(projectId);
    if (!app) {
      // A first deploy that failed stays on screen until the user tries again.
      setView((current) => (current.kind === 'failed' ? current : { kind: 'intro' }));
      return;
    }
    setView({ kind: 'checking' });
    try {
      applyStatus(projectId, await getTestAppStatus(app.name, app.key));
    } catch (error) {
      forgetIfRejected(projectId, error);
      if (currentProjectId.current === projectId) fail(describeNetworkError(error, t));
    }
  }, [projectId, view.kind, applyStatus, fail, t]);

  /** Deploy the project's web app: a new app the first time, then a replacement of it. */
  const deploy = useCallback(async () => {
    if (!project) return;
    const forProject = project.id;
    const stored = getProjectTestApp(forProject);
    const isRedeployment = stored !== null;
    const startedAt = performance.now();
    pendingDeploy.current = null;
    setView({ kind: 'starting' });
    track('test_link_deploy_started', { is_redeployment: isRedeployment });
    try {
      const payload = testAppPayload(ProjectStorageRepository.loadProject(forProject) ?? project);
      const answer = stored ? await redeployTestApp(stored.name, stored.key, payload) : await createTestApp(payload);
      setProjectTestApp(forProject, { name: answer.name, key: answer.key, url: answer.url });
      setLifetimeHours(answer.lifetime_hours);
      if (currentProjectId.current !== forProject) return;
      pendingDeploy.current = { startedAt, isRedeployment };
      setView({ kind: 'deploying' });
    } catch (error) {
      forgetIfRejected(forProject, error);
      track('test_link_deploy_failed', {
        is_redeployment: isRedeployment,
        stage: 'request',
        duration_ms: elapsedMs(startedAt),
        ...errorProperties(error),
      });
      if (currentProjectId.current === forProject) fail(describeNetworkError(error, t));
    }
  }, [project, fail, t]);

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
      setView({ kind: 'intro' });
      toast.success(t('deploy.testLink.removed'));
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        clearProjectTestApp(projectId);
        setView({ kind: 'expired' });
      } else {
        reportError(describeNetworkError(error, t), { error });
      }
    } finally {
      setRemoving(false);
    }
  }, [projectId, t]);

  const canDeploy = useMemo(() => hasWebApp(project), [project]);

  return { available, canDeploy, view, lifetimeHours, removing, refresh, deploy, remove };
}
