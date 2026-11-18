import React from 'react';
import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { Checkbox } from '@/components/ui/checkbox';
import type {
  AgentConfigurationPayload,
  AgentLanguageComplexity,
  AgentSentenceLength,
  InterfaceStyleSetting,
  VoiceStyleSetting,
} from '../../shared/types/agent-config';
import { OptionSelect } from './runtime/runtimeFields';
import {
  SHOW_WIP_AGENT_CONFIG_FIELDS,
  defaultInterfaceStyle,
  INTERFACE_SIZE_MIN,
  INTERFACE_SIZE_MAX,
  INTERFACE_LINE_SPACING_MIN,
  INTERFACE_LINE_SPACING_MAX,
  interfaceColorOptions,
} from './agentConfigModel';

type PresentationSectionProps = {
  agentLanguage: string;
  setAgentLanguage: React.Dispatch<React.SetStateAction<string>>;
  activeCustomizationSection: string | null;
  toggleCustomizationSection: (section: string) => void;
  customizationSectionRefs: React.MutableRefObject<Record<string, HTMLDivElement | null>>;
  agentStyle: AgentConfigurationPayload['agentStyle'];
  setAgentStyle: React.Dispatch<React.SetStateAction<AgentConfigurationPayload['agentStyle']>>;
  languageComplexity: AgentLanguageComplexity;
  setLanguageComplexity: React.Dispatch<React.SetStateAction<AgentLanguageComplexity>>;
  sentenceLength: AgentSentenceLength;
  setSentenceLength: React.Dispatch<React.SetStateAction<AgentSentenceLength>>;
  interfaceStyle: InterfaceStyleSetting;
  updateInterfaceStyle: <K extends keyof InterfaceStyleSetting>(field: K, value: InterfaceStyleSetting[K]) => void;
  sizeText: string;
  setSizeText: React.Dispatch<React.SetStateAction<string>>;
  lineSpacingText: string;
  setLineSpacingText: React.Dispatch<React.SetStateAction<string>>;
  voiceStyle: VoiceStyleSetting;
  setVoiceStyle: React.Dispatch<React.SetStateAction<VoiceStyleSetting>>;
  showVoiceControls: boolean;
  avatarData: string | null;
  handleAvatarUpload: (event: React.ChangeEvent<HTMLInputElement>) => void;
  handleAvatarRemove: () => void;
  useAbbreviations: boolean;
  setUseAbbreviations: React.Dispatch<React.SetStateAction<boolean>>;
};

