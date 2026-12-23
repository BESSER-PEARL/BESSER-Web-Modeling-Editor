import React, { Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { useAppSelector } from '../../app/store/hooks';
import {
  selectActiveDiagramType,
  selectProject,
  selectWorkspaceLoading,
} from '../../app/store/workspaceSlice';
import type { RootState } from '../../app/store/store';
import { getActiveDiagram } from '../../shared/types/project';
import { BesserEditorComponent } from './uml/BesserEditorComponent';
import { EditorErrorBoundary } from '../../shared/components/error-handling/ErrorBoundary';
import { EditorSkeleton } from '../../shared/components/loading/EditorSkeleton';
import { SuspenseFallback } from '../../shared/components/loading/SuspenseFallback';

// An editor belongs to one diagram: when another one takes its tab position (its tab was deleted), it is rebuilt.
const selectEditorKey = (state: RootState): string => {
  const project = selectProject(state);
  return `${project?.id}:${project && getActiveDiagram(project, selectActiveDiagramType(state))?.id}`;
};

// Lazy-loaded heavy editor integrations (GrapesJS ~1800 lines, Quantum ~350 lines)
const GraphicalUIEditor = React.lazy(() =>
  import('./gui').then((m) => ({ default: m.GraphicalUIEditor })),
);
const QuantumEditorComponent = React.lazy(() =>
  import('./quantum/QuantumEditorComponent').then((m) => ({ default: m.QuantumEditorComponent })),
);
const KnowledgeGraphEditor = React.lazy(() =>
  import('./kg').then((m) => ({ default: m.KnowledgeGraphEditor })),
);

export const EditorView: React.FC = () => {
  const { t } = useTranslation();
  const activeDiagramType = useAppSelector(selectActiveDiagramType);
  const editorKey = useAppSelector(selectEditorKey);
  const isLoading = useAppSelector(selectWorkspaceLoading);

  if (isLoading) {
    return <EditorSkeleton />;
  }

  if (activeDiagramType === 'GUINoCodeDiagram') {
    return (
      <EditorErrorBoundary>
        <Suspense fallback={<SuspenseFallback message={t('editors.loadingGuiEditor')} />}>
          <GraphicalUIEditor key={editorKey} />
        </Suspense>
      </EditorErrorBoundary>
    );
  }

  if (activeDiagramType === 'QuantumCircuitDiagram') {
    return (
      <EditorErrorBoundary>
        <Suspense fallback={<SuspenseFallback message={t('editors.loadingQuantumEditor')} />}>
          <QuantumEditorComponent key={editorKey} />
        </Suspense>
      </EditorErrorBoundary>
    );
  }

  if (activeDiagramType === 'KnowledgeGraphDiagram') {
    return (
      <EditorErrorBoundary>
        <Suspense fallback={<SuspenseFallback message={t('editors.loadingKgEditor')} />}>
          <KnowledgeGraphEditor key={editorKey} />
        </Suspense>
      </EditorErrorBoundary>
    );
  }

  // All UML diagram types use BesserEditor
  return (
    <EditorErrorBoundary>
      <BesserEditorComponent />
    </EditorErrorBoundary>
  );
};
