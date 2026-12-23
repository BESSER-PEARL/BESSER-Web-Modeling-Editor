import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Editor } from 'grapesjs';
import { setupLayoutBlocks } from '../setup/setupLayoutBlocks';
import { setProjectWithClasses } from './projectWithClasses';
import { contentOf, headlessEditor, ofType, setShop, textOf } from './screens';

vi.mock('react-toastify', () => ({ toast: { warning: vi.fn() } }));

let editor: Editor;
afterEach(() => editor.destroy());

const drop = (block: string) => {
  editor = headlessEditor();
  setupLayoutBlocks(editor);
  const page = editor.Pages.add({ id: 'p', name: 'Page' })!;
  page.getMainComponent().components((editor.BlockManager.get(block).getContent() as () => object)() as any);
  return contentOf(editor, 'Page');
};

describe('the dashboard blocks', () => {
  it.each(['kpi-row', 'kpi-dashboard', 'analytics-dashboard'])('%s counts the records of the classes instead of showing made-up numbers', (block) => {
    setShop();
    const content = drop(block);
    expect(ofType(content, 'metric-card').map((card) => card.getAttributes()['data-source'])).toEqual(['PurchaseOrder', 'Customer', 'Product']);
    expect(textOf(content[0])).not.toMatch(/\d|Drop/);
  });

  it('charts the records by an enumeration', () => {
    setShop();
    expect(ofType(drop('analytics-dashboard'), 'bar-chart').map((chart) => chart.getAttributes()['chart-title'])).toEqual(['Purchase orders by status']);
  });

  it('has a card to connect while there are no classes', () => {
    setProjectWithClasses({});
    expect(ofType(drop('kpi-row'), 'metric-card')).toHaveLength(1);
  });
});
