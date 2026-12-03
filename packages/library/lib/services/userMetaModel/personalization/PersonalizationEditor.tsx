import { createContext, useCallback, useContext, useState } from 'react';
import { createPortal } from 'react-dom';
import styled from '@emotion/styled';
import { DividerLine } from '@/components/ui/DividerLine';
import { translate as translateIn, useTranslation } from '@/i18n';
import { Locale } from '@/typings';
import {
  UserContentSpec,
  UserGuiPresentationSpec,
  UserModalitySpec,
  UserPersonalizationSpec,
  UserPresentationSpec,
  isPersonalizationSpecEmpty,
  cleanPersonalizationSpec as clean,
  PERSONALIZATION_OPTIONS,
} from '../personalization-spec';
import { ALL_PERSONALIZATION_FIELDS, PersonalizationFieldKey } from './personalization-field-config';

/**
 * Compact editor for independent agent and GUI personalization specs,
 * shared by the profile-level box popup and the
 * attribute-level row popup. Self-contained native controls (the popup lives in
 * the editor's own DOM, not the webapp's Tailwind surface). Writes a sparse
 * spec: cleared fields are removed so serialization stays minimal and
 * `isPersonalizationSpecEmpty` stays accurate.
 *
 * When `suggestedFields` is provided only the listed fields are shown by
 * default; the user can reveal all options via the "Show all options" toggle.
 * Fields that already carry a value are always visible regardless of the list.
 */

const Wrapper = styled.div`
  font-size: 13px;
`;

const TargetSection = styled.section`
  margin: 12px 0;
  padding: 10px;
  border: 1px solid rgba(127, 127, 127, 0.3);
  border-radius: 6px;
`;

const TargetTitle = styled.h3`
  margin: 0 0 10px;
  font-size: 14px;
  font-weight: 700;
  letter-spacing: 0.06em;
`;

const Section = styled.div`
  margin: 6px 0;
`;

const SectionTitle = styled.div`
  font-weight: 600;
  margin-bottom: 4px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  opacity: 0.7;
`;

const Row = styled.label`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin: 3px 0;
`;

const RowLabel = styled.span`
  white-space: nowrap;
`;

const controlStyle = `
  flex: 1;
  min-width: 0;
  max-width: 150px;
  box-sizing: border-box;
  border: 1px solid rgba(127, 127, 127, 0.4);
  border-radius: 4px;
  padding: 3px 6px;
  background: transparent;
  color: inherit;
  font-size: 13px;
`;
const Select = styled.select`
  ${controlStyle}
`;
const Input = styled.input`
  ${controlStyle}
`;

const ToggleButton = styled.button<{ active?: boolean }>`
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  gap: 8px;
  border: 2px solid ${({ active }) => (active ? 'rgba(120, 100, 255, 0.8)' : 'rgba(120, 100, 255, 0.45)')};
  border-radius: 8px;
  padding: 11px 14px;
  background: ${({ active }) =>
    active
      ? 'linear-gradient(135deg, rgba(120, 100, 255, 0.24) 0%, rgba(80, 150, 255, 0.14) 100%)'
      : 'linear-gradient(135deg, rgba(120, 100, 255, 0.12) 0%, rgba(80, 150, 255, 0.06) 100%)'};
  color: inherit;
  cursor: pointer;
  font-size: 17px;
  font-weight: 700;
  box-sizing: border-box;
  transition: background 0.15s, border-color 0.15s, box-shadow 0.15s;
  &:hover {
    background: linear-gradient(135deg, rgba(120, 100, 255, 0.28) 0%, rgba(80, 150, 255, 0.18) 100%);
    border-color: rgba(120, 100, 255, 0.9);
    box-shadow: 0 0 0 3px rgba(120, 100, 255, 0.12);
  }
`;

const ShowAllToggle = styled.button`
  display: block;
  margin-top: 8px;
  background: none;
  border: none;
  color: inherit;
  cursor: pointer;
  font-size: 12px;
  opacity: 0.55;
  padding: 0;
  text-align: left;
  &:hover {
    opacity: 0.9;
    text-decoration: underline;
  }
`;

const InfoButton = styled.button`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin: 0 0 4px auto;
  border: 1px solid rgba(120, 100, 255, 0.5);
  border-radius: 999px;
  padding: 3px 10px;
  background: rgba(120, 100, 255, 0.1);
  color: inherit;
  cursor: pointer;
  font-size: 13px;
  font-weight: 600;
  &:hover {
    background: rgba(120, 100, 255, 0.2);
  }
`;

const HelpOverlay = styled.div`
  position: fixed;
  inset: 0;
  z-index: 100000;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.45);
`;

