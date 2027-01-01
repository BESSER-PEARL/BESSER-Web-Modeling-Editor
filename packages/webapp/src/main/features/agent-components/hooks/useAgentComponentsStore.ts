import React, { useCallback } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { track } from '../../../shared/services/analytics/events';
import type { Id } from 'react-toastify';
import { AgentComponentType, UMLModelComponent, type UMLModel } from '@besser/wme';

import { useAppSelector } from '../../../app/store/hooks';
import { selectActiveDiagram, selectProject } from '../../../app/store/workspaceSlice';
import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import { getActiveDiagram, isUMLModel } from '../../../shared/types/project';
import { getAgentComponents, normalizeStoredAgentModel } from '../../../shared/utils/projectExportUtils';
import { dropTransitionsOfRemovedIntents } from '../../../shared/utils/removedIntentTransitions';
import type { SqlDatabaseEntry } from '../../agent-config';
import {
  DEFAULT_AGENT_CONFIG_FORM,
  agentConfigFormToYaml,
  buildConfigYaml,
} from '../../agent-config';
import {
  AgentComponents,
  CreatableComponentType,
  addIntentBody,
  componentsOfType,
  createAgentComponent,
  defaultLlmAfterRename,
  removeComponent,
  renameIntentInTransitions,
  removeIntentBody,
  mergeOrder,
  putBack,
  stripBounds,
} from '../agentComponentModel';
import { dismissUndoToasts, showTransitionsRemoved } from '../ui/transitionsRemovedToast';

const EMPTY_SQL_DATABASE: SqlDatabaseEntry = {
  name: '',
  dialect: 'postgresql',
  database: '',
  host: 'localhost',
  port: '5432',
  username: '',
  password: '',
};

/** `model` with the `removed` transitions back in their place; the runtime tries them in this order. */
function restoreTransitions<M extends { edges?: unknown[] }>(model: M, removed: unknown[], order: string[]): M {
  const { nodes, edges } = model as unknown as UMLModel;
  const states = new Set(nodes.map((node) => node.id));
  // Not one whose state is gone by now.
  const usable = (removed as UMLModel['edges']).filter((edge) => states.has(edge.source) && states.has(edge.target));
  const byId = new Map([...usable, ...edges].map((edge) => [edge.id, edge]));
  const ids = putBack(edges.map((edge) => edge.id), usable.map((edge) => edge.id), order);
  return { ...model, edges: ids.map((id) => byId.get(id)) };
}

/**
 * Read/write access to the active AgentDiagram's components, SQL databases and default LLM.
 *
 * Reads come from Redux (the stored diagram, normalized); writes go to project storage, whose
 * change notification flows back into Redux — and from there into the diagram bridge, which
 * BesserEditorComponent keeps in sync.
 */
