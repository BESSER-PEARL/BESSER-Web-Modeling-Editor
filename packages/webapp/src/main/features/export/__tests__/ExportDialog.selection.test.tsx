/**
 * The dialog opened with only the class diagram ticked, so a backup made with the defaults missed the screens and
 * every other diagram, without a word about it.
 */
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ExportDialog } from '../ExportDialog';

const diagram = (id: string) => ({ id, title: id, model: {} });
const project = { id: 'p1', diagrams: { ClassDiagram: [diagram('c1')], GUINoCodeDiagram: [diagram('g1')], AgentDiagram: [diagram('a1')] } };

const exportProjectById = vi.hoisted(() => vi.fn());
vi.mock('../useExportProjectJSON', () => ({ exportProjectById }));
vi.mock('../../../app/hooks/useProject', () => ({ useProject: () => ({ currentProject: project }) }));
vi.mock('../../../app/store/hooks', () => ({ useAppSelector: () => null }));
vi.mock('../../../shared/types/project', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  diagramHasContent: () => true,
}));

it('exports every diagram of the project unless the user unticks some', async () => {
  render(<ExportDialog open onOpenChange={() => {}} currentDiagramTitle="Classes" />);

  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Export as JSON' })));

  expect(exportProjectById).toHaveBeenCalledWith(project, expect.arrayContaining(['ClassDiagram', 'GUINoCodeDiagram', 'AgentDiagram']), false);
});
