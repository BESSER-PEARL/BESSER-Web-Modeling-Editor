import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAppDispatch, useAppSelector } from '../../store/hooks';
import { useStableCallback } from '../../hooks/useStableCallback';
import { clearTestAppRequest, setTestApp } from '../../../features/spec-driven';
import { shouldDeployRun, shownApp, useTestLink } from '../../../features/deploy/hooks/useTestLink';
import { globalConfirm } from '../../../shared/services/confirm/globalConfirm';
import type { BesserProject } from '../../../shared/types/project';

/** The test-app panel needs room beside the canvas: Tailwind's `xl`. */
const APP_PREVIEW_MEDIA = '(min-width: 1280px)';

/**
 * The project's test app in the shell: the test-link dialog, the app preview panel beside the canvas, and
 * deploying a finished agent run's app when its card asks. Split out of `WorkspaceShell.tsx`.
 */
export function useWorkspaceTestApp(currentProject: BesserProject | null) {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  // The test app beside the canvas; open or closed for this session only.
  const [isAppPreviewOpen, setIsAppPreviewOpen] = useState(false);
  const testLink = useTestLink(currentProject, { previewOpen: isAppPreviewOpen });
  const [isTestLinkOpen, setIsTestLinkOpen] = useState(false);
  const openTestLink = useStableCallback(() => {
    setIsTestLinkOpen(true);
    void testLink.refresh();
  });
  const [hasRoomForAppPreview, setHasRoomForAppPreview] = useState(
    () => typeof window.matchMedia === 'function' && window.matchMedia(APP_PREVIEW_MEDIA).matches,
  );
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia(APP_PREVIEW_MEDIA);
    const handleChange = () => setHasRoomForAppPreview(query.matches);
    query.addEventListener('change', handleChange);
    return () => query.removeEventListener('change', handleChange);
  }, []);
  const canShowAppPreview = testLink.available && hasRoomForAppPreview;
  const toggleAppPreview = useStableCallback(() => {
    if (!isAppPreviewOpen) void testLink.refresh();
    setIsAppPreviewOpen(!isAppPreviewOpen);
  });
  const showAppPreview = useStableCallback(() => {
    setIsTestLinkOpen(false);
    setIsAppPreviewOpen(true);
  });
  // The generator's web app replaces an app the agent wrote only after a yes.
  const deployGeneratorApp = useStableCallback(async () => {
    if (
      testLink.appSource === 'agent_run' &&
      !(await globalConfirm({
        title: t('deploy.testLink.replaceAgentAppTitle'),
        description: t('deploy.testLink.replaceAgentApp'),
        confirmLabel: t('deploy.testLink.replace'),
      }))
    ) {
      return;
    }
    await testLink.deploy();
  });
  // The panel's icon is one click from the app: removing a public link and its data asks first.
  const removeTestApp = useStableCallback(async () => {
    if (
      await globalConfirm({
        title: t('deploy.appPreview.removeTitle'),
        description: t('deploy.appPreview.removeDescription'),
        confirmLabel: t('deploy.testLink.remove'),
      })
    ) {
      await testLink.remove();
    }
  });
  const retryTestLink = useStableCallback(() => {
    const failedRun = testLink.view.kind === 'failed' ? testLink.view.runId : undefined;
    void (failedRun ? testLink.deployRun(failedRun) : deployGeneratorApp());
  });
  // Run cards offer "Try the app" from this.
  useEffect(() => {
    dispatch(setTestApp(testLink.available ? { hasApp: testLink.appSource !== null } : null));
  }, [dispatch, testLink.available, testLink.appSource]);
  // A finished agent run's app: deployed on a click on its card, or by itself to update an existing test app.
  const testAppRequest = useAppSelector((state) => state.specDriven.testAppRequest);
  const deployRunApp = useStableCallback(async (request: NonNullable<typeof testAppRequest>) => {
    if (!currentProject) return;
    if (!shouldDeployRun(request, { projectId: currentProject.id, hasApp: testLink.appSource !== null })) return;
    const { runId, automatic } = request;
    if (canShowAppPreview) {
      setIsTestLinkOpen(false);
      setIsAppPreviewOpen(true);
    } else if (!automatic) {
      setIsTestLinkOpen(true);
    }
    // The running version goes on screen first, so it stays there during the update.
    if (testLink.appSource !== null && !shownApp(testLink.view)) await testLink.refresh();
    await testLink.deployRun(runId, { automatic });
  });
  useEffect(() => {
    // A run reattached after a reload can finish before the server has said whether it offers test links.
    if (!testAppRequest || !testLink.available) return;
    dispatch(clearTestAppRequest());
    void deployRunApp(testAppRequest);
  }, [dispatch, testAppRequest, testLink.available, deployRunApp]);
  return {
    testLink,
    isTestLinkOpen,
    setIsTestLinkOpen,
    openTestLink,
    isAppPreviewOpen,
    setIsAppPreviewOpen,
    canShowAppPreview,
    toggleAppPreview,
    showAppPreview,
    deployGeneratorApp,
    removeTestApp,
    retryTestLink,
  };
}
