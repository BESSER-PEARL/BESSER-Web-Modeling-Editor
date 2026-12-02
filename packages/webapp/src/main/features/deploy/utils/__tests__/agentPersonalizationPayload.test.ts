import { describe, expect, it } from 'vitest';
import { hasPersonalizationVariants } from '../agentPersonalizationPayload';

const project = (elements: Record<string, unknown>, relationships: Record<string, unknown> = {}) => ({
  diagrams: { UserDiagram: [{ model: { type: 'UserDiagram', version: '3.0.0', elements, relationships } }] },
}) as any;

describe('deployment personalization availability', () => {
  it('does not offer personalization for an empty diagram or an unconfigured profile', () => {
    expect(hasPersonalizationVariants(project({}))).toBe(false);
    expect(hasPersonalizationVariants(project({ u: { id: 'u', type: 'UserModelName', className: 'User', attributes: [] } }))).toBe(false);
  });

  it('recognizes authored rules on a connected box or attribute', () => {
    const elements = {
      u: { id: 'u', type: 'UserModelName', className: 'User', attributes: [] },
      box: { id: 'box', type: 'UserModelName', className: 'Disability', attributes: ['a'] },
      a: { id: 'a', type: 'UserModelAttribute', name: 'severity = high', personalization: { presentation: { size: 20 } } },
    };
    expect(hasPersonalizationVariants(project(elements, { link: { source: { element: 'u' }, target: { element: 'box' } } }))).toBe(true);
    expect(hasPersonalizationVariants(project(elements))).toBe(false);
  });
});
