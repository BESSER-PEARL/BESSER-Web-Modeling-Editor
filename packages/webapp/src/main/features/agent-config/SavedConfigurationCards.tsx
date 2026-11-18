import React from 'react';
import { useTranslation } from 'react-i18next';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import type { StoredAgentConfiguration } from '../../shared/services/storage/local-storage-types';
import { OptionSelect } from './runtime/runtimeFields';

type SavedConfigurationCardsProps = {
  savedConfigs: StoredAgentConfiguration[];
  selectedConfigId: string;
  setSelectedConfigId: React.Dispatch<React.SetStateAction<string>>;
  activeConfigId: string | null;
  activeConfigName: string;
  configurationName: string;
  setConfigurationName: React.Dispatch<React.SetStateAction<string>>;
  configurationNameMissing: boolean;
  isLoading: boolean;
  selectedConfig: StoredAgentConfiguration | null;
  handleLoadSavedConfiguration: (configId?: string) => void;
  handleDeleteSavedConfiguration: (configId?: string) => void | Promise<void>;
  handleResetToDefaults: () => void | Promise<void>;
  handleSaveAndApply: () => void | Promise<void>;
  handleDownload: () => void;
  handleUpload: (event: React.ChangeEvent<HTMLInputElement>) => void;
  uploadInputRef: React.RefObject<HTMLInputElement>;
};

/** The "Save this customization" and "Import / Export" cards of the Personalization tab. */
export const SavedConfigurationCards: React.FC<SavedConfigurationCardsProps> = ({
  savedConfigs,
  selectedConfigId,
  setSelectedConfigId,
  activeConfigId,
  activeConfigName,
  configurationName,
  setConfigurationName,
  configurationNameMissing,
  isLoading,
  selectedConfig,
  handleLoadSavedConfiguration,
  handleDeleteSavedConfiguration,
  handleResetToDefaults,
  handleSaveAndApply,
  handleDownload,
  handleUpload,
  uploadInputRef,
}) => {
  const { t } = useTranslation();
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>{t('agentConfig.save.title')}</CardTitle>
          <CardDescription>{t('agentConfig.save.description')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="configuration-name">{t('agentConfig.save.nameLabel')}</Label>
            <Input
              id="configuration-name"
              name="configuration-name"
              autoComplete="off"
              value={configurationName}
              placeholder={t('agentConfig.save.namePlaceholder')}
              onChange={(event) => setConfigurationName(event.target.value)}
              aria-invalid={configurationNameMissing || undefined}
              aria-describedby={configurationNameMissing ? 'configuration-name-error' : undefined}
            />
            {configurationNameMissing && (
              <p id="configuration-name-error" className="text-xs text-destructive">
                {t('agentConfig.toasts.nameBeforeSave')}
              </p>
            )}
            {activeConfigId ? (
              <div className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
                <Badge variant="secondary">{t('agentConfig.save.activeBadge')}</Badge>
                <span>{activeConfigName || t('agentConfig.save.unnamed')}</span>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">{t('agentConfig.save.notLinked')}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="saved-configurations">{t('agentConfig.save.savedLabel')}</Label>
            <OptionSelect
              id="saved-configurations"
              value={selectedConfigId}
              onValueChange={setSelectedConfigId}
              disabled={savedConfigs.length === 0}
              options={[
                {
                  value: '',
                  label:
                    savedConfigs.length === 0 ? t('agentConfig.noSavedYet') : t('agentConfig.save.selectCustomization'),
                },
                ...savedConfigs.map((entry) => ({ value: entry.id, label: entry.name })),
              ]}
            />
            {selectedConfig && (
              <p className="text-xs text-muted-foreground">
                {t('agentConfig.save.lastUpdated', {
                  date: new Date(selectedConfig.savedAt).toLocaleString(),
                })}
              </p>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => handleLoadSavedConfiguration()}
              disabled={!selectedConfigId}
            >
              {t('agentConfig.save.loadSelected')}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => handleDeleteSavedConfiguration()}
              disabled={!selectedConfigId}
            >
              {t('common.delete')}
            </Button>
          </div>

          <Separator />

          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={handleSaveAndApply} disabled={isLoading || configurationNameMissing}>
              {isLoading ? t('agentConfig.save.applying') : t('agentConfig.save.saveAndApply')}
            </Button>
            <Button type="button" variant="outline" onClick={handleResetToDefaults} disabled={isLoading}>
              {t('agentConfig.save.resetDefaults')}
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t('agentConfig.importExport.title')}</CardTitle>
          <CardDescription>{t('agentConfig.importExport.description')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={handleDownload}>
              {t('agentConfig.importExport.downloadJson')}
            </Button>
            <Button type="button" variant="outline" onClick={() => uploadInputRef.current?.click()}>
              {t('agentConfig.importExport.uploadJson')}
            </Button>
            <input
              ref={uploadInputRef}
              type="file"
              accept="application/json"
              className="hidden"
              tabIndex={-1}
              aria-hidden
              onChange={handleUpload}
            />
          </div>
          <p className="text-xs text-muted-foreground">{t('agentConfig.importExport.uploadNote')}</p>
        </CardContent>
      </Card>
    </div>
  );
};