const HelpDialog = styled.div`
  width: min(560px, calc(100vw - 32px));
  max-height: calc(100vh - 64px);
  overflow-y: auto;
  box-sizing: border-box;
  padding: 18px 22px;
  border-radius: 10px;
  background: var(--besser-background, #ffffff);
  color: var(--besser-primary-contrast, #000000);
  box-shadow: 0 10px 40px rgba(0, 0, 0, 0.35);
  font-size: 14px;
  line-height: 1.5;
  h3 {
    margin: 0 0 4px;
    font-size: 17px;
  }
  h4 {
    margin: 16px 0 6px;
    font-size: 13px;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    opacity: 0.75;
  }
  p {
    margin: 0 0 6px;
  }
  ul {
    margin: 0;
    padding-left: 18px;
  }
  li {
    margin: 3px 0;
  }
`;

const HelpClose = styled.button`
  float: right;
  border: none;
  background: none;
  color: inherit;
  font-size: 22px;
  line-height: 1;
  cursor: pointer;
  opacity: 0.7;
  &:hover {
    opacity: 1;
  }
`;

const Dot = styled.span`
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: hsl(250, 80%, 65%);
  box-shadow: 0 0 4px rgba(120, 100, 255, 0.5);
  flex-shrink: 0;
`;

/* A row whose control area holds inline checkboxes (not a single <label>, so it
   can nest its own per-option <label>s without invalid label-in-label markup). */
const CheckRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin: 3px 0;
`;
const CheckGroup = styled.div`
  display: flex;
  gap: 12px;
  flex: 1;
  justify-content: flex-end;
`;
const CheckLabel = styled.label<{ disabled?: boolean }>`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: ${({ disabled }) => (disabled ? 'default' : 'pointer')};
  white-space: nowrap;
`;
const InfoMark = styled.span`
  cursor: help;
  opacity: 0.55;
  font-size: 12px;
