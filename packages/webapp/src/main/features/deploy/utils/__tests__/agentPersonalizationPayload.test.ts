import { describe, expect, it } from 'vitest';
import { hasPersonalizationVariants } from '../agentPersonalizationPayload';

const box = (id: string, className: string, attributes: unknown[] = []) => ({
  id,
  type: 'UserModelName',
  position: { x: 0, y: 0 },
  width: 200,
  height: 50,
  data: { name: id, className, attributes, methods: [] },
});
const link = (id: string, source: string, target: string) => ({
  id,
  type: 'UserModelLink',
  source,
  target,
  data: { points: [] },
});
const project = (nodes: unknown[], edges: unknown[] = []) =>
  ({
    diagrams: {
      UserDiagram: [
        { model: { version: '4.0.0', id: 'm', title: 'Users', type: 'UserDiagram', nodes, edges, assessments: {} } },
      ],
    },
  }) as any;

describe('deployment personalization availability', () => {
  it('does not offer personalization for an empty diagram or an unconfigured profile', () => {
    expect(hasPersonalizationVariants(project([]))).toBe(false);
    expect(hasPersonalizationVariants(project([box('u', 'User')]))).toBe(false);
  });

  it('recognizes authored rules on a connected box or attribute', () => {
    const nodes = [
      box('u', 'User'),
      box('box', 'Disability', [
        {
          id: 'a',
          name: 'severity',
          attributeOperator: '==',
          value: 'high',
          personalization: { presentation: { size: 20 } },
        },
      ]),
    ];
    expect(hasPersonalizationVariants(project(nodes, [link('l', 'u', 'box')]))).toBe(true);
    expect(hasPersonalizationVariants(project(nodes))).toBe(false);
  });
});
