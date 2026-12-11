/**
 * The run card's test-app action ("Try the app", "Open the test app", "Update
 * the test app anyway"): a click asks the shell, which owns the test link, to
 * deploy the run's app or to show the project's test app.
 * Undefined while test links are off.
 */
import { useCallback, useMemo } from 'react';
import { useAppDispatch, useAppSelector } from '../../../app/store/hooks';
import { requestShowTestApp, requestTestApp } from '../state/specDrivenSlice';

export function useRunTestApp() {
  const dispatch = useAppDispatch();
  const testApp = useAppSelector((state) => state.specDriven.testApp);
  const onDeploy = useCallback(
    (runId: string) => dispatch(requestTestApp({ runId, automatic: false, clean: true })),
    [dispatch],
  );
  const onShow = useCallback(() => dispatch(requestShowTestApp()), [dispatch]);
  return useMemo(
    () => (testApp ? { hasApp: testApp.hasApp, onDeploy, onShow } : undefined),
    [testApp, onDeploy, onShow],
  );
}