/** The "Presentation" section of the Personalization overview: language, style, readability, voice and avatar. */
export const PresentationSection: React.FC<PresentationSectionProps> = ({
  agentLanguage,
  setAgentLanguage,
  activeCustomizationSection,
  toggleCustomizationSection,
  customizationSectionRefs,
  agentStyle,
  setAgentStyle,
  languageComplexity,
  setLanguageComplexity,
  sentenceLength,
  setSentenceLength,
  interfaceStyle,
  updateInterfaceStyle,
  sizeText,
  setSizeText,
  lineSpacingText,
  setLineSpacingText,
  voiceStyle,
  setVoiceStyle,
  showVoiceControls,
  avatarData,
  handleAvatarUpload,
  handleAvatarRemove,
  useAbbreviations,
  setUseAbbreviations,
}) => {
  const { t } = useTranslation();
  return (
    <div
      ref={(el) => {
        customizationSectionRefs.current.presentation = el;
      }}
      className="overflow-hidden rounded-lg border border-border"
    >
      <button
        type="button"
        className="flex w-full items-start justify-between gap-4 px-4 py-3 text-left transition-colors hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70"
        onClick={() => toggleCustomizationSection('presentation')}
        aria-expanded={activeCustomizationSection === 'presentation'}
      >
        <div>
          <p className="font-medium">{t('agentConfig.presentation.title')}</p>
          <p className="text-xs text-muted-foreground">{t('agentConfig.presentation.subtitle')}</p>
        </div>
        <span className="text-xs text-muted-foreground">
          {activeCustomizationSection === 'presentation'
            ? t('agentConfig.section.hide')
            : t('agentConfig.section.show')}
        </span>
      </button>
      {activeCustomizationSection === 'presentation' && (
        <div className="space-y-4 border-t border-border px-4 py-4">
          <div className="grid gap-4 md:grid-cols-4">
            <div className="space-y-1.5">
              <Label htmlFor="agent-language">{t('agentConfig.field.language')}</Label>
              <OptionSelect
                id="agent-language"
                value={agentLanguage}
                onValueChange={(value) => setAgentLanguage(value)}
                options={[
                  { value: 'original', label: t('agentConfig.language.original') },
                  { value: 'english', label: t('agentConfig.language.english') },
                  { value: 'spanish', label: t('agentConfig.language.spanish') },
                  { value: 'french', label: t('agentConfig.language.french') },
                  { value: 'german', label: t('agentConfig.language.german') },
                  { value: 'portuguese', label: t('agentConfig.language.portuguese') },
                  { value: 'luxembourgish', label: t('agentConfig.language.luxembourgish') },
                  { value: 'italian', label: t('agentConfig.language.italian') },
                ]}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="agent-style">{t('agentConfig.field.style')}</Label>
              <OptionSelect
                id="agent-style"
                value={agentStyle}
                onValueChange={(value) => setAgentStyle(value)}
                options={[
                  { value: 'original', label: t('agentConfig.style.original') },
                  { value: 'formal', label: t('agentConfig.style.formal') },
                  { value: 'informal', label: t('agentConfig.style.informal') },
                ]}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="language-complexity">{t('agentConfig.field.languageComplexity')}</Label>
              <OptionSelect
                id="language-complexity"
                value={languageComplexity}
                onValueChange={(value) => setLanguageComplexity(value as AgentLanguageComplexity)}
                options={[
                  { value: 'original', label: t('agentConfig.complexity.original') },
                  { value: 'simple', label: t('agentConfig.complexity.simple') },
                  { value: 'medium', label: t('agentConfig.complexity.medium') },
                  { value: 'complex', label: t('agentConfig.complexity.complex') },
                ]}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="sentence-length">{t('agentConfig.field.sentenceLength')}</Label>
              <OptionSelect
                id="sentence-length"
                value={sentenceLength}
                onValueChange={(value) => setSentenceLength(value as AgentSentenceLength)}
                options={[
                  { value: 'original', label: t('agentConfig.sentence.original') },
                  { value: 'concise', label: t('agentConfig.sentence.concise') },
                  { value: 'verbose', label: t('agentConfig.sentence.verbose') },
                ]}
              />
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-sm">
            <Checkbox checked={useAbbreviations} onCheckedChange={setUseAbbreviations} />
            {t('agentConfig.useAbbreviations')}
          </label>

          <Separator />

          <p className="text-sm font-medium">{t('agentConfig.interface.heading')}</p>
          <div className="grid gap-4 md:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="interface-size">{t('agentConfig.interface.size')}</Label>
              <Input
                id="interface-size"
                type="number"
                min={INTERFACE_SIZE_MIN}
                max={INTERFACE_SIZE_MAX}
                value={sizeText}
                onChange={(event) => {
                  const next = event.target.value;
                  setSizeText(next);
                  if (next === '') return;
                  const parsed = Number(next);
                  if (!Number.isNaN(parsed)) {
                    updateInterfaceStyle('size', parsed);
                  }
                }}
                onBlur={() => {
                  const parsed = Number(sizeText);
                  const fallback = Number.isFinite(interfaceStyle.size)
                    ? interfaceStyle.size
                    : defaultInterfaceStyle.size;
                  const base = sizeText === '' || Number.isNaN(parsed) ? fallback : parsed;
                  const clamped = Math.max(INTERFACE_SIZE_MIN, Math.min(INTERFACE_SIZE_MAX, Math.round(base)));
                  setSizeText(String(clamped));
                  if (clamped !== interfaceStyle.size) {
                    updateInterfaceStyle('size', clamped);
                  }
                }}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="interface-font">{t('agentConfig.interface.font')}</Label>
              <OptionSelect
                id="interface-font"
                value={interfaceStyle.font}
                onValueChange={(value) => updateInterfaceStyle('font', value as InterfaceStyleSetting['font'])}
                options={[
                  { value: 'sans', label: t('agentConfig.font.sans') },
                  { value: 'serif', label: t('agentConfig.font.serif') },
                  { value: 'monospace', label: t('agentConfig.font.monospace') },
                  { value: 'neutral', label: t('agentConfig.font.neutral') },
                  { value: 'grotesque', label: t('agentConfig.font.grotesque') },
                  { value: 'condensed', label: t('agentConfig.font.condensed') },
                ]}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="interface-line-spacing">{t('agentConfig.interface.lineSpacing')}</Label>
              <Input
                id="interface-line-spacing"
                type="number"
                min={INTERFACE_LINE_SPACING_MIN}
                max={INTERFACE_LINE_SPACING_MAX}
                step={0.1}
                value={lineSpacingText}
                onChange={(event) => {
                  const next = event.target.value;
                  setLineSpacingText(next);
                  if (next === '') return;
                  const parsed = Number(next);
                  if (!Number.isNaN(parsed)) {
                    updateInterfaceStyle('lineSpacing', parsed);
                  }
                }}
                onBlur={() => {
                  const parsed = Number(lineSpacingText);
                  const fallback = Number.isFinite(interfaceStyle.lineSpacing)
                    ? interfaceStyle.lineSpacing
                    : defaultInterfaceStyle.lineSpacing;
                  const base = lineSpacingText === '' || Number.isNaN(parsed) ? fallback : parsed;
                  const clamped = Math.max(
                    INTERFACE_LINE_SPACING_MIN,
                    Math.min(INTERFACE_LINE_SPACING_MAX, Math.round(base * 10) / 10),
                  );
                  setLineSpacingText(String(clamped));
                  if (clamped !== interfaceStyle.lineSpacing) {
                    updateInterfaceStyle('lineSpacing', clamped);
                  }
                }}
              />
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="interface-alignment">{t('agentConfig.interface.alignment')}</Label>
              <OptionSelect
                id="interface-alignment"
                value={interfaceStyle.alignment}
                onValueChange={(value) =>
                  updateInterfaceStyle('alignment', value as InterfaceStyleSetting['alignment'])
                }
                options={[
                  { value: 'left', label: t('agentConfig.alignment.left') },
                  { value: 'center', label: t('agentConfig.alignment.center') },
                  { value: 'justify', label: t('agentConfig.alignment.justify') },
                ]}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="interface-contrast">{t('agentConfig.interface.contrast')}</Label>
              <OptionSelect
                id="interface-contrast"
                value={interfaceStyle.contrast}
                onValueChange={(value) => updateInterfaceStyle('contrast', value as InterfaceStyleSetting['contrast'])}
                options={[
                  { value: 'low', label: t('agentConfig.contrast.low') },
                  { value: 'medium', label: t('agentConfig.contrast.medium') },
                  { value: 'high', label: t('agentConfig.contrast.high') },
                ]}
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label>{t('agentConfig.color.label')}</Label>
            <p className="text-xs text-muted-foreground">{t('agentConfig.color.help')}</p>
            <div
              role="radiogroup"
              aria-label={t('agentConfig.color.radiogroupAria')}
              className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3"
            >
              {interfaceColorOptions.map((option) => {
                const isSelected = interfaceStyle.color === option.value;
                const optionLabel = t(`agentConfig.color.options.${option.key}.label`);
                const optionDescription = t(`agentConfig.color.options.${option.key}.description`);
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    onClick={() => updateInterfaceStyle('color', option.value)}
                    title={optionDescription}
                    className={`flex items-start gap-3 rounded-md border p-2.5 text-left transition-colors ${
                      isSelected ? 'border-brand bg-brand/5 ring-2 ring-brand/30' : 'border-input hover:border-brand/30'
                    }`}
                  >
                    <span
                      aria-hidden
                      className="mt-0.5 size-6 shrink-0 rounded-full border border-border shadow-inner"
                      style={{ background: option.swatch }}
                    />
                    <span className="flex-1 leading-tight">
                      <span className="block text-sm font-medium text-foreground">{optionLabel}</span>
                      <span className="block text-xs text-muted-foreground">{optionDescription}</span>
                    </span>
                  </button>
                );
              })}
            </div>
            {interfaceStyle.color && !interfaceColorOptions.some((option) => option.value === interfaceStyle.color) && (
              <p className="text-xs text-muted-foreground">
                {t('agentConfig.color.customPrefix')}{' '}
                <code className="rounded bg-muted px-1 py-0.5 font-mono">{interfaceStyle.color}</code>{' '}
                {t('agentConfig.color.customSuffix')}
              </p>
            )}
          </div>

          {SHOW_WIP_AGENT_CONFIG_FIELDS && showVoiceControls && (
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="voice-gender">{t('agentConfig.voice.gender')}</Label>
                <OptionSelect
                  id="voice-gender"
                  value={voiceStyle.gender}
                  onValueChange={(value) =>
                    setVoiceStyle((previous) => ({
                      ...previous,
                      gender: value as VoiceStyleSetting['gender'],
                    }))
                  }
                  options={[
                    { value: 'male', label: t('agentConfig.voice.male') },
                    { value: 'female', label: t('agentConfig.voice.female') },
                    { value: 'ambiguous', label: t('agentConfig.voice.ambiguous') },
                  ]}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="voice-speed">{t('agentConfig.voice.speed')}</Label>
                <Input
                  id="voice-speed"
                  type="number"
                  min={0.5}
                  max={2}
                  step={0.1}
                  value={voiceStyle.speed}
                  onChange={(event) =>
                    setVoiceStyle((previous) => ({ ...previous, speed: Number(event.target.value) }))
                  }
                />
              </div>
            </div>
          )}

          {SHOW_WIP_AGENT_CONFIG_FIELDS && (
            <div className="space-y-1.5">
              <Label htmlFor="avatar-upload">{t('agentConfig.avatar.label')}</Label>
              <div className="flex flex-wrap items-center gap-2">
                <Input id="avatar-upload" type="file" accept="image/*" onChange={handleAvatarUpload} />
                {avatarData && (
                  <Button type="button" variant="outline" onClick={handleAvatarRemove}>
                    {t('agentConfig.avatar.remove')}
                  </Button>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
