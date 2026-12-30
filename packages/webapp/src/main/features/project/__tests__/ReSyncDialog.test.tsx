import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ReSyncDialog } from '../ReSyncDialog';

const resync = vi.fn();
const dispatch = vi.fn();
const traced = vi.fn(() => false);
const affected = vi.fn(() => [] as unknown[]);

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('react-toastify', () => ({ toast: { success: vi.fn() } }));
vi.mock('../../../shared/services/errors/reportError', () => ({ reportError: vi.fn() }));
vi.mock('../../../app/store/hooks', () => ({ useAppDispatch: () => dispatch }));
vi.mock('../../../app/store/workspaceSlice', () => ({ applyResyncThunk: (arg: unknown) => ({ arg }) }));
vi.mock('../../../shared/traceability/traceStore', () => ({
  isTraceabilityEnabled: () => traced(),
  loadProjectTrace: () => Promise.resolve({}),
}));
vi.mock('../../../shared/traceability/resyncImpact', () => ({ affectedFiles: () => affected() }));
vi.mock('../DatabaseSourceFields', () => ({
  DatabaseSourceFields: ({ value, onChange }: { value: { source: string }; onChange: (v: unknown) => void }) => (
    <input data-testid="source" value={value.source} onChange={(e) => onChange({ ...value, source: e.target.value })} />
  ),
  isDatabaseSourceComplete: (v: { source: string }) => v.source.length > 0,
  deviationsOf: () => [],
  requestDatabaseResync: (...args: unknown[]) => resync(...args),
}));

const project = {
  id: 'p',
  currentDiagramIndices: { ClassDiagram: 0 },
  diagrams: { ClassDiagram: [{ id: 'd', model: { elements: { a: 1 } } }] },
  sourceImport: { kind: 'ddl', dialect: 'mysql', baseDiagram: { elements: {} }, deviations: [] },
} as never;

describe('ReSyncDialog', () => {
  beforeEach(() => {
    resync.mockReset();
    traced.mockReset().mockReturnValue(false);
    affected.mockReset().mockReturnValue([]);
    dispatch.mockReset().mockReturnValue({ unwrap: () => Promise.resolve() });
  });

  it('shows the changes first and applies the merged model with the new recovery as the next base', async () => {
    resync.mockResolvedValue({
      unchanged: false, model: { elements: { a: 2 } }, recovery: { elements: { r: 1 } }, trace: undefined,
      changes: [{ kind: 'class_added', elementId: 'db:table:coupon', name: 'coupon', detail: '' }],
      conflicts: [{ elementId: 'db:column:t:c', name: 'c' }],
    });
    render(<ReSyncDialog project={project} open onOpenChange={() => undefined} />);
    fireEvent.change(screen.getByTestId('source'), { target: { value: 'CREATE TABLE coupon (id INT);' } });
    fireEvent.click(screen.getByTestId('resync-compare'));
    await screen.findByTestId('resync-result');
    expect(screen.getByTestId('resync-conflicts')).toBeTruthy();
    expect(dispatch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('resync-apply'));
    await waitFor(() => expect(dispatch).toHaveBeenCalled());
    const { arg } = dispatch.mock.calls[0][0];
    expect(arg.merged).toEqual({ elements: { a: 2 } });
    expect(arg.report.baseDiagram).toEqual({ elements: { r: 1 } });
  });

  it('offers nothing to apply when the source has not changed', async () => {
    resync.mockResolvedValue({ unchanged: true, model: {}, recovery: {}, changes: [], conflicts: [] });
    render(<ReSyncDialog project={project} open onOpenChange={() => undefined} />);
    fireEvent.change(screen.getByTestId('source'), { target: { value: 'x' } });
    fireEvent.click(screen.getByTestId('resync-compare'));
    await screen.findByTestId('resync-result');
    expect((screen.getByTestId('resync-apply') as HTMLButtonElement).disabled).toBe(true);
  });

  it('renders nothing for a project imported before the base was kept', () => {
    const old = { ...(project as object), sourceImport: { kind: 'ddl', dialect: 'mysql', deviations: [] } } as never;
    const { container } = render(<ReSyncDialog project={old} open onOpenChange={() => undefined} />);
    expect(container.innerHTML).toBe('');
  });
  it('lists the generated files the changes reach when the project records a trace', async () => {
    traced.mockReturnValue(true);
    affected.mockReturnValue([{ path: 'tables.sql', lines: [[10, 15]] }]);
    resync.mockResolvedValue({
      unchanged: false, model: {}, recovery: {}, trace: undefined, conflicts: [],
      changes: [{ kind: 'attribute_changed', elementId: 'db:column:tag:label', name: 'label', detail: '' }],
    });
    render(<ReSyncDialog project={project} open onOpenChange={() => undefined} />);
    fireEvent.change(screen.getByTestId('source'), { target: { value: 'CREATE TABLE t (id INT);' } });
    fireEvent.click(screen.getByTestId('resync-compare'));
    expect(await screen.findByTestId('resync-affected')).toHaveTextContent('tables.sql (10-15)');
  });
  it('shows the migration statements of the changes', async () => {
    resync.mockResolvedValue({
      unchanged: false, model: {}, recovery: {}, trace: undefined, conflicts: [], migration: 'ALTER TABLE "tag" ADD COLUMN "colour" VARCHAR(20);',
      changes: [{ kind: 'attribute_added', elementId: 'db:column:tag:colour', name: 'colour', detail: '' }],
    });
    render(<ReSyncDialog project={project} open onOpenChange={() => undefined} />);
    fireEvent.change(screen.getByTestId('source'), { target: { value: 'CREATE TABLE t (id INT);' } });
    fireEvent.click(screen.getByTestId('resync-compare'));
    expect(await screen.findByTestId('resync-migration')).toHaveTextContent('ADD COLUMN "colour"');
  });
});
