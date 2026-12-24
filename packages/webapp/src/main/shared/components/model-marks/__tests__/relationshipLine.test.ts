import { afterEach, describe, expect, it } from 'vitest';
import { relationshipLine } from '../ModelMarks';

afterEach(() => {
  document.body.innerHTML = '';
});

/** A React Flow edge: a `<g data-id>` around its hit path and its visible path. */
function reactFlowEdge(id: string) {
  document.body.innerHTML = `<svg><g class="react-flow__edge" data-id="${id}"><path class="react-flow__edge-interaction"></path><path class="react-flow__edge-path"></path></g></svg>`;
  const edge = document.querySelector(`[data-id="${id}"]`)!;
  const path = edge.querySelector('path.react-flow__edge-path')!;
  // jsdom lays nothing out: a 100 px horizontal line drawn at zoom 2, panned by (10, 20).
  Object.assign(path, {
    getTotalLength: () => 100,
    getPointAtLength: (at: number) => ({ x: at, y: 0 }),
    getScreenCTM: () => ({ a: 2, b: 0, c: 0, d: 2, e: 10, f: 20 }),
  });
  Object.assign(edge, { getBoundingClientRect: () => ({ left: 10, top: 20, width: 200, height: 2 }) });
}

describe('relationshipLine', () => {
  it('samples the visible path of a React Flow edge, relative to the marks layer', () => {
    reactFlowEdge('r1');
    // The layer starts 5 px right of and 8 px below the page origin.
    const line = relationshipLine('r1', { left: 5, top: 12, right: 205, width: 200, height: 2 });
    expect(line?.[0]).toEqual({ x: 5, y: 12 });
    expect(line?.[line.length - 1]).toEqual({ x: 205, y: 12 });
  });

  it('gives no line for an element that draws no path', () => {
    document.body.innerHTML = '<div data-id="c1"></div>';
    expect(relationshipLine('c1', { left: 0, top: 0, right: 10, width: 10, height: 10 })).toBeNull();
  });
});
