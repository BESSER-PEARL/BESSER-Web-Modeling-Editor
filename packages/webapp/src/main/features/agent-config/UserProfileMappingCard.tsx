import React from 'react';
import { useTranslation } from 'react-i18next';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import type { StoredUserProfile } from '../../shared/services/storage/local-storage-types';
import { OptionSelect } from './runtime/runtimeFields';
import { MappingMatchedRule, MappingRecommendationSignals } from './agentConfigModel';

type UserProfileMappingCardProps = {
  isLoading: boolean;
  mappingMatchedRules: MappingMatchedRule[];
  mappingSignals: MappingRecommendationSignals | null;
  userProfiles: StoredUserProfile[];
  selectedUserProfileName: string;
  setSelectedUserProfileName: React.Dispatch<React.SetStateAction<string>>;
  currentUserModel: unknown;
  handleAutoProposeConfigurationRules: () => void | Promise<void>;
  handleAutoProposeConfigurationRAG: () => void;
  handleAutoProposeConfigurationLLM: () => void | Promise<void>;
};

/** The "User Profile Mapping" card of the Personalization tab: profile picker and the propose-configuration actions. */
export const UserProfileMappingCard: React.FC<UserProfileMappingCardProps> = ({
  isLoading,
  mappingMatchedRules,
  mappingSignals,
  userProfiles,
  selectedUserProfileName,
  setSelectedUserProfileName,
  currentUserModel,
  handleAutoProposeConfigurationRules,
  handleAutoProposeConfigurationRAG,
  handleAutoProposeConfigurationLLM,
}) => {
  const { t } = useTranslation();
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('agentConfig.profileMapping.title')}</CardTitle>
        <CardDescription>{t('agentConfig.profileMapping.description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="user-profile-mapping">{t('agentConfig.profileMapping.label')}</Label>
          <OptionSelect
            id="user-profile-mapping"
            className="transition-colors hover:border-brand/30"
            value={selectedUserProfileName}
            onValueChange={setSelectedUserProfileName}
            disabled={userProfiles.length === 0}
            options={[
              {
                value: '',
                label:
                  userProfiles.length === 0
                    ? t('agentConfig.profileMapping.noTabs')
                    : t('agentConfig.profileMapping.selectProfile'),
              },
              ...userProfiles.map((profile) => ({ value: profile.name, label: profile.name })),
            ]}
          />
          {userProfiles.length === 0 && (
            <p className="text-xs text-muted-foreground">{t('agentConfig.profileMapping.createFirst')}</p>
          )}
          <p className="text-xs text-muted-foreground">
            {t('agentConfig.profileMapping.statusLine', {
              status: currentUserModel
                ? t('agentConfig.profileMapping.statusAvailable')
                : t('agentConfig.profileMapping.statusMissing'),
            })}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={handleAutoProposeConfigurationRules}
            disabled={isLoading || !selectedUserProfileName.trim()}
          >
            {t('agentConfig.propose.rules')}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={handleAutoProposeConfigurationLLM}
            disabled={isLoading || !selectedUserProfileName.trim()}
          >
            {t('agentConfig.propose.llm')}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={handleAutoProposeConfigurationRAG}
            disabled={isLoading || !selectedUserProfileName.trim()}
          >
            {t('agentConfig.propose.rag')}
          </Button>
        </div>

        {(mappingMatchedRules.length > 0 || mappingSignals) && (
          <div className="rounded-lg border border-brand/20 bg-brand/5 p-3">
            <p className="text-sm font-medium">{t('agentConfig.recommendation.title')}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {mappingMatchedRules.length > 0
                ? t('agentConfig.recommendation.matched', { count: mappingMatchedRules.length })
                : t('agentConfig.recommendation.none')}
            </p>

            {mappingSignals && (
              <p className="mt-2 text-xs text-muted-foreground">
                {t('agentConfig.recommendation.signals', {
                  age: mappingSignals.age ?? t('agentConfig.recommendation.na'),
                  languages:
                    mappingSignals.detectedLanguages.length > 0
                      ? mappingSignals.detectedLanguages.join(', ')
                      : t('agentConfig.recommendation.na'),
                  multilingual: mappingSignals.isMultilingual ? t('common.yes') : t('common.no'),
                })}
              </p>
            )}

            {mappingMatchedRules.length > 0 && (
              <div className="mt-3 space-y-2">
                {mappingMatchedRules.map((rule, index) => (
                  <div
                    key={`${rule.id || rule.label || 'rule'}-${index}`}
                    className="rounded-md border border-border bg-background px-3 py-2"
                  >
                    <p className="text-xs font-medium">
                      {rule.label || rule.id || t('agentConfig.recommendation.matchedRuleFallback')}
                    </p>
                    {rule.summary && <p className="text-xs text-muted-foreground">{rule.summary}</p>}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
};