`;

/**
 * `text` is always enabled by the agent runtime, so it's shown fixed/checked and
 * only `speech` is toggleable. A list containing `speech` implies text too; an
 * empty list is stored as undefined (text-only is the implicit default).
 */
const speechModalities = (on: boolean): string[] | undefined => (on ? ['text', 'speech'] : undefined);

type Props = {
  value?: UserPersonalizationSpec;
  onChange: (next: UserPersonalizationSpec | undefined) => void;
  /** Optional label for the toggle button (default: the translated "Personalization"). */
  label?: string;
  /** Start expanded (default: expanded when a spec already exists). */
  defaultOpen?: boolean;
  /**
   * Restrict the editor to a recommended subset of fields.  Fields not in this
   * list are hidden by default; the user can reveal them via "Show all options".
   * Fields that already have an active value are always shown regardless.
   * When omitted, all fields are always visible.
   */
  suggestedFields?: PersonalizationFieldKey[];
  /** UI language outside a diagram editor (the webapp's profile form); inside one the editor's locale is used. */
  locale?: Locale;
};

/** Content enums default to `original` (no change); everything else to unset. */
const CONTENT_DEFAULT = 'original';
const SENTENCE_LENGTH_OPTIONS = PERSONALIZATION_OPTIONS.sentenceLength;
const LANGUAGE_OPTIONS = PERSONALIZATION_OPTIONS.language;

/**
 * Preset text colors shown inline for quick one-click picking — the classic
 * black / red / green / blue set. Anything else goes through the "custom" chip,
 * which opens a modern color picker (saturation/hue/hex).
 */
const COLOR_PRESETS: { key: string; value: string }[] = [
  { key: 'black', value: '#000000' },
  { key: 'red', value: '#ff0000' },
  { key: 'green', value: '#008000' },
  { key: 'blue', value: '#0000ff' },
];
const PRESET_VALUES = COLOR_PRESETS.map((c) => c.value);

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

/** Rainbow gradient used as the "custom color" chip fill. */
const RAINBOW =
  'conic-gradient(from 90deg, #ef4444, #f97316, #eab308, #22c55e, #14b8a6, #3b82f6, #6366f1, #a855f7, #ec4899, #ef4444)';

const eqColor = (a?: string, b?: string) => (a ?? '').toLowerCase() === (b ?? '').toLowerCase();

type Translate = (key: string, fallback?: string) => string;

/** Locale passed in by a host outside the diagram editor; unset inside it. */
const HostLocaleContext = createContext<Locale | undefined>(undefined);

const useTranslate = (): Translate => {
  const hostLocale = useContext(HostLocaleContext);
  const { t } = useTranslation();
  const hostT = useCallback<Translate>(
    (key, fallback) => translateIn(key, fallback, hostLocale ?? Locale.en),
    [hostLocale],
  );
  return hostLocale ? hostT : t;
};

/** Translated label for an option value; falls back to the raw value for unknown ones. */
const optionLabel = (translate: Translate, value: string): string =>
  translate(`personalizationEditor.options.${value}`, value);

/**
 * Text-color picker for the canvas popup: preset swatches inline plus a "custom"
 * chip that toggles the browser's color input (rendered inline, so the
 * editor's own popup can't clip it).
 */
const ColorField = ({ value, onChange }: { value?: string; onChange: (v: string | undefined) => void }) => {
  const translate = useTranslate();
  const [open, setOpen] = useState(false);
  const isCustom = !!value && !PRESET_VALUES.some((p) => eqColor(value, p));
  const custom = value && HEX_RE.test(value) ? value : '#000000';

  return (
    <div style={{ margin: '6px 0' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
        <RowLabel>{translate('personalizationEditor.fields.color')}</RowLabel>
        <button
          type="button"
          title={translate('personalizationEditor.color.keepOriginal')}
          aria-pressed={!value}
          onClick={() => {
            onChange(undefined);
            setOpen(false);
          }}
          style={{ background: 'transparent', border: 'none', color: 'inherit', opacity: value ? 0.6 : 1, cursor: 'pointer', fontSize: 12 }}
        >
          {translate('personalizationEditor.original')}
        </button>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        {COLOR_PRESETS.map((c) => (
          <button
            key={c.value}
            type="button"
            title={translate(`personalizationEditor.color.${c.key}`)}
            aria-label={translate(`personalizationEditor.color.${c.key}`)}
            onClick={() => {
              onChange(c.value);
              setOpen(false);
            }}
            style={{
              width: 20,
              height: 20,
              borderRadius: '50%',
              padding: 0,
              cursor: 'pointer',
              background: c.value,
              boxShadow: eqColor(value, c.value) ? '0 0 0 2px hsl(250, 70%, 60%)' : 'none',
              border: eqColor(value, c.value) ? '1px solid transparent' : '1px solid rgba(127, 127, 127, 0.45)',
            }}
          />
        ))}
        <button
          type="button"
          title={translate('personalizationEditor.color.custom')}
          aria-label={translate('personalizationEditor.color.custom')}
          onClick={() => setOpen((o) => !o)}
          style={{
            width: 20,
            height: 20,
            borderRadius: '50%',
            padding: 0,
            cursor: 'pointer',
            backgroundImage: isCustom ? undefined : RAINBOW,
            background: isCustom ? value : undefined,
            boxShadow: isCustom ? '0 0 0 2px hsl(250, 70%, 60%)' : 'none',
            border: isCustom ? '1px solid transparent' : '1px solid rgba(127, 127, 127, 0.45)',
          }}
        />
      </div>
      {open && (
        <div style={{ marginTop: 8 }}>
          <input
            type="color"
            aria-label={translate('personalizationEditor.color.custom')}
            value={custom}
            onChange={(e) => onChange(e.target.value)}
            style={{ width: 48, height: 28, padding: 0, border: 'none', background: 'none', cursor: 'pointer' }}
          />
        </div>
      )}
    </div>
  );
};

const parseNumber = (raw: string): number | undefined => {
  if (raw.trim() === '') return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
};

const FONT_SIZE_PRESETS = [
  { labelKey: 'presets.fontSize.medium', value: 18 },
  { labelKey: 'presets.fontSize.large', value: 24 },
  { labelKey: 'presets.fontSize.extraLarge', value: 32 },
];

const LINE_SPACING_PRESETS = [
  { labelKey: 'presets.lineSpacing.normal', value: 1.2 },
  { labelKey: 'presets.lineSpacing.comfortable', value: 1.5 },
  { labelKey: 'presets.lineSpacing.spacious', value: 1.8 },
];

const NumberPresetField = ({
  label,
  customLabel,
  value,
  presets,
  step = 1,
  onChange,
}: {
  label: string;
  customLabel: string;
  value?: number;
  presets: { labelKey: string; value: number }[];
  step?: number;
  onChange: (value: number | undefined) => void;
}) => {
  const translate = useTranslate();
  const [customSelected, setCustomSelected] = useState(false);
  const custom = customSelected || (value !== undefined && !presets.some((preset) => preset.value === value));
  return (
    <div>
      <Row>
        <RowLabel>{label}</RowLabel>
        <Select
          value={custom ? 'custom' : value === undefined ? '' : String(value)}
          onChange={(event) => {
            const selected = event.target.value;
            setCustomSelected(selected === 'custom');
            if (selected !== 'custom') onChange(parseNumber(selected));
          }}
        >
          <option value="">{translate('personalizationEditor.original')}</option>
          {presets.map((preset) => (
            <option key={preset.value} value={preset.value}>{translate(`personalizationEditor.${preset.labelKey}`)}</option>
          ))}
          <option value="custom">{translate('personalizationEditor.custom')}</option>
        </Select>
      </Row>
      {custom && (
        <Row>
          <RowLabel>{customLabel}</RowLabel>
          <Input
            type="number"
            placeholder={translate('personalizationEditor.original')}
            min={step}
            step={step}
            value={value ?? ''}
            onChange={(event) => {
              const next = parseNumber(event.target.value);
              if (next === undefined) setCustomSelected(false);
              onChange(next);
            }}
          />
        </Row>
      )}
    </div>
  );
};

type TextStylingSpec = Pick<UserPresentationSpec, 'size' | 'font' | 'lineSpacing' | 'alignment' | 'color' | 'contrast'>;

const TextStyleFields = ({
  presentation,
  onChange: patchPresentation,
  isVisible = () => true,
}: {
  presentation: TextStylingSpec;
  onChange: (patch: Partial<TextStylingSpec>) => void;
  isVisible?: (key: PersonalizationFieldKey) => boolean;
}) => {
  const translate = useTranslate();
  return (
  <>
    {isVisible('presentation.size') && (
      <NumberPresetField
        label={translate('personalizationEditor.fields.fontSize')}
        customLabel={translate('personalizationEditor.fields.customFontSize')}
        value={presentation.size}
        presets={FONT_SIZE_PRESETS}
        onChange={(size) => patchPresentation({ size })}
      />
    )}
    {isVisible('presentation.font') && (
      <Row>
        <RowLabel>{translate('personalizationEditor.fields.font')}</RowLabel>
        <Select
          value={presentation.font ?? ''}
          onChange={(e) => patchPresentation({ font: (e.target.value || undefined) as UserPresentationSpec['font'] })}
        >
          <option value="">{translate('personalizationEditor.original')}</option>
          {PERSONALIZATION_OPTIONS.font.map((f) => (
            <option key={f} value={f}>{optionLabel(translate, f)}</option>
          ))}
        </Select>
      </Row>
    )}
    {isVisible('presentation.lineSpacing') && (
      <NumberPresetField
        label={translate('personalizationEditor.fields.lineSpacing')}
        customLabel={translate('personalizationEditor.fields.customLineSpacing')}
        value={presentation.lineSpacing}
        presets={LINE_SPACING_PRESETS}
        step={0.1}
        onChange={(lineSpacing) => patchPresentation({ lineSpacing })}
      />
    )}
    {isVisible('presentation.alignment') && (
      <Row>
        <RowLabel>{translate('personalizationEditor.fields.alignment')}</RowLabel>
        <Select
          value={presentation.alignment ?? ''}
          onChange={(e) => patchPresentation({ alignment: (e.target.value || undefined) as UserPresentationSpec['alignment'] })}
        >
          <option value="">{translate('personalizationEditor.original')}</option>
          {PERSONALIZATION_OPTIONS.alignment.map((a) => (
            <option key={a} value={a}>{optionLabel(translate, a)}</option>
          ))}
        </Select>
      </Row>
    )}
    {isVisible('presentation.contrast') && (
      <Row>
        <RowLabel>{translate('personalizationEditor.fields.contrast')}</RowLabel>
        <Select
          value={presentation.contrast ?? ''}
          onChange={(e) => patchPresentation({ contrast: (e.target.value || undefined) as UserPresentationSpec['contrast'] })}
        >
          <option value="">{translate('personalizationEditor.original')}</option>
          {PERSONALIZATION_OPTIONS.contrast.map((c) => (
            <option key={c} value={c}>{optionLabel(translate, c)}</option>
          ))}
        </Select>
      </Row>
    )}
    {isVisible('presentation.color') && (
      <ColorField value={presentation.color} onChange={(color) => patchPresentation({ color })} />
    )}
  </>
  );
};

const HELP_AGENT_ITEMS = [
  'language', 'conversationalTone', 'explanationStyle', 'languageComplexity', 'sentenceLength',
  'useAbbreviations', 'interface', 'adaptContent', 'modality', 'voice',
] as const;
const HELP_GUI_ITEMS = ['language', 'complexity', 'styling', 'adaptContent', 'summarize', 'readAloud'] as const;

const PersonalizationHelp = ({ onClose }: { onClose: () => void }) => {
  const translate = useTranslate();
  const t = (key: string) => translate(`personalizationEditor.help.${key}`);
  return createPortal(
    <HelpOverlay onClick={onClose}>
      <HelpDialog role="dialog" aria-label={t('title')} onClick={(e) => e.stopPropagation()}>
        <HelpClose type="button" aria-label={translate('personalizationEditor.close')} onClick={onClose}>×</HelpClose>
        <h3>{t('title')}</h3>
        <p>{t('intro')}</p>

        <h4>{t('agentHeading')}</h4>
        <ul>
          {HELP_AGENT_ITEMS.map((item) => (
            <li key={item}><strong>{t(`agent.${item}.name`)}</strong>: {t(`agent.${item}.desc`)}</li>
          ))}
        </ul>

        <h4>{t('guiHeading')}</h4>
        <ul>
          {HELP_GUI_ITEMS.map((item) => (
            <li key={item}><strong>{t(`gui.${item}.name`)}</strong>: {t(`gui.${item}.desc`)}</li>
          ))}
        </ul>

        <p style={{ marginTop: 14, opacity: 0.75 }}>{t('disclaimer')}</p>
      </HelpDialog>
    </HelpOverlay>,
    document.body,
  );
};

const PersonalizationEditorBase = ({ value, onChange, label, defaultOpen, suggestedFields }: Omit<Props, 'locale'>) => {
  const translate = useTranslate();
  const t = (key: string) => translate(`personalizationEditor.${key}`);
  const opt = (v: string) => optionLabel(translate, v);
  const [helpOpen, setHelpOpen] = useState(false);
  const [open, setOpen] = useState<boolean>(defaultOpen ?? !isPersonalizationSpecEmpty(value));
  const [showAll, setShowAll] = useState(false);
  const spec = value ?? {};
  const presentation = spec.presentation ?? {};
  const modality = spec.modality ?? {};
  const speechOutputEnabled = (modality.outputModalities ?? []).includes('speech');
  const content = spec.content ?? {};
  const guiPresentation = spec.gui?.presentation ?? {};
  const guiContent = spec.gui?.content ?? {};
  const active = !isPersonalizationSpecEmpty(value);

  // Whether a "show all / recommended" toggle should appear.
  // Only when a non-trivial suggested subset is defined (not when all fields are recommended).
  const hasSuggestions =
    suggestedFields !== undefined && suggestedFields.length < ALL_PERSONALIZATION_FIELDS.length;

  /** True when the field already carries a user-set value (always show regardless of filtering). */
  const hasActiveValue = (key: PersonalizationFieldKey): boolean => {
    switch (key) {
      case 'presentation.language': return !!presentation.language && presentation.language !== 'original';
      case 'presentation.conversationalTone': return !!(presentation.conversationalTone ?? presentation.style) && (presentation.conversationalTone ?? presentation.style) !== 'original';
      case 'presentation.explanationStyle': return !!presentation.explanationStyle && presentation.explanationStyle !== 'original';
      case 'presentation.languageComplexity': return !!presentation.languageComplexity && presentation.languageComplexity !== 'original';
      case 'presentation.sentenceLength': return !!presentation.sentenceLength && presentation.sentenceLength !== 'original';
      case 'presentation.useAbbreviations': return !!presentation.useAbbreviations;
      case 'content.adaptContentToUserProfile': return !!content.adaptContentToUserProfile;
      case 'presentation.size': return presentation.size !== undefined;
      case 'presentation.font': return !!presentation.font;
      case 'presentation.lineSpacing': return presentation.lineSpacing !== undefined;
      case 'presentation.alignment': return !!presentation.alignment;
      case 'presentation.color': return !!presentation.color;
      case 'presentation.contrast': return !!presentation.contrast;
      case 'modality.inputModalities': return (modality.inputModalities ?? []).length > 0;
      case 'modality.outputModalities': return (modality.outputModalities ?? []).length > 0;
      case 'modality.voiceGender': return !!modality.voiceGender;
      case 'modality.voiceSpeed': return modality.voiceSpeed !== undefined;
      default: return false;
    }
  };

  /**
   * Whether to render a given field control.
   * - No `suggestedFields` → always show.
   * - `showAll` mode → always show.
   * - Otherwise: show only if the field is in the suggested list, or it already has a value.
   */
  const isVisible = (key: PersonalizationFieldKey): boolean => {
    if (showAll || !suggestedFields) return true;
    return suggestedFields.includes(key) || hasActiveValue(key);
  };

  // Section-level visibility: hide a section entirely when none of its fields would render.
  const section1Visible = (
    ['presentation.language', 'presentation.conversationalTone', 'presentation.explanationStyle', 'presentation.languageComplexity',
     'presentation.sentenceLength', 'presentation.useAbbreviations',
     'presentation.size', 'presentation.font', 'presentation.lineSpacing',
     'presentation.alignment', 'presentation.contrast', 'presentation.color'] as PersonalizationFieldKey[]
  ).some(isVisible);

  const interfaceVisible = (
    ['presentation.size', 'presentation.font', 'presentation.lineSpacing',
     'presentation.alignment', 'presentation.contrast', 'presentation.color'] as PersonalizationFieldKey[]
  ).some(isVisible);

  const section2Visible = isVisible('content.adaptContentToUserProfile');
  const section3Visible = (
    ['modality.inputModalities', 'modality.outputModalities',
     'modality.voiceGender', 'modality.voiceSpeed'] as PersonalizationFieldKey[]
  ).some(isVisible);

  const patchPresentation = (patch: Partial<UserPresentationSpec>) =>
    onChange(clean({ ...spec, presentation: { ...presentation, ...patch } }));
  const patchModality = (patch: Partial<UserModalitySpec>) =>
    onChange(clean({ ...spec, modality: { ...modality, ...patch } }));
  const patchContent = (patch: Partial<UserContentSpec>) =>
    onChange(clean({ ...spec, content: { ...content, ...patch } }));

  const recordGuiRuleChange = (field: string, enabled: boolean) =>
    window.dispatchEvent(new CustomEvent('besser:gui-personalization-rule-changed', { detail: { field, enabled } }));
  const patchGuiPresentation = (patch: Partial<UserGuiPresentationSpec>) => {
    onChange(clean({ ...spec, gui: { ...spec.gui, presentation: { ...guiPresentation, ...patch } } }));
    for (const [field, value] of Object.entries(patch)) recordGuiRuleChange(field, value !== undefined && value !== 'original');
  };
  const patchGuiContent = (patch: Partial<NonNullable<NonNullable<UserPersonalizationSpec['gui']>['content']>>) => {
    onChange(clean({ ...spec, gui: { ...spec.gui, content: { ...guiContent, ...patch } } }));
    for (const [field, value] of Object.entries(patch)) recordGuiRuleChange(field, value === true);
  };

  return (
    <Wrapper>
      <ToggleButton
        type="button"
        active={active}
        onClick={() => setOpen((o) => !o)}
        title={t('toggleTitle')}
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ opacity: 0.9, fontSize: 18, lineHeight: 1 }}>✦</span>
          {label ?? t('defaultLabel')}
          {active && <Dot />}
        </span>
        <span style={{ opacity: 0.75, fontSize: 14 }}>{open ? '▾' : '▸'}</span>
      </ToggleButton>

      {open && (
        <div style={{ marginTop: 6 }}>
          <div style={{ display: 'flex' }}>
            <InfoButton type="button" onClick={() => setHelpOpen(true)} title={t('helpButtonTitle')}>
              <span aria-hidden>ⓘ</span> {t('helpButton')}
            </InfoButton>
          </div>
          {helpOpen && <PersonalizationHelp onClose={() => setHelpOpen(false)} />}
          <TargetSection aria-label={t('agentAria')}>
            <TargetTitle>{t('agent')}</TargetTitle>
            {/* Section 1: language/style/complexity + interface styling */}
            {section1Visible && (
              <Section>
                <SectionTitle>{t('sections.presentation')}</SectionTitle>
                {isVisible('presentation.language') && (
                  <Row>
                    <RowLabel>{t('fields.language')}</RowLabel>
                    <Select
                      value={presentation.language ?? CONTENT_DEFAULT}
                      onChange={(e) => patchPresentation({ language: (e.target.value || undefined) as UserPresentationSpec['language'] })}
                    >
                      {LANGUAGE_OPTIONS.map((v) => (
                        <option key={v} value={v}>{opt(v)}</option>
                      ))}
                    </Select>
                  </Row>
                )}
                {isVisible('presentation.conversationalTone') && (
                  <Row>
                    <RowLabel>{t('fields.conversationalTone')}</RowLabel>
                    <Select
                      aria-label={t('fields.conversationalTone')}
                      title={t('fields.conversationalToneHelp')}
                      value={presentation.conversationalTone ?? presentation.style ?? CONTENT_DEFAULT}
                      onChange={(e) => patchPresentation({ conversationalTone: (e.target.value || undefined) as UserPresentationSpec['conversationalTone'], style: undefined })}
                    >
                      {PERSONALIZATION_OPTIONS.conversationalTone.map((v) => (
                        <option key={v} value={v}>{opt(v)}</option>
                      ))}
                    </Select>
                  </Row>
                )}
                {isVisible('presentation.explanationStyle') && (
                  <>
                    <Row>
                      <RowLabel>{t('fields.explanationStyle')}</RowLabel>
                      <Select
                        aria-label={t('fields.explanationStyle')}
                        title={t('fields.explanationStyleHelp')}
                        value={presentation.explanationStyle ?? CONTENT_DEFAULT}
                        onChange={(e) => patchPresentation({ explanationStyle: e.target.value as UserPresentationSpec['explanationStyle'] })}
                      >
                        {PERSONALIZATION_OPTIONS.explanationStyle.map((v) => (
                          <option key={v} value={v}>{opt(v)}</option>
                        ))}
                      </Select>
                    </Row>
                  </>
                )}
                {isVisible('presentation.languageComplexity') && (
                  <Row>
                    <RowLabel>{t('fields.languageComplexity')}</RowLabel>
                    <Select
                      value={presentation.languageComplexity ?? CONTENT_DEFAULT}
                      onChange={(e) => patchPresentation({ languageComplexity: (e.target.value || undefined) as UserPresentationSpec['languageComplexity'] })}
                    >
                      {PERSONALIZATION_OPTIONS.languageComplexity.map((v) => (
                        <option key={v} value={v}>{opt(v)}</option>
                      ))}
                    </Select>
                  </Row>
                )}
                {isVisible('presentation.sentenceLength') && (
                  <Row>
                    <RowLabel>{t('fields.sentenceLength')}</RowLabel>
                    <Select
                      value={presentation.sentenceLength ?? CONTENT_DEFAULT}
                      onChange={(e) => patchPresentation({ sentenceLength: (e.target.value || undefined) as UserPresentationSpec['sentenceLength'] })}
                    >
                      {SENTENCE_LENGTH_OPTIONS.map((v) => (
                        <option key={v} value={v}>{opt(v)}</option>
                      ))}
                    </Select>
                  </Row>
                )}
                {isVisible('presentation.useAbbreviations') && (
                  <Row>
                    <RowLabel>{t('fields.useAbbreviations')}</RowLabel>
                    <input
                      type="checkbox"
                      checked={presentation.useAbbreviations ?? false}
                      onChange={(e) => patchPresentation({ useAbbreviations: e.target.checked || undefined })}
                    />
                  </Row>
                )}

                {interfaceVisible && (
                  <>
                    <TextStyleFields
                      presentation={presentation}
                      onChange={patchPresentation}
                      isVisible={isVisible}
                    />
                  </>
                )}
              </Section>
            )}
            {section1Visible && (section2Visible || section3Visible) && <DividerLine backgroundColor="rgba(127, 127, 127, 0.3)" />}

            {/* Section 2: adapt content flag */}
            {section2Visible && (
              <Section>
                <SectionTitle>{t('sections.content')}</SectionTitle>
                <CheckRow style={{ alignItems: 'flex-start' }}>
                  <RowLabel style={{ whiteSpace: 'normal' }}>{t('fields.adaptContent')}</RowLabel>
                  <input
                    type="checkbox"
                    checked={content.adaptContentToUserProfile ?? false}
                    onChange={(e) => patchContent({ adaptContentToUserProfile: e.target.checked || undefined })}
                  />
                </CheckRow>
                <div style={{ opacity: 0.6, fontSize: 12, marginTop: 2 }}>
                  {t('fields.adaptContentHint')}
                </div>
              </Section>
            )}
            {section2Visible && section3Visible && <DividerLine backgroundColor="rgba(127, 127, 127, 0.3)" />}

            {/* Section 3: modality */}
            {section3Visible && (
              <Section>
                <SectionTitle>{t('sections.modality')}</SectionTitle>
                {isVisible('modality.inputModalities') && (
                  <CheckRow>
                    <RowLabel>{t('fields.input')}</RowLabel>
                    <CheckGroup>
                      <CheckLabel disabled title={t('modalities.textAlwaysEnabled')}>
                        <input type="checkbox" checked readOnly disabled />
                        {t('modalities.text')}
                        <InfoMark title={t('modalities.textAlwaysEnabled')}>ⓘ</InfoMark>
                      </CheckLabel>
                      <CheckLabel>
                        <input
                          type="checkbox"
                          checked={(modality.inputModalities ?? []).includes('speech')}
                          onChange={(e) => patchModality({ inputModalities: speechModalities(e.target.checked) })}
                        />
                        {t('modalities.speech')}
                      </CheckLabel>
                    </CheckGroup>
                  </CheckRow>
                )}
                {isVisible('modality.outputModalities') && (
                  <CheckRow>
                    <RowLabel>{t('fields.output')}</RowLabel>
                    <CheckGroup>
                      <CheckLabel disabled title={t('modalities.textAlwaysEnabled')}>
                        <input type="checkbox" checked readOnly disabled />
                        {t('modalities.text')}
                        <InfoMark title={t('modalities.textAlwaysEnabled')}>ⓘ</InfoMark>
                      </CheckLabel>
                      <CheckLabel>
                        <input
                          type="checkbox"
                          checked={(modality.outputModalities ?? []).includes('speech')}
                          onChange={(e) => patchModality({ outputModalities: speechModalities(e.target.checked) })}
                        />
                        {t('modalities.speech')}
                      </CheckLabel>
                    </CheckGroup>
                  </CheckRow>
                )}
                {isVisible('modality.voiceGender') && (
                  <Row style={{ opacity: speechOutputEnabled ? 1 : 0.45 }}>
                    <RowLabel>{t('fields.voiceGender')}</RowLabel>
                    <Select
                      disabled={!speechOutputEnabled}
                      title={speechOutputEnabled ? undefined : t('fields.voiceGenderDisabled')}
                      value={modality.voiceGender ?? ''}
                      onChange={(e) => patchModality({ voiceGender: (e.target.value || undefined) as UserModalitySpec['voiceGender'] })}
                    >
                      <option value="">{t('original')}</option>
                      {PERSONALIZATION_OPTIONS.voiceGender.map((g) => (
                        <option key={g} value={g}>{opt(g)}</option>
                      ))}
                    </Select>
                  </Row>
                )}
                {isVisible('modality.voiceSpeed') && (
                  <Row style={{ opacity: speechOutputEnabled ? 1 : 0.45 }}>
                    <RowLabel>{t('fields.voiceSpeed')}</RowLabel>
                    <Input
                      disabled={!speechOutputEnabled}
                      title={speechOutputEnabled ? undefined : t('fields.voiceSpeedDisabled')}
                      type="number"
                      placeholder={t('original')}
                      step="0.1"
                      value={modality.voiceSpeed ?? ''}
                      onChange={(e) => patchModality({ voiceSpeed: parseNumber(e.target.value) })}
                    />
                  </Row>
                )}
              </Section>
            )}

            {/* Show all / recommended toggle — only when a non-trivial filter is active */}
            {hasSuggestions && (
              <ShowAllToggle type="button" onClick={() => setShowAll((v) => !v)}>
                {showAll ? t('showRecommended') : t('showAll')}
              </ShowAllToggle>
            )}
          </TargetSection>
          <TargetSection aria-label={t('guiAria')}>
            <TargetTitle>{t('gui')}</TargetTitle>
            <Section>
              <SectionTitle>{t('sections.presentation')}</SectionTitle>
              <Row>
                <RowLabel>{t('fields.language')}</RowLabel>
                <Select
                  value={guiPresentation.language ?? 'original'}
                  onChange={(event) => patchGuiPresentation({ language: event.target.value === 'original' ? undefined : event.target.value as UserGuiPresentationSpec['language'] })}
                >
                  {LANGUAGE_OPTIONS.map((language) => (
                    <option key={language} value={language}>{opt(language)}</option>
                  ))}
                </Select>
              </Row>
              <Row>
                <RowLabel>{t('fields.textComplexity')}</RowLabel>
                <Select
                  value={guiPresentation.languageComplexity ?? 'original'}
                  onChange={(event) => patchGuiPresentation({ languageComplexity: event.target.value === 'simple' ? 'simple' : undefined })}
                >
                  <option value="original">{t('original')}</option>
                  <option value="simple">{t('options.simpleText')}</option>
                </Select>
              </Row>
              <Row>
                <RowLabel>{t('fields.sentenceLength')}</RowLabel>
                <Select
                  value={guiPresentation.sentenceLength ?? 'original'}
                  onChange={(event) => patchGuiPresentation({ sentenceLength: event.target.value === 'original' ? undefined : event.target.value as UserGuiPresentationSpec['sentenceLength'] })}
                >
                  {SENTENCE_LENGTH_OPTIONS.map((length) => (
                    <option key={length} value={length}>{opt(length)}</option>
                  ))}
                </Select>
              </Row>
              <TextStyleFields presentation={guiPresentation} onChange={patchGuiPresentation} />
            </Section>
            <Section>
              <SectionTitle>{t('sections.content')}</SectionTitle>
              <CheckRow style={{ alignItems: 'flex-start' }}>
                <RowLabel style={{ whiteSpace: 'normal' }}>{t('fields.adaptContent')}</RowLabel>
                <input
                  type="checkbox"
                  aria-label={t('fields.adaptContent')}
                  checked={guiContent.adaptContentToUserProfile ?? false}
                  onChange={(event) => patchGuiContent({ adaptContentToUserProfile: event.target.checked || undefined })}
                />
              </CheckRow>
              <CheckRow as="label" style={{ alignItems: 'flex-start' }}>
                <RowLabel style={{ whiteSpace: 'normal' }}>{t('fields.summarizeLongContent')}</RowLabel>
                <input
                  type="checkbox"
                  checked={guiContent.summarizeLongContent ?? false}
                  onChange={(event) => patchGuiContent({ summarizeLongContent: event.target.checked || undefined })}
                />
              </CheckRow>
            </Section>
            <Section>
              <SectionTitle>{t('sections.modality')}</SectionTitle>
              <CheckRow as="label">
                <RowLabel>{t('fields.readAloud')}</RowLabel>
                <input type="checkbox" checked={spec.gui?.modality?.readAloud ?? false}
                  onChange={(event) => {
                    onChange(clean({ ...spec, gui: { ...spec.gui, modality: { readAloud: event.target.checked || undefined } } }));
                    recordGuiRuleChange('readAloud', event.target.checked);
                  }} />
              </CheckRow>
            </Section>
          </TargetSection>
        </div>
      )}
    </Wrapper>
  );
};

export const PersonalizationEditor = ({ locale, ...props }: Props) => (
  <HostLocaleContext.Provider value={locale}>
    <PersonalizationEditorBase {...props} />
  </HostLocaleContext.Provider>
);
