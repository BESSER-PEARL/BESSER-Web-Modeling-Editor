/**
 * Dialogs nobody had opened were mounted at startup under the root error boundary only: one file that could not be
 * fetched (KgRefineModal, PersonalizationOverviewDialog, the assistant) replaced the editor with "Something went wrong".
 */
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { toast } from 'react-toastify';
import { RoutedApplication } from '../application';

const failed = vi.hoisted(() => ({ files: [] as string[] }));
const unreachable = vi.hoisted(() => (name: string) => () => {
  failed.files.push(name);
  throw new Error(`Failed to fetch dynamically imported module: ${name}`);
});
vi.mock('../../features/knowledge-graph/refine/KgRefineModal', unreachable('KgRefineModal'));
vi.mock('../../features/assistant/components/AssistantWidget', unreachable('AssistantWidget'));
vi.mock('../../features/export/ExportDialog', unreachable('ExportDialog'));
vi.mock('../shell/WorkspaceShell', () => ({
  WorkspaceShell: ({ onExportProject }: { onExportProject: () => void }) => <button onClick={onExportProject}>Export</button>,
}));

beforeEach(() => {
  failed.files = [];
  toast.dismiss();
});

it('keeps the editor when a part beside it cannot be fetched, and says so', async () => {
  render(<RoutedApplication />);

  expect(await screen.findByText(/could not be opened/)).toBeInTheDocument();
  expect(failed.files).toEqual(['AssistantWidget']); // a dialog nobody opened is not even fetched
  // By text: the Projects dialog, once open, hides the page behind it from role queries.
  await screen.findByRole('dialog', { name: 'Projects' });
  fireEvent.click(screen.getByText('Export'));

  await vi.waitFor(() => expect(failed.files).toContain('ExportDialog'));
  expect(screen.getByText('Export')).toBeInTheDocument();
  expect(screen.queryByText('Something went wrong')).toBeNull();
});
