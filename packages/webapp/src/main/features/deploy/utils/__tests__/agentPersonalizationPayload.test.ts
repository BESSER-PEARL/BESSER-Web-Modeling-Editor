import { describe, expect, it } from 'vitest';
import type { BesserEdge, BesserNode } from '@besser/wme';
import { hasPersonalizationVariants } from '../agentPersonalizationPayload';
// eslint-disable-next-line no-restricted-imports -- shared v4 UserDiagram test fixtures
import { box, link, row, userDiagram } from '../../../../shared/utils/__tests__/userDiagramFixtures';

const project = (nodes: BesserNode[], edges: BesserEdge[] = []) =>
  ({ diagrams: { UserDiagram: [{ model: userDiagram(nodes, edges) }] } }) as any;

describe('deployment personalization availability', () => {
  it('does not offer personalization for an empty diagram or an unconfigured profile', () => {
    expect(hasPersonalizationVariants(project([]))).toBe(false);
    expect(hasPersonalizationVariants(project([box('u', 'User')]))).toBe(false);
  });

  it('recognizes authored rules on a connected box or attribute', () => {
    const nodes = [
      box('u', 'User'),
      box('box', 'Disability', {
        rows: [row('a', 'severity', 'high', { personalization: { presentation: { size: 20 } } })],
      }),
    ];
    expect(hasPersonalizationVariants(project(nodes, [link('link', 'u', 'box')]))).toBe(true);
    expect(hasPersonalizationVariants(project(nodes))).toBe(false);
  });
});
