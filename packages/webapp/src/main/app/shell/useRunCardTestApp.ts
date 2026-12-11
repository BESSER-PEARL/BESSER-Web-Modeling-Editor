/**
 * The run cards' side of the project's test app (`useRunTestApp`): the shell
 * publishes whether test links are on and whether the project has an app, and
 * shows the app when a card asks. Showing it also reads its status, so an app
 * the app host has removed is forgotten and the cards offer "Try the app" again.
 */
import { useEffect } from 'react';
import { useAppDispatch, useAppSelector } from '../store/hooks';
import { clearShowTestAppRequest, setTestApp } from '../../features/spec-driven';
import type { TestAppSource } from '../../features/deploy/hooks/useTestLink';

export function useRunCardTestApp(
  testLink: { available: boolean; appSource: TestAppSource | null; refresh: () => Promise<void> },
  /** Open the preview panel or the test-link dialog; must be stable. */
  show: () => void,
): void {
  const dispatch = useAppDispatch();
  const { available, appSource, refresh } = testLink;
  useEffect(() => {
    dispatch(setTestApp(available ? { hasApp: appSource !== null, agentApp: appSource === 'agent_run' } : null));
  }, [dispatch, available, appSource]);
  const showRequested = useAppSelector((state) => state.specDriven.testAppShowRequested);
  useEffect(() => {
    if (!showRequested) return;
    dispatch(clearShowTestAppRequest());
    show();
    void refresh();
  }, [dispatch, showRequested, show, refresh]);
}
