/**
 * The run card's test-app action ("Try the app", "Update the test app anyway"):
 * a click asks the shell, which owns the test link, to deploy the run's app.
 * Undefined while test links are off.
 */
import { useCallback, useMemo } from 'react';
import { useAppDispatch, useAppSelector } from '../../../app/store/hooks';
import { requestTestApp } from '../state/specDrivenSlice';

export function useRunTestApp() {
  const dispatch = useAppDispatch();
  const testApp = useAppSelector((state) => state.specDriven.testApp);
  const onDeploy = useCallback(
    (runId: string) => dispatch(requestTestApp({ runId, automatic: false, clean: true })),
    [dispatch],
  );
  return useMemo(() => (testApp ? { hasApp: testApp.hasApp, onDeploy } : undefined), [testApp, onDeploy]);
}
