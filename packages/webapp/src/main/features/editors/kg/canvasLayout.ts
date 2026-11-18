import type { BaseLayoutOptions, Core, NodeSingular } from 'cytoscape';
import type { KGNodeData } from './types';
import type { KnowledgeGraphLayout } from '../../../shared/types/project';

/* Layout and viewport helpers for the Cytoscape canvas (pure, no React). */

/** Deterministic, synchronous grid layout in pure JS. */
export function assignGridPositions(nodes: KGNodeData[]): KGNodeData[] {
  if (nodes.length === 0) return nodes;
  const cols = Math.max(1, Math.ceil(Math.sqrt(nodes.length)));
  const DX = 220;
  const DY = 130;
  return nodes.map((n, i) => ({
    ...n,
    position: { x: (i % cols) * DX, y: Math.floor(i / cols) * DY },
  }));
}

/** Layout options: the base shape plus each algorithm's own keys (fcose's are not in Cytoscape's typings). */
type KgLayoutOptions = BaseLayoutOptions & Record<string, unknown>;

/** Cytoscape layout option bag for the given algorithm. */
export function layoutOptions(algorithm: Exclude<KnowledgeGraphLayout, 'grid'>): KgLayoutOptions {
  if (algorithm === 'concentric') {
    return {
      name: 'concentric',
      fit: true,
      padding: 30,
      // High-degree nodes sit in the central ring.
      concentric: (node: NodeSingular) => node.degree(false),
      levelWidth: () => 1,
      // Tight but still collision-free. `minNodeSpacing` controls the gap
      // between nodes on the same ring; `spacingFactor` < 1 pulls the
      // rings inward so labels stay readable.
      minNodeSpacing: 6,
      spacingFactor: 0.75,
      avoidOverlap: true,
      animate: false,
    };
  }
  // fcose — force-directed. Deterministic enough for our purposes and fast.
  // Spacing tuned for readable ontology graphs: edges land around 150 px,
  // nodes repel strongly so labels don't crowd each other.
  return {
    name: 'fcose',
    quality: 'default',
    randomize: true,
    animate: false,
    fit: true,
    padding: 50,
    nodeSeparation: 150,
    idealEdgeLength: 170,
    nodeRepulsion: 12000,
    edgeElasticity: 0.45,
    gravity: 0.25,
    gravityRange: 3.8,
    packComponents: true,
  };
}

/** Padding kept between the graph's bounding box and the canvas edges when
 *  fitting the view. */
export const FIT_PADDING = 40;

/** Cytoscape caches the container's dimensions and only refreshes them on
 *  `cy.resize()` (or a window resize). The KG canvas, however, changes size
 *  without any window resize — the app shell's sidebar collapses, the toolbar
 *  wraps to a second row, the browser panel layout shifts — after which
 *  `cy.width()` / `cy.height()` still report the size the canvas had at mount.
 *  Every viewport operation therefore refreshes the cache first; skipping this
 *  is what makes `fit` / `center` land the graph off to one side. */
export function refreshSize(cy: Core): Core {
  cy.resize();
  return cy;
}

/** Fit every element into the (freshly measured) viewport. */
export function fitAll(cy: Core): void {
  refreshSize(cy).fit(undefined, FIT_PADDING);
}

/** Run a Cytoscape layout and invoke `onDone` once `layoutstop` fires.
 *  Some layouts (fcose notably) compute positions over multiple ticks even
 *  with `animate: false`; persisting positions inline after `.run()` would
 *  snapshot the initial (0,0) placement for all nodes. */
export function runCyLayout(cy: Core, algorithm: Exclude<KnowledgeGraphLayout, 'grid'>, onDone: () => void): void {
  if (cy.nodes().empty()) {
    onDone();
    return;
  }
  const layout = cy.layout(layoutOptions(algorithm));
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    onDone();
  };
  layout.one('layoutstop', finish);
  layout.run();
  // Safety net in case the layout instance never emits `layoutstop`
  // (shouldn't happen, but don't want to leave the persist step stranded).
  setTimeout(finish, 2000);
}

/** True when the graph's stored positions look usable. False if any node is
 *  missing a finite position or if 3+ nodes are clustered in the same ~50px
 *  cell — the tell-tale sign of a stale bad-layout state where many nodes
 *  ended up stacked at (or near) the same spot (typically the origin). The
 *  50px cell size is larger than a typical node and larger than the tiny
 *  jitter cose tends to produce for nodes it failed to separate. */
export function hasMeaningfulPositions(nodes: KGNodeData[]): boolean {
  if (nodes.length === 0) return true;
  const CELL = 50;
  const counts = new Map<string, number>();
  for (const n of nodes) {
    const p = n.position;
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return false;
    const key = `${Math.floor(p.x / CELL)}:${Math.floor(p.y / CELL)}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  for (const c of counts.values()) if (c >= 3) return false;
  return true;
}
