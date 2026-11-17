import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const project = {
  currentDiagramIndices: { ClassDiagram: 0 },
  diagrams: {
    ClassDiagram: [
      {
        model: {
          version: '4.0.0',
          type: 'ClassDiagram',
          nodes: [
            {
              id: 'c1',
              type: 'class',
              position: { x: 0, y: 0 },
              data: { name: 'User', attributes: [{ id: 'a1', name: 'email', attributeType: 'str' }], methods: [] },
            },
            {
              id: 'e1',
              type: 'class',
              position: { x: 0, y: 0 },
              data: { name: 'Role', stereotype: 'Enumeration', attributes: [{ id: 'l1', name: 'ADMIN' }], methods: [] },
            },
          ],
          edges: [{ id: 'r1', type: 'ClassBidirectional', source: 'c1', target: 'e1', data: {} }],
        },
      },
    ],
  },
};
vi.mock('../../../../app/hooks/useProject', () => ({ useProject: () => ({ currentProject: project }) }));

import { ModelOverviewPanel } from '../ModelOverviewPanel';

afterEach(cleanup);

describe('ModelOverviewPanel', () => {
  it('sends the id of the clicked class, attribute, enum literal or relationship', () => {
    const onFocusElement = vi.fn();
    render(<ModelOverviewPanel onClose={() => {}} onFocusElement={onFocusElement} />);

    fireEvent.click(screen.getByRole('button', { name: 'User' }));
    fireEvent.click(screen.getByRole('button', { name: /email/ }));
    fireEvent.click(screen.getByRole('button', { name: 'ADMIN' }));
    fireEvent.click(screen.getByRole('button', { name: /association/ }));

    expect(onFocusElement.mock.calls.map(([id]) => id)).toEqual(['c1', 'a1', 'l1', 'r1']);
  });
});
