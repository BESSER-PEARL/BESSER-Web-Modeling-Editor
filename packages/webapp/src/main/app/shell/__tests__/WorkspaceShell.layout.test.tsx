import React from 'react';
import { render } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { store } from '../../store/store';
import { WorkspaceShell } from '../WorkspaceShell';

// jsdom has no layout, so this pins the class that keeps <main> inside the window; the
// bounding-box check is tests/e2e/knowledge-graph-layout.spec.ts.
// BESSER-PEARL/BESSER#915, #918: <main> is a flex item with `overflow: clip`, which is not a
// scroll container, so without `min-width: 0` it grew to its content's min-content width:
// the Cytoscape canvas's inline pixel width plus the KG inspector. The inspector opened past
// the window's right edge, and after a zoom-out or resize the canvas never shrank back,
// taking its controls bar (Add relation, Export HTML, undo, redo) off-screen with it.
beforeAll(() => {
  if (!('ResizeObserver' in window)) {
    (window as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

describe('WorkspaceShell layout', () => {
  it('lets <main> shrink below its content width', () => {
    render(
      <Provider store={store}>
        <MemoryRouter>
          <WorkspaceShell
            onOpenProjectHub={vi.fn()}
            onOpenTemplateDialog={vi.fn()}
            onExportProject={vi.fn()}
            onGenerate={vi.fn()}
            onQualityCheck={vi.fn()}
            generatorMode="class"
          >
            <div />
          </WorkspaceShell>
        </MemoryRouter>
      </Provider>,
    );

    const main = document.getElementById('main');
    expect(main).not.toBeNull();
    expect(main).toHaveClass('flex-1', 'overflow-clip', 'min-w-0');
  });
});
