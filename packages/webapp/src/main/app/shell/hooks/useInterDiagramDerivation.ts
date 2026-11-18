import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import { reportError } from '../../../shared/services/errors/reportError';
import { track, trackFailure } from '../../../shared/services/analytics/events';
import {
  reportDerivationWarnings,
  useGenerateComponentDiagram,
  useGenerateDeploymentDiagram,
} from '../../../features/inter-diagram';
import { DIAGRAM_LIMIT_REACHED, thunkErrorMessage } from '../workspaceShellHelpers';

/** Handlers of the "derive Component / Deployment diagram" menu actions (BPMN -> Component -> Deployment). */
export const useInterDiagramDerivation = () => {
  const { t } = useTranslation();
  const deriveComponentDiagram = useGenerateComponentDiagram();
  const handleDeriveComponentDiagram = useCallback(async () => {
    try {
      const r = await deriveComponentDiagram();
      if (!r.ok) {
        const reasonKey =
          r.reason === 'no-pools'
            ? 'interDiagram.derive.component.noPools'
            : r.reason === 'no-lanes-in-any-pool'
              ? 'interDiagram.derive.component.noLanes'
              : 'interDiagram.derive.component.notBpmn';
        track('inter_diagram_derive_failed', { kind: 'component', reason: r.reason });
        reportError(t('interDiagram.derive.component.failed', { reason: t(reasonKey) }));
        return;
      }
      track('inter_diagram_derived', { kind: 'component', warnings_count: r.warnings.length });
      if (r.warnings.length > 0) {
        reportDerivationWarnings(
          '[inter-diagram]',
          t('interDiagram.derive.component.doneWithWarnings', { count: r.warnings.length }),
          r.warnings,
          t,
        );
      } else {
        toast.success(t('interDiagram.derive.component.done'));
      }
    } catch (err) {
      // addDiagramThunk rejects at the per-type diagram limit; any other
      // rejection is reported with its own message.
      console.error('[inter-diagram] derivation failed:', err);
      const message = thunkErrorMessage(err);
      const limitReached = DIAGRAM_LIMIT_REACHED.test(message);
      trackFailure('inter_diagram_derive_failed', err, {
        kind: 'component',
        reason: limitReached ? 'limit_reached' : 'exception',
      });
      const reason = limitReached ? t('interDiagram.derive.component.limitReached') : message;
      reportError(t('interDiagram.derive.component.failed', { reason }), { error: err });
    }
  }, [deriveComponentDiagram, t]);

  const deriveDeploymentDiagram = useGenerateDeploymentDiagram();
  const handleDeriveDeploymentDiagram = useCallback(async () => {
    try {
      const r = await deriveDeploymentDiagram();
      if (!r.ok) {
        const reasonKey =
          r.reason === 'no-components'
            ? 'interDiagram.derive.deployment.noComponents'
            : 'interDiagram.derive.deployment.notComponentDiagram';
        track('inter_diagram_derive_failed', { kind: 'deployment', reason: r.reason });
        reportError(t('interDiagram.derive.deployment.failed', { reason: t(reasonKey) }));
        return;
      }
      track('inter_diagram_derived', { kind: 'deployment', warnings_count: r.warnings.length });
      if (r.warnings.length > 0) {
        reportDerivationWarnings(
          '[inter-diagram]',
          t('interDiagram.derive.deployment.doneWithWarnings', { count: r.warnings.length }),
          r.warnings,
          t,
        );
      } else {
        toast.success(t('interDiagram.derive.deployment.done'));
      }
    } catch (err) {
      console.error('[inter-diagram] deployment derivation failed:', err);
      const message = thunkErrorMessage(err);
      const limitReached = DIAGRAM_LIMIT_REACHED.test(message);
      trackFailure('inter_diagram_derive_failed', err, {
        kind: 'deployment',
        reason: limitReached ? 'limit_reached' : 'exception',
      });
      const reason = limitReached ? t('interDiagram.derive.deployment.limitReached') : message;
      reportError(t('interDiagram.derive.deployment.failed', { reason }), { error: err });
    }
  }, [deriveDeploymentDiagram, t]);

  return { handleDeriveComponentDiagram, handleDeriveDeploymentDiagram };
};
