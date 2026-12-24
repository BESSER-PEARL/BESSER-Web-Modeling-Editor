import { createElement, useCallback, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { toast } from 'react-toastify';
import { useTranslation } from 'react-i18next';
import { useAppSelector } from '../../../app/store/hooks';
import { selectActiveDiagram, selectProject } from '../../../app/store/workspaceSlice';
import { isUMLModel, type ProjectDiagram } from '../../../shared/types/project';
import { elapsedMs } from '../../../shared/services/analytics/events';
import { FailureMessage } from '../../../shared/services/errors/describeRequestFailure';
import { describeServerError, trackGeneration } from '../useGeneratorExecution';
import { useGenerateCode } from './useGenerateCode';

const GOVERNANCE_DSL_ERROR = /^Invalid Governance DSL on merging gateway '([^']+)'(?=:|$)/;
const DEPLOYMENT_DIAGRAM_REQUIRED = /DeploymentDiagram is required for the Docker Compose generator/i;

/** True when some element of the diagram carries an Agent diagram link. */
function hasLinkedAgent(diagram: ProjectDiagram | null | undefined): boolean {
  if (!diagram || !isUMLModel(diagram.model)) return false;
  return diagram.model.nodes.some((node) => {
    const ref = (node.data as { agentModelRef?: unknown }).agentModelRef;
    return typeof ref === 'string' && ref.length > 0;
  });
}

/**
 * Docker Compose generation for the project's Deployment diagram. Runs through
 * the shared project generation path; only the backend errors specific to
 * this generator get their own messages.
 */
export function useGenerateDockerCompose(): { generate: () => Promise<void>; isLoading: boolean } {
  const { t } = useTranslation();
  const generateCode = useGenerateCode();
  const activeDiagram = useAppSelector(selectActiveDiagram);
  const project = useAppSelector(selectProject);
  const [isLoading, setIsLoading] = useState(false);
  /** A ref, because the menu item still takes clicks while the menu closes. */
  const isRunning = useRef(false);

  const describeError = useCallback(
    (status: number, detail: string): ReactNode => {
      const governance = status === 422 ? detail.match(GOVERNANCE_DSL_ERROR) : null;
      if (governance) {
        return createElement(FailureMessage, {
          message: t('generation.dockerCompose.invalidGovernance', { gateway: governance[1] }),
          details: detail,
        });
      }
      if (DEPLOYMENT_DIAGRAM_REQUIRED.test(detail)) {
        return t('generation.dockerCompose.deploymentDiagramRequired');
      }
      return describeServerError(status, detail);
    },
    [t],
  );

  const generate = useCallback(async () => {
    if (isRunning.current) return;
    isRunning.current = true;
    setIsLoading(true);
    const startedAt = performance.now();
    try {
      const result = await generateCode(null, 'docker_compose', activeDiagram?.title ?? '', {}, undefined, undefined, {
        describeError,
      });
      trackGeneration('docker_compose', result, { project, source: 'menu', durationMs: elapsedMs(startedAt) });
      if (result.ok && !hasLinkedAgent(activeDiagram)) {
        toast.warning(t('generation.dockerCompose.noLinkedAgents'));
      }
    } finally {
      isRunning.current = false;
      setIsLoading(false);
    }
  }, [activeDiagram, describeError, generateCode, project, t]);

  return { generate, isLoading };
}
