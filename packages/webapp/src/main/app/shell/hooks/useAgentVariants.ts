import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import { UMLDiagramType } from '@besser/wme';
import { reportError } from '../../../shared/services/errors/reportError';
import { track, trackFailure } from '../../../shared/services/analytics/events';
import { getActiveDiagram, isUMLModel, type ProjectDiagram, type BesserProject } from '../../../shared/types/project';
import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import { LocalStorageRepository } from '../../../shared/services/storage/local-storage-repository';
import {
  readAgentVariants,
  getActiveAgentVariantId,
} from '../../../shared/services/agent-variants/agent-variants-service';
import { useAppDispatch } from '../../store/hooks';
import { bumpEditorRevision, refreshProjectStateThunk } from '../../store/workspaceSlice';
import { useStableCallback } from '../../hooks/useStableCallback';
import type { AgentVariantOption } from '../topbar-types';

/** The active personalized agent variant, the options of the variant picker and the switch handler. */
export const useAgentVariants = (
  currentProject: BesserProject | null | undefined,
  diagram: ProjectDiagram | null | undefined,
) => {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();

  const activeAgentVariantId = useMemo(() => {
    if (currentProject?.currentDiagramType !== 'AgentDiagram') {
      return '';
    }

    const rawValue = (diagram?.config as Record<string, unknown> | undefined)?.activePersonalizedVariantId;
    return typeof rawValue === 'string' ? rawValue : '';
  }, [currentProject?.currentDiagramType, diagram?.config]);

  const agentVariantOptions = useMemo<AgentVariantOption[]>(() => {
    if (currentProject?.currentDiagramType !== 'AgentDiagram') {
      return [];
    }

    return readAgentVariants(diagram).map((variant) => ({
      id: variant.id,
      label:
        variant.configurationName && variant.configurationName !== variant.profileName
          ? `${variant.profileName} (${variant.configurationName})`
          : variant.profileName,
      description: t('shell.agentVariant.createdAt', { date: new Date(variant.createdAt).toLocaleString() }),
    }));
  }, [currentProject?.currentDiagramType, diagram, t]);

  const handleAgentVariantChange = useStableCallback(async (variantId: string) => {
    if (currentProject?.currentDiagramType !== 'AgentDiagram' || !currentProject || !diagram?.id) {
      return;
    }

    const latestProjectSnapshot = ProjectStorageRepository.loadProject(currentProject.id) || currentProject;
    const agentIndex = latestProjectSnapshot.currentDiagramIndices.AgentDiagram ?? 0;
    const activeAgentDiagram =
      latestProjectSnapshot.diagrams.AgentDiagram[agentIndex] ||
      getActiveDiagram(latestProjectSnapshot, 'AgentDiagram') ||
      diagram;
    let currentConfigRecord = (activeAgentDiagram.config ?? {}) as Record<string, unknown>;

    try {
      // Persist the current live model back into its source before switching,
      // so in-canvas edits to the active base/variant aren't discarded. When a
      // variant is active, fold the edits into its inline snapshot; on the base,
      // update the stored base model.
      const currentActiveVariantId = getActiveAgentVariantId(activeAgentDiagram);
      const liveModel = activeAgentDiagram.model;
      if (isUMLModel(liveModel) && liveModel.type === UMLDiagramType.AgentDiagram) {
        if (currentActiveVariantId) {
          const currentVariants = readAgentVariants(activeAgentDiagram);
          if (currentVariants.some((variant) => variant.id === currentActiveVariantId)) {
            currentConfigRecord = {
              ...currentConfigRecord,
              personalizedVariants: currentVariants.map((variant) =>
                variant.id === currentActiveVariantId ? { ...variant, model: structuredClone(liveModel) } : variant,
              ),
            };
          }
        } else {
          LocalStorageRepository.saveAgentBaseModel(activeAgentDiagram.id, liveModel);
        }
      }

      if (!variantId) {
        const baseModel = LocalStorageRepository.getAgentBaseModel(activeAgentDiagram.id);
        if (!baseModel) {
          track('agent_variant_switch_failed', { reason: 'no_base' });
          reportError(t('shell.agentVariant.noBaseModel'));
          return;
        }

        const success = ProjectStorageRepository.updateDiagram(
          currentProject.id,
          'AgentDiagram',
          {
            ...activeAgentDiagram,
            model: structuredClone(baseModel),
            config: {
              ...currentConfigRecord,
              activePersonalizedVariantId: null,
            },
          },
          agentIndex,
        );

        if (!success) {
          throw new Error('Could not persist base variant switch.');
        }

        await dispatch(refreshProjectStateThunk()).unwrap();
        dispatch(bumpEditorRevision());
        track('agent_variant_switched', { to_base: true, variant_count: readAgentVariants(activeAgentDiagram).length });
        toast.success(t('shell.agentVariant.switchedToBase'));
        return;
      }

      const selectedVariant = readAgentVariants(activeAgentDiagram).find((variant) => variant.id === variantId);
      if (
        !selectedVariant ||
        !isUMLModel(selectedVariant.model) ||
        selectedVariant.model.type !== UMLDiagramType.AgentDiagram
      ) {
        track('agent_variant_switch_failed', { reason: 'missing_variant' });
        reportError(t('shell.agentVariant.notAvailable'));
        return;
      }

      const variantModel = structuredClone(selectedVariant.model);

      const success = ProjectStorageRepository.updateDiagram(
        currentProject.id,
        'AgentDiagram',
        {
          ...activeAgentDiagram,
          model: variantModel,
          config: {
            ...currentConfigRecord,
            activePersonalizedVariantId: variantId,
          },
        },
        agentIndex,
      );

      if (!success) {
        throw new Error('Could not persist personalized variant switch.');
      }

      await dispatch(refreshProjectStateThunk()).unwrap();
      dispatch(bumpEditorRevision());
      track('agent_variant_switched', { to_base: false, variant_count: readAgentVariants(activeAgentDiagram).length });
      toast.success(t('shell.agentVariant.switchedToVariant', { name: selectedVariant.profileName }));
    } catch (error) {
      console.error('Failed to switch agent variant:', error);
      trackFailure('agent_variant_switch_failed', error, { reason: 'exception' });
      const message = error instanceof Error ? error.message : t('shell.agentVariant.switchFailed');
      reportError(message, { error });
    }
  });

  return { activeAgentVariantId, agentVariantOptions, handleAgentVariantChange };
};
