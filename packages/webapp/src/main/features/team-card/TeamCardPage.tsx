import React, { useEffect, useRef, useState } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { downloadFile } from '../../shared/utils/download';
import { ApollonEditor, ApollonMode, Locale, UMLDiagramType, diagramBridge } from '@besser/wme';
import { apiClient } from '../../shared/api/api-client';
import { useAppDispatch, useAppSelector } from '../../app/store/hooks';
import { selectProject, updateTeamCardModel } from '../../app/store/workspaceSlice';
import { createTeamMetamodel, updateGroupIcons } from './team-metamodel';
import { teamCardFromModel } from './team-card-serialization';
import { includeTeamSummaryDetails } from './team-card-summary';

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
  const [generated, setGenerated] = useState<{ document: unknown; markdown: string } | null>(null);
  const [previewFormat, setPreviewFormat] = useState<'markdown' | 'json'>('markdown');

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
        readonly: false, enablePopups: true, enablePersonalization: false, colorEnabled: true,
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

  const generate = async (format: 'json' | 'markdown' | 'preview') => {
    if (!project || !editor.current) return;
    setError(null); setGenerating(true);
    try {
      const teamCard = teamCardFromModel(editor.current.model);
      const result = await apiClient.post<{ document: unknown; markdown: string }>('/generate-team-card', { name: project.name, description: project.description, teamCard });
      result.markdown = includeTeamSummaryDetails(result.markdown, teamCard);
      if (format === 'preview') {
        setPreviewFormat('markdown');
        setGenerated(result);
      } else {
        downloadFile(format === 'json' ? JSON.stringify(result.document, null, 2) : result.markdown,
          format === 'json' ? 'team-card.json' : 'team-card.md',
          format === 'json' ? 'application/json' : 'text/markdown;charset=utf-8');
      }
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not generate the Team Card.'); } finally { setGenerating(false); }
  };
  if (!project) return <div className="p-8">Open a project to create a Team Card.</div>;
  return <main className="flex h-full min-h-0 flex-col overflow-hidden">
    <header className="flex flex-wrap items-center gap-2 border-b px-4 py-2"><h1 className="mr-auto text-lg font-semibold">Team Card</h1>
      <button className="rounded border px-3 py-1 text-sm disabled:opacity-50" disabled={generating} onClick={() => void generate('preview')}>Preview card</button>
      <button className="rounded border px-3 py-1 text-sm disabled:opacity-50" disabled={generating} onClick={() => void generate('json')}>Export JSON</button>
      <button className="rounded border px-3 py-1 text-sm disabled:opacity-50" disabled={generating} onClick={() => void generate('markdown')}>Export Markdown</button>
    </header>
    {error && <p role="alert" className="border-b p-2 text-sm text-destructive">{error}</p>}
    {project.teamCard && !project.teamCardModel && <p className="border-b p-2 text-sm">Your earlier Team Card data remains saved in the project; it is not yet represented on this canvas.</p>}
    <div ref={container} className="flex min-h-0 w-full flex-1 flex-col overflow-hidden" style={{ backgroundColor: 'var(--apollon-background, #ffffff)' }} />
    <Dialog open={generated !== null} onOpenChange={(open) => { if (!open) setGenerated(null); }}>
      <DialogContent className="max-w-5xl">
        <DialogHeader><DialogTitle>Generated Team Card</DialogTitle><DialogDescription>Generated from the current diagram.</DialogDescription></DialogHeader>
        <div className="flex gap-2">
          <button type="button" className="rounded border px-3 py-1 text-sm" aria-pressed={previewFormat === 'markdown'} onClick={() => setPreviewFormat('markdown')}>Card</button>
          <button type="button" className="rounded border px-3 py-1 text-sm" aria-pressed={previewFormat === 'json'} onClick={() => setPreviewFormat('json')}>JSON</button>
        </div>
        {generated && (previewFormat === 'json' ? <pre className="max-h-[60vh] overflow-auto rounded bg-muted p-4 text-xs">{JSON.stringify(generated.document, null, 2)}</pre> :
          <div className="max-h-[60vh] overflow-auto text-sm [&_h1]:mb-3 [&_h1]:text-xl [&_h1]:font-semibold [&_h2]:mb-2 [&_h2]:mt-5 [&_h2]:text-lg [&_h2]:font-semibold [&_h3]:mb-2 [&_h3]:mt-4 [&_h3]:font-semibold [&_h4]:mt-3 [&_h4]:font-medium [&_li]:ml-5 [&_li]:list-disc [&_table]:w-full [&_table]:text-left [&_td]:border [&_td]:p-2 [&_th]:border [&_th]:p-2"><Markdown remarkPlugins={[remarkGfm]}>{generated.markdown}</Markdown></div>)}
      </DialogContent>
    </Dialog>
  </main>;
};
