import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import { Provider, useSelector } from 'react-redux';

const trackMock = vi.hoisted(() => vi.fn());
vi.mock('../../../shared/services/analytics/events', () => ({ track: trackMock }));

import { BesserEditorContext } from '../../../features/editors';
import { addDiagramThunk, createProjectThunk, openDiagramThunk, selectActiveDiagram, switchDiagramTypeThunk, workspaceReducer } from '../../store/workspaceSlice';
import { QualityCheckFindingsPanel } from '../QualityCheckFindingsPanel';
import {
  getValidationFindings,
  keepValidationFindingsFor,
  openValidationFindings,
  setValidationFindings,
} from '../../../shared/services/validation/validationFindings';

// Issue #896: a finding of the quality check selects and centres the elements it is about.
const editor = {
  getNodes: () => [
    { id: 'c1', data: { name: 'Book', attributes: [{ id: 'a1', name: 'title' }, { id: 'a2', name: 'title' }] } },
    { id: 'c2', data: { name: 'Empty' } },
  ],
  getEdges: () => [{ id: 'e1', source: 'c1', target: 'c2' }],
  select: vi.fn(),
  scrollToElement: vi.fn(() => Promise.resolve(true)),
};

const renderPanel = (diagramKey = 'd1') =>
  render(
    <BesserEditorContext.Provider value={{ editor: editor as any, setEditor: () => {} }}>
      <QualityCheckFindingsPanel diagramKey={diagramKey} />
    </BesserEditorContext.Provider>,
  );

const showFindings = (findings: any[]) =>
  act(() => {
    setValidationFindings(findings);
    openValidationFindings();
  });

const findingButton = (text: string) => screen.getByText(text).closest('button') as HTMLButtonElement;

describe('QualityCheckFindingsPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setValidationFindings([]);
  });

  it('selects the elements of a clicked finding and centres the canvas on the first', () => {
    renderPanel();
    showFindings([{ message: "Duplicate attribute name 'title'", severity: 'error', elementIds: ['a2', 'c1'] }]);

    fireEvent.click(findingButton("Duplicate attribute name 'title'"));

    expect(editor.select).toHaveBeenCalledWith(['a2', 'c1']);
    expect(editor.scrollToElement).toHaveBeenCalledWith('a2');
    expect(trackMock).toHaveBeenCalledWith('quality_check_finding_focused', { severity: 'error', element_count: 2 });
  });

  it('keeps the findings of a diagram that opens because of them, until another one opens', () => {
    const { rerender } = renderPanel('pages');
    const open = (diagramKey: string) => rerender(
      <BesserEditorContext.Provider value={{ editor: editor as any, setEditor: () => {} }}>
        <QualityCheckFindingsPanel diagramKey={diagramKey} />
      </BesserEditorContext.Provider>,
    );
    showFindings([{ message: 'Unknown type', severity: 'error', elementIds: ['a1'] }]);
    act(() => keepValidationFindingsFor('classes'));
    open('classes');
    expect(findingButton('Unknown type')).toBeEnabled();
    open('agent');
    expect(screen.queryByText('Unknown type')).toBeNull();
  });

  it('keeps them when another diagram of the type was the active one', async () => {
    localStorage.clear();
    const store = configureStore({ reducer: { workspace: workspaceReducer } });
    await store.dispatch(createProjectThunk({ name: 'Hotel', description: '', owner: '' })).unwrap();
    await store.dispatch(addDiagramThunk({ diagramType: 'ClassDiagram', title: 'Imported' })).unwrap();
    await store.dispatch(switchDiagramTypeThunk({ diagramType: 'GUINoCodeDiagram' })).unwrap();
    const used = store.getState().workspace.project!.diagrams.ClassDiagram[0].id;
    const shown: (string | undefined)[] = [];
    const Shell = () => {
      const diagramKey = useSelector(selectActiveDiagram)?.id;
      shown.push(diagramKey);
      return <QualityCheckFindingsPanel diagramKey={diagramKey} />;
    };
    render(<Provider store={store}><Shell /></Provider>);
    showFindings([{ message: 'Unknown type', severity: 'error', elementIds: ['a1'] }]);
    act(() => keepValidationFindingsFor(used));

    // Not in act(), which would render only the last diagram and hide the ones on the way.
    void store.dispatch(openDiagramThunk({ diagramType: 'ClassDiagram', index: 0 }));
    await waitFor(() => expect(shown[shown.length - 1]).toBe(used));
    expect(screen.getByText('Unknown type')).toBeInTheDocument();
  });

  it('only uses the ids on the canvas, and an edge counts', () => {
    renderPanel();
    showFindings([{ message: 'On an association', severity: 'warning', elementIds: ['gone', 'e1'] }]);

    fireEvent.click(findingButton('On an association'));

    expect(editor.select).toHaveBeenCalledWith(['e1']);
    expect(editor.scrollToElement).toHaveBeenCalledWith('e1');
  });

  it('lists a finding without elements on the canvas but does not make it clickable', () => {
    renderPanel();
    showFindings([
      { message: 'No element', severity: 'error', elementIds: [] },
      { message: 'On the class diagram only', severity: 'error', elementIds: ['k1'] },
    ]);

    for (const text of ['No element', 'On the class diagram only']) {
      const button = findingButton(text);
      expect(button.disabled).toBe(true);
      fireEvent.click(button);
    }
    expect(editor.select).not.toHaveBeenCalled();
  });

  it('strips the status emoji the backend prefixes', () => {
    renderPanel();
    showFindings([{ message: "✅ [Book inv a] 'self.title <> x'", severity: 'info', elementIds: ['c1'] }]);

    expect(screen.getByText("[Book inv a] 'self.title <> x'")).toBeTruthy();
  });

  it('closes, and drops the findings when another diagram is shown', () => {
    const { rerender } = renderPanel('d1');
    showFindings([{ message: 'A finding', severity: 'warning', elementIds: ['c2'] }]);

    fireEvent.click(screen.getByRole('button', { name: 'Close the findings' }));
    expect(screen.queryByText('A finding')).toBeNull();
    expect(getValidationFindings().findings).toHaveLength(1);

    rerender(
      <BesserEditorContext.Provider value={{ editor: editor as any, setEditor: () => {} }}>
        <QualityCheckFindingsPanel diagramKey="d2" />
      </BesserEditorContext.Provider>,
    );
    expect(getValidationFindings().findings).toEqual([]);
  });
});
