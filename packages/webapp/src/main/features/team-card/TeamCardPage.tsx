import React, { useEffect, useRef, useState } from 'react';
import { ApollonEditor, ApollonMode, Locale, UMLDiagramType, diagramBridge } from '@besser/wme';
import { apiClient } from '../../shared/api/api-client';
import { useAppDispatch, useAppSelector } from '../../app/store/hooks';
import { selectProject, updateTeamCardModel } from '../../app/store/workspaceSlice';
import { createTeamMetamodel, updateGroupIcons } from './team-metamodel';
import { teamCardFromModel } from './team-card-serialization';

let pendingDestroy: Promise<void> = Promise.resolve();

/** Team Card uses the same UserDiagram editor and element types as User Profile. */
export const TeamCardPage: React.FC = () => {
  const project = useAppSelector(selectProject);
  const dispatch = useAppDispatch();
  const container = useRef<HTMLDivElement>(null);
  const editor = useRef<ApollonEditor | null>(null);
  const projectId = project?.id;
  const [error, setError] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);

  useEffect(() => {
    if (!container.current || !projectId) return;
    let cancelled = false;
    let subscription: number | undefined;
    let instance: ApollonEditor | undefined;
    let previousMetamodel: ReturnType<typeof diagramBridge.getClassDiagramData>;
    let metamodel: ReturnType<typeof createTeamMetamodel>;
    void (async () => {
      await pendingDestroy;
      if (cancelled || !container.current) return;
      previousMetamodel = diagramBridge.getClassDiagramData();
      metamodel = createTeamMetamodel();
      diagramBridge.setClassDiagramData(metamodel);
      instance = new ApollonEditor(container.current, {
        type: UMLDiagramType.UserDiagram, mode: ApollonMode.Modelling, locale: Locale.en,
        readonly: false, enablePopups: true, colorEnabled: true,
      });
      const current = instance;
      editor.current = current;
      await current.nextRender;
      if (cancelled) return;
      if (project?.teamCardModel) {
        current.model = updateGroupIcons(project.teamCardModel, metamodel);
        await current.nextRender;
        if (cancelled) return;
      }
      subscription = current.subscribeToModelChange(model => dispatch(updateTeamCardModel({ projectId, model })));
    })();
    return () => {
      cancelled = true;
      const current = instance;
      if (!current) return;
      if (subscription !== undefined) {
        current.unsubscribeFromModelChange(subscription);
        dispatch(updateTeamCardModel({ projectId, model: current.model }));
      }
      if (editor.current === current) editor.current = null;
      // Do not overwrite another editor's bridge if it has already switched.
      if (previousMetamodel && diagramBridge.getClassDiagramData() === metamodel) diagramBridge.setClassDiagramData(previousMetamodel);
      pendingDestroy = pendingDestroy.then(() => new Promise<void>(resolve => setTimeout(() => { current.destroy(); resolve(); }, 0)));
    };
  }, [dispatch, projectId]);

  const download = async (format: 'json' | 'markdown') => {
    if (!project || !editor.current) return;
    setError(null); setGenerating(true);
    try {
      const model = editor.current.model;
      const teamCard = teamCardFromModel(model);
      const result = await apiClient.post<{ document: unknown; markdown: string }>('/generate-team-card', { name: project.name, description: project.description, teamCard });
      const content = format === 'json' ? JSON.stringify(result.document, null, 2) : result.markdown;
      const url = URL.createObjectURL(new Blob([content], { type: format === 'json' ? 'application/json' : 'text/markdown;charset=utf-8' }));
      const a = document.createElement('a'); a.href = url; a.download = format === 'json' ? 'team-card.json' : 'team-card.md'; a.click(); URL.revokeObjectURL(url);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not generate the Team Card.'); } finally { setGenerating(false); }
  };
  if (!project) return <div className="p-8">Open a project to create a Team Card.</div>;
  return <main className="flex h-full min-h-0 flex-col overflow-hidden">
    <header className="flex flex-wrap items-center gap-2 border-b px-4 py-2"><h1 className="mr-auto text-lg font-semibold">Team Card</h1>
      <button className="rounded border px-3 py-1 text-sm disabled:opacity-50" disabled={generating} onClick={() => void download('json')}>Export JSON</button>
      <button className="rounded border px-3 py-1 text-sm disabled:opacity-50" disabled={generating} onClick={() => void download('markdown')}>Export Markdown</button>
    </header>
    {error && <p role="alert" className="border-b p-2 text-sm text-destructive">{error}</p>}
    {project.teamCard && !project.teamCardModel && <p className="border-b p-2 text-sm">Your earlier Team Card data remains saved in the project; it is not yet represented on this canvas.</p>}
    <div ref={container} className="flex min-h-0 w-full flex-1 flex-col overflow-hidden" style={{ backgroundColor: 'var(--apollon-background, #ffffff)' }} />
  </main>;
};