export function useAgentComponentsStore() {
  const activeDiagram = useAppSelector(selectActiveDiagram);
  const project = useAppSelector(selectProject);

  const components = React.useMemo(() => getAgentComponents(activeDiagram), [activeDiagram]);

  const byType = React.useMemo(
    () => ({
      llms: componentsOfType(components, AgentComponentType.AgentLLM),
      intents: componentsOfType(components, AgentComponentType.AgentIntent),
      tools: componentsOfType(components, AgentComponentType.AgentTool),
      skills: componentsOfType(components, AgentComponentType.AgentSkill),
      workspaces: componentsOfType(components, AgentComponentType.AgentWorkspace),
      rags: componentsOfType(components, AgentComponentType.AgentRagElement),
      guis: componentsOfType(components, AgentComponentType.AgentGUI),
    }),
    [components],
  );

  const sqlDatabases: SqlDatabaseEntry[] = React.useMemo(() => {
    const dbs = (activeDiagram?.agentConfigForm as { db?: { sqlDatabases?: unknown } } | undefined)?.db?.sqlDatabases;
    return Array.isArray(dbs) ? (dbs as SqlDatabaseEntry[]) : [];
  }, [activeDiagram]);

  const llmNames = React.useMemo(
    () => byType.llms.map((llm) => llm.name).filter(Boolean) as string[],
    [byType.llms],
  );

  const defaultLlmName = String(activeDiagram?.config?.default_llm_name || '');

  // Canvas states are v4 nodes; reasoning states are `AgentState` nodes with
  // `data.stateType === 'reasoning'` (legacy: a separate `AgentReasoningState` type).
  const hasReasoningState = React.useMemo(() => {
    const nodes = activeDiagram && isUMLModel(activeDiagram.model) ? activeDiagram.model.nodes || [] : [];
    return nodes.some(
      (node) =>
        (node.type as string) === 'AgentReasoningState' ||
        ((node.type as string) === 'AgentState' && (node.data as { stateType?: unknown } | undefined)?.stateType === 'reasoning'),
    );
  }, [activeDiagram]);

  // ── Write helpers (always against the latest stored diagram) ────────────

  const loadLatestDiagram = useCallback(() => {
    if (!project) return null;
    const latest = ProjectStorageRepository.loadProject(project.id) || project;
    return getActiveDiagram(latest, 'AgentDiagram') ?? null;
  }, [project]);

  const writeComponents = useCallback(
    (
      updater: (current: AgentComponents) => AgentComponents,
      // Optional same-write change to the rest of the model, given the components before the update.
      transformModel?: <M extends { edges?: unknown[] }>(model: M, before: AgentComponents) => M,
      // Write only while the diagram with this id is the active one.
      onlyIn?: string,
    ) => {
      const diagram = loadLatestDiagram();
      if (!project || !diagram || (onlyIn && diagram.id !== onlyIn)) return;
      const baseModel = normalizeStoredAgentModel(diagram);
      const before = getAgentComponents(diagram);
      const next = stripBounds(updater({ ...before }));
      const model = baseModel && transformModel ? transformModel(baseModel, before) : baseModel;
      ProjectStorageRepository.updateDiagram(project.id, 'AgentDiagram', {
        ...diagram,
        model: model ? { ...model, components: next } : diagram.model,
        lastUpdate: new Date().toISOString(),
      });
    },
    [project, loadLatestDiagram],
  );

  const writeConfig = useCallback(
    (updater: (config: Record<string, unknown>) => Record<string, unknown>) => {
      const diagram = loadLatestDiagram();
      if (!project || !diagram) return;
      ProjectStorageRepository.updateDiagram(project.id, 'AgentDiagram', {
        ...diagram,
        config: updater({ ...(diagram.config || {}) }),
        lastUpdate: new Date().toISOString(),
      });
    },
    [project, loadLatestDiagram],
  );

  const writeSqlDatabases = useCallback(
    (updater: (dbs: SqlDatabaseEntry[]) => SqlDatabaseEntry[]) => {
      const diagram = loadLatestDiagram();
      if (!project || !diagram) return;
      const currentForm = (diagram.agentConfigForm as typeof DEFAULT_AGENT_CONFIG_FORM | undefined) || {
        ...DEFAULT_AGENT_CONFIG_FORM,
      };
      const currentDbs: SqlDatabaseEntry[] = Array.isArray(currentForm?.db?.sqlDatabases) ? currentForm.db.sqlDatabases : [];
      const nextForm = {
        ...DEFAULT_AGENT_CONFIG_FORM,
        ...currentForm,
        db: { ...(currentForm.db || DEFAULT_AGENT_CONFIG_FORM.db), sqlDatabases: updater(currentDbs) },
      };
      // Same migration as the config editor: an older project's hand-written
      // configYaml (no form yet) becomes the custom YAML instead of being lost.
      let customYaml = typeof diagram.agentConfigCustomYaml === 'string' ? diagram.agentConfigCustomYaml : '';
      if (
        typeof diagram.agentConfigCustomYaml !== 'string' &&
        !diagram.agentConfigForm &&
        typeof diagram.configYaml === 'string' &&
        diagram.configYaml !== agentConfigFormToYaml(DEFAULT_AGENT_CONFIG_FORM)
      ) {
        customYaml = diagram.configYaml;
      }
      ProjectStorageRepository.updateDiagram(project.id, 'AgentDiagram', {
        ...diagram,
        agentConfigForm: nextForm as unknown as Record<string, unknown>,
        agentConfigCustomYaml: customYaml,
        configYaml: buildConfigYaml(nextForm, customYaml),
        lastUpdate: new Date().toISOString(),
      });
    },
    [project, loadLatestDiagram],
  );

  // ── Component actions ─────────────────────────────────────────────────

  /** Add a new component of `type`; returns its id. */
  const addComponent = useCallback(
    (type: CreatableComponentType): string => {
      const component = createAgentComponent(type);
      writeComponents((current) => ({ ...current, [component.id]: component }));
      track('agent_component_changed', { change: 'added', type });
      return component.id;
    },
    [writeComponents],
  );

  const updateComponent = useCallback(
    (id: string, updates: Partial<UMLModelComponent>) => {
      const target = components[id];
      if (target && (target.type as string) === AgentComponentType.AgentLLM && typeof updates.name === 'string') {
        const nextDefault = defaultLlmAfterRename(defaultLlmName, byType.llms, id, updates.name);
        if (nextDefault !== defaultLlmName) {
          writeConfig((config) => ({ ...config, default_llm_name: nextDefault }));
        }
      }
      const renamesIntent = !!target && (target.type as string) === AgentComponentType.AgentIntent && typeof updates.name === 'string';
      writeComponents(
        (current) => ({ ...current, [id]: { ...current[id], ...updates } }),
        renamesIntent
          ? (model, before) => {
              const oldName = before[id]?.name ?? '';
              // Another intent still answers to the old name: leave its transitions alone.
              const shared = Object.values(before).some(
                (c) => c.id !== id && (c.type as string) === AgentComponentType.AgentIntent && c.name === oldName,
              );
              return shared ? model : renameIntentInTransitions(model, oldName, updates.name as string);
            }
          : undefined,
      );
    },
    [components, byType.llms, defaultLlmName, writeComponents, writeConfig],
  );

  // The canvas keeps its own copy of the model, so an undo is offered only while this page
  // shows the diagram it belongs to.
  const diagramId = activeDiagram?.id;
  const undoToasts = React.useRef<Id[]>([]);
  // Component and transition ids in the order they had, also those removed since.
  const order = React.useRef<string[]>([]);
  React.useEffect(
    () => () => {
      dismissUndoToasts(undoToasts.current.splice(0));
      order.current = [];
    },
    [diagramId],
  );

  /**
   * Remove a component (and what it owns). Removing the default LLM clears the default;
   * removing an intent also removes the transitions that wait for it, as the assistant does.
   */
  const removeAgentComponent = useCallback(
    (id: string) => {
      const target = components[id];
      writeComponents(
        (current) => removeComponent(current, id),
        (model, before) => {
          const { model: next, dropped } = dropTransitionsOfRemovedIntents(
            { ...model, components: before },
            { ...model, components: removeComponent(before, id) },
          );
          const edges = (model.edges ?? []) as UMLModel['edges'];
          order.current = mergeOrder(order.current, [...Object.keys(before), ...edges.map((edge) => edge.id)]);
          if (dropped.length > 0) {
            const kept = new Set(next.edges);
            const removed = edges.filter((edge) => !kept.has(edge));
            const own = Object.keys(before).filter((key) => key === id || before[key].owner === id);
            const undo = () =>
              writeComponents(
                (current) => {
                  const all = { ...before, ...current };
                  return Object.fromEntries(putBack(Object.keys(current), own, order.current).map((key) => [key, all[key]]));
                },
                (latest) => restoreTransitions(latest, removed, order.current),
                diagramId,
              );
            undoToasts.current.push(showTransitionsRemoved(dropped, undo));
          }
          return next;
        },
      );
      if (target) track('agent_component_changed', { change: 'removed', type: String(target.type) });
      if (target && (target.type as string) === AgentComponentType.AgentLLM && target.name && target.name === defaultLlmName) {
        writeConfig((config) => ({ ...config, default_llm_name: '' }));
      }
    },
    [components, defaultLlmName, diagramId, writeComponents, writeConfig],
  );

  const setDefaultLlm = useCallback(
    (llmName: string) => writeConfig((config) => ({ ...config, default_llm_name: llmName })),
    [writeConfig],
  );

  /** Add an empty training sentence to an intent; returns its id. */
  const addTrainingSentence = useCallback(
    (intentId: string): string => {
      const bodyId = uuidv4();
      writeComponents((current) => addIntentBody(current, intentId, bodyId));
      return bodyId;
    },
    [writeComponents],
  );

  const removeTrainingSentence = useCallback(
    (intentId: string, bodyId: string) => writeComponents((current) => removeIntentBody(current, intentId, bodyId)),
    [writeComponents],
  );

  const updateTrainingSentence = useCallback(
    (bodyId: string, name: string) => writeComponents((current) => ({ ...current, [bodyId]: { ...current[bodyId], name } })),
    [writeComponents],
  );

  // ── SQL databases (live in the agent config form, not in components) ──

  /** Append an empty SQL database; returns its index. */
  const addSqlDatabase = useCallback((): number => {
    writeSqlDatabases((dbs) => [...dbs, { ...EMPTY_SQL_DATABASE }]);
    track('agent_component_changed', { change: 'added', type: 'SqlDatabase' });
    return sqlDatabases.length;
  }, [writeSqlDatabases, sqlDatabases.length]);

  const removeSqlDatabase = useCallback(
    (index: number) => {
      writeSqlDatabases((dbs) => dbs.filter((_, i) => i !== index));
      track('agent_component_changed', { change: 'removed', type: 'SqlDatabase' });
    },
    [writeSqlDatabases],
  );

  const updateSqlDatabase = useCallback(
    (index: number, updates: Partial<SqlDatabaseEntry>) =>
      writeSqlDatabases((dbs) => dbs.map((db, i) => (i === index ? { ...db, ...updates } : db))),
    [writeSqlDatabases],
  );

  return {
    activeDiagram,
    components,
    ...byType,
    sqlDatabases,
    llmNames,
    defaultLlmName,
    hasReasoningState,
    addComponent,
    updateComponent,
    removeComponent: removeAgentComponent,
    setDefaultLlm,
    addTrainingSentence,
    removeTrainingSentence,
    updateTrainingSentence,
    addSqlDatabase,
    removeSqlDatabase,
    updateSqlDatabase,
  };
}

export type AgentComponentsStore = ReturnType<typeof useAgentComponentsStore>;
