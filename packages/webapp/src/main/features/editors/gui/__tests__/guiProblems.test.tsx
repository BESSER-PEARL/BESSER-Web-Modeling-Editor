/** The list of what the pages lost, with its offers to repair. */
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Editor } from 'grapesjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GuiProblems } from '../GuiProblems';
import { headlessEditor, setShop } from './screens';

vi.mock('react-toastify', () => ({ toast: { warning: vi.fn() } }));

let editor: Editor;
afterEach(() => {
  cleanup();
  editor.destroy();
});

/** The table of a page with this filter, or another part, with the list of problems open. */
async function review(filter: string, part?: object) {
  setShop();
  editor = headlessEditor();
  editor.loadProjectData({ pages: [{ id: 'p', name: 'Home', component: { type: 'wrapper', components: [
    part ?? { type: 'table', attributes: { 'data-source': 'Customer', 'chart-title': 'All', filter, columns: [{ field: 'name', label: 'Name', columnType: 'field' }] } },
  ] } }] } as never);
  vi.spyOn(editor, 'store').mockResolvedValue({} as never);
  render(<GuiProblems editor={editor} />);
  await act(async () => fireEvent.click(screen.getByText('Review')));
  return editor.Pages.getAll()[0].getMainComponent().components().at(0);
}

describe('a condition on a field that is gone', () => {
  it('can be removed, and the other conditions stay', async () => {
    const table = await review("name = 'x' and gone = 1");
    await act(async () => fireEvent.click(screen.getByText('Remove it')));
    expect(table.getAttributes().filter).toBe("name = 'x'");
  });

  it('can be removed from a series, whose chart has no filter of its own', async () => {
    const chart = await review('', { type: 'bar-chart', attributes: { series: JSON.stringify([
      { name: 'S', 'data-source': 'Customer', 'label-field': 'name', 'data-field': 'name', filter: "name = 'x' and gone = 1" }]) } });
    await act(async () => fireEvent.click(screen.getByText('Remove it')));
    expect(JSON.parse(chart.getAttributes().series)[0].filter).toBe("name = 'x'");
  });

  // "Remove it" deleted the whole filter, and the app then listed every record
  it.each(["(name = 'x') and (gone = 1)", "name = 'x' or gone = 1"])('is only shown when rows cannot show the filter: %s', async (filter) => {
    const table = await review(filter);
    expect(screen.getByRole('listitem')).toHaveTextContent('gone');
    expect(screen.getByText('Show it')).toBeInTheDocument();
    expect(screen.queryByText('Remove it')).not.toBeInTheDocument();
    expect(table.getAttributes().filter).toBe(filter);
  });
});

describe('a layer of a map that lost its class', () => {
  it('can be removed, and the map keeps the others', async () => {
    const layers = [{ name: 'Gone', type: 'points', dataSource: 'Town' }, { name: 'All', type: 'points', dataSource: 'Customer' }];
    const map = await review('', { type: 'map', attributes: { 'map-layers': JSON.stringify(layers) } });
    await act(async () => fireEvent.click(screen.getByText('Remove it')));
    expect(JSON.parse(map.getAttributes()['map-layers'])).toEqual([layers[1]]);
    expect(editor.getWrapper()!.components()).toHaveLength(1);
  });
});
