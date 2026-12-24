import type { UMLModel } from '@besser/wme';
import { aggregateProfilePersonalization } from '../../../shared/utils/personalization-aggregation';
import { mergeSingletonBoxes, reinjectHiddenContainers } from '../../../shared/utils/user-profile-graph';

/**
 * The configuration sent to `/transform-agent-model-json` to personalize an agent for one profile.
 *
 * The flat config comes from the profile's per-element personalization specs. The raw profile model is
 * attached only when the profile asks to adapt the content to it: the backend then builds the profile
 * document from it (`generate_user_profile_document`). Without that rule the profile must not change the
 * replies, e.g. a French-speaking profile must not translate the agent.
 */
export function buildAgentPersonalizationConfig(profileModel: UMLModel): Record<string, any> {
  const mergedProfile = reinjectHiddenContainers(mergeSingletonBoxes(profileModel));
  const { configuration } = aggregateProfilePersonalization(mergedProfile);
  return {
    ...configuration,
    ...(configuration.adaptContentToUserProfile === true
      ? { userProfileModel: structuredClone(mergedProfile) }
      : {}),
  };
}
