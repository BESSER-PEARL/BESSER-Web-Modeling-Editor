import grapesjs from 'grapesjs';
import { describe, expect, it } from 'vitest';
import { readFocus } from '../GraphicalUIEditor';

describe('readFocus', () => {
  it('gives the open page and the place of the selected element in the saved tree', () => {
    const editor = grapesjs.init({ headless: true, storageManager: false });
    editor.loadProjectData({
      pages: [
        { id: 'a', name: 'Books', component: '<p>one</p>' },
        { id: 'b', name: 'Orders', component: '<nav>menu</nav><main><h1>Orders</h1><p>Latest</p></main>' },
      ],
    });
    editor.Pages.select('b');
    expect(readFocus(editor)).toEqual({ pageName: 'Orders', path: [] });
    const heading = editor.getWrapper()!.components().at(1).components().at(1);
    editor.select(heading);
    expect(readFocus(editor)).toEqual({ pageName: 'Orders', path: [1, 1] });
  });
});
