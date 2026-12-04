import { describe, it, expect } from 'vitest';
import { buildAgentPersonalizationConfig } from '../agentPersonalizationConfig';

const profile = (personalization: Record<string, unknown>) => ({
  type: 'UserDiagram',
  elements: {
    u: { id: 'u', type: 'UserModelName', name: 'FrenchChild', personalization },
  },
  relationships: {},
}) as any;

describe('buildAgentPersonalizationConfig', () => {
  it('does not send the profile when content adaptation is off', () => {
    const config = buildAgentPersonalizationConfig(profile({ presentation: { conversationalTone: 'informal' } }));
    expect(config.conversationalTone).toBe('informal');
    expect(config).not.toHaveProperty('userProfileModel');
  });

  it('sends the profile when content adaptation is on', () => {
    const config = buildAgentPersonalizationConfig(profile({ content: { adaptContentToUserProfile: true } }));
    expect(config.adaptContentToUserProfile).toBe(true);
    expect(config.userProfileModel?.type).toBe('UserDiagram');
  });
});
