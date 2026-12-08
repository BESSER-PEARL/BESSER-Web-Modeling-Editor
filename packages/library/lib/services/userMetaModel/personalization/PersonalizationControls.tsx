/**
 * The fields, presets, styled parts and help dialog the personalization editor is built from.
 * Split out of `PersonalizationEditor.tsx`.
 */
import { createContext, useCallback, useContext, useState } from "react"
import { createPortal } from "react-dom"
import styled from "@emotion/styled"
import { translate as translateIn, useTranslation } from "@/i18n"
import { Locale } from "@/typings"
import {
  UserPresentationSpec,
  PERSONALIZATION_OPTIONS,
} from "../personalization-spec"
import { PersonalizationFieldKey } from "./personalization-field-config"

/** Design tokens: the editor's accent and hairline, with fallbacks for hosts outside `.besser-editor`. */
const ACCENT = "var(--besser-accent, var(--besser-primary, #35798c))"
export const BORDER = "var(--besser-gray, rgba(127, 127, 127, 0.3))"
const accentMix = (percent: number): string =>
  `color-mix(in srgb, ${ACCENT} ${percent}%, transparent)`

export const Wrapper = styled.div`
  font-size: 13px;
`

export const TargetSection = styled.section`
  margin: 12px 0;
  padding: 10px;
  border: 1px solid ${BORDER};
  border-radius: 6px;
`

export const TargetTitle = styled.h3`
  margin: 0 0 8px;
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.04em;
`

export const Section = styled.div`
  margin: 6px 0;
`

export const SectionTitle = styled.div`
  font-weight: 600;
  margin-bottom: 4px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  opacity: 0.7;
`

export const Row = styled.label`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin: 3px 0;
`

export const RowLabel = styled.span`
  white-space: nowrap;
`

const controlStyle = `
  flex: 1;
  min-width: 0;
  max-width: 150px;
  box-sizing: border-box;
  border: 1px solid ${BORDER};
  border-radius: 4px;
  padding: 3px 6px;
  background: transparent;
  color: inherit;
  font-size: 13px;
`
export const Select = styled.select`
  ${controlStyle}
`
export const Input = styled.input`
  ${controlStyle}
`

export const ToggleButton = styled.button<{ active?: boolean }>`
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  gap: 8px;
  border: 1px solid ${({ active }) => (active ? accentMix(60) : BORDER)};
  border-radius: 6px;
  padding: 8px 10px;
  background: ${({ active }) => (active ? accentMix(12) : "transparent")};
  color: inherit;
  cursor: pointer;
  font-size: 13px;
  font-weight: 600;
  box-sizing: border-box;
  transition:
    background 0.15s,
    border-color 0.15s;
  &:hover {
    background: ${accentMix(16)};
    border-color: ${accentMix(70)};
  }
  &:focus-visible {
    outline: 2px solid ${ACCENT};
    outline-offset: 2px;
  }
`

export const ShowAllToggle = styled.button`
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
`

export const InfoButton = styled.button`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin: 0 0 4px auto;
  border: 1px solid ${accentMix(40)};
  border-radius: 999px;
  padding: 2px 8px;
  background: ${accentMix(10)};
  color: inherit;
  cursor: pointer;
  font-size: 12px;
  font-weight: 600;
  &:hover {
    background: ${accentMix(18)};
  }
`

const HelpOverlay = styled.div`
  position: fixed;
  inset: 0;
  z-index: 100000;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.45);
`

const HelpDialog = styled.div`
  width: min(560px, calc(100vw - 32px));
  max-height: calc(100vh - 64px);
  overflow-y: auto;
  box-sizing: border-box;
  padding: 16px 20px;
  border-radius: 8px;
  background: var(--besser-background, #ffffff);
  color: var(--besser-primary-contrast, #000000);
  border: 1px solid ${BORDER};
  box-shadow: 0 10px 40px rgba(0, 0, 0, 0.35);
  font-size: 13px;
  line-height: 1.5;
  h3 {
    margin: 0 0 4px;
    font-size: 15px;
    font-weight: 600;
  }
  h4 {
    margin: 16px 0 6px;
    font-size: 11px;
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
`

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
`

export const Dot = styled.span`
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: ${ACCENT};
  flex-shrink: 0;
`

/* A row whose control area holds inline checkboxes (not a single <label>, so it
   can nest its own per-option <label>s without invalid label-in-label markup). */
export const CheckRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin: 3px 0;
`
export const CheckGroup = styled.div`
  display: flex;
  gap: 12px;
  flex: 1;
  justify-content: flex-end;
`
export const CheckLabel = styled.label<{ disabled?: boolean }>`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: ${({ disabled }) => (disabled ? "default" : "pointer")};
  white-space: nowrap;
`
export const InfoMark = styled.span`
  cursor: help;
  opacity: 0.55;
  font-size: 12px;
`

/**
 * `text` is always enabled by the agent runtime, so it's shown fixed/checked and
 * only `speech` is toggleable. A list containing `speech` implies text too; an
 * empty list is stored as undefined (text-only is the implicit default).
 */
export const speechModalities = (on: boolean): string[] | undefined =>
  on ? ["text", "speech"] : undefined

/** Content enums default to `original` (no change); everything else to unset. */
export const CONTENT_DEFAULT = "original"
export const SENTENCE_LENGTH_OPTIONS = PERSONALIZATION_OPTIONS.sentenceLength
export const LANGUAGE_OPTIONS = PERSONALIZATION_OPTIONS.language

/**
 * Preset text colors shown inline for quick one-click picking — the classic
 * black / red / green / blue set. Anything else goes through the "custom" chip,
 * which opens a modern color picker (saturation/hue/hex).
 */
const COLOR_PRESETS: { key: string; value: string }[] = [
  { key: "black", value: "#000000" },
  { key: "red", value: "#ff0000" },
  { key: "green", value: "#008000" },
  { key: "blue", value: "#0000ff" },
]
const PRESET_VALUES = COLOR_PRESETS.map((c) => c.value)

const HEX_RE = /^#[0-9a-fA-F]{6}$/

/** Rainbow gradient used as the "custom color" chip fill. */
const RAINBOW =
  "conic-gradient(from 90deg, #ef4444, #f97316, #eab308, #22c55e, #14b8a6, #3b82f6, #6366f1, #a855f7, #ec4899, #ef4444)"

const eqColor = (a?: string, b?: string) =>
  (a ?? "").toLowerCase() === (b ?? "").toLowerCase()

type Translate = (key: string, fallback?: string) => string

/** Locale passed in by a host outside the diagram editor; unset inside it. */
export const HostLocaleContext = createContext<Locale | undefined>(undefined)

export const useTranslate = (): Translate => {
  const hostLocale = useContext(HostLocaleContext)
  const { t } = useTranslation()
  const hostT = useCallback<Translate>(
    (key, fallback) => translateIn(key, fallback, hostLocale ?? Locale.en),
    [hostLocale]
  )
  return hostLocale ? hostT : t
}

/** Translated label for an option value; falls back to the raw value for unknown ones. */
export const optionLabel = (translate: Translate, value: string): string =>
  translate(`personalizationEditor.options.${value}`, value)

/**
 * Text-color picker for the canvas popup: preset swatches inline plus a "custom"
 * chip that toggles the browser's color input (rendered inline, so the
 * editor's own popup can't clip it).
 */
const ColorField = ({
  value,
  onChange,
}: {
  value?: string
  onChange: (v: string | undefined) => void
}) => {
  const translate = useTranslate()
  const [open, setOpen] = useState(false)
  const isCustom = !!value && !PRESET_VALUES.some((p) => eqColor(value, p))
  const custom = value && HEX_RE.test(value) ? value : "#000000"

  return (
    <div style={{ margin: "6px 0" }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          marginBottom: 6,
        }}
      >
        <RowLabel>{translate("personalizationEditor.fields.color")}</RowLabel>
        <button
          type="button"
          title={translate("personalizationEditor.color.keepOriginal")}
          aria-pressed={!value}
          onClick={() => {
            onChange(undefined)
            setOpen(false)
          }}
          style={{
            background: "transparent",
            border: "none",
            color: "inherit",
            opacity: value ? 0.6 : 1,
            cursor: "pointer",
            fontSize: 12,
          }}
        >
          {translate("personalizationEditor.original")}
        </button>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        {COLOR_PRESETS.map((c) => (
          <button
            key={c.value}
            type="button"
            title={translate(`personalizationEditor.color.${c.key}`)}
            aria-label={translate(`personalizationEditor.color.${c.key}`)}
            onClick={() => {
              onChange(c.value)
              setOpen(false)
            }}
            style={{
              width: 20,
              height: 20,
              borderRadius: "50%",
              padding: 0,
              cursor: "pointer",
              background: c.value,
              boxShadow: eqColor(value, c.value)
                ? `0 0 0 2px ${ACCENT}`
                : "none",
              border: eqColor(value, c.value)
                ? "1px solid transparent"
                : `1px solid ${BORDER}`,
            }}
          />
        ))}
        <button
          type="button"
          title={translate("personalizationEditor.color.custom")}
          aria-label={translate("personalizationEditor.color.custom")}
          onClick={() => setOpen((o) => !o)}
          style={{
            width: 20,
            height: 20,
            borderRadius: "50%",
            padding: 0,
            cursor: "pointer",
            backgroundImage: isCustom ? undefined : RAINBOW,
            background: isCustom ? value : undefined,
            boxShadow: isCustom ? `0 0 0 2px ${ACCENT}` : "none",
            border: isCustom ? "1px solid transparent" : `1px solid ${BORDER}`,
          }}
        />
      </div>
      {open && (
        <div style={{ marginTop: 8 }}>
          <input
            type="color"
            aria-label={translate("personalizationEditor.color.custom")}
            value={custom}
            onChange={(e) => onChange(e.target.value)}
            style={{
              width: 48,
              height: 28,
              padding: 0,
              border: "none",
              background: "none",
              cursor: "pointer",
            }}
          />
        </div>
      )}
    </div>
  )
}

export const parseNumber = (raw: string): number | undefined => {
  if (raw.trim() === "") return undefined
  const n = Number(raw)
  return Number.isFinite(n) ? n : undefined
}

const FONT_SIZE_PRESETS = [
  { labelKey: "presets.fontSize.medium", value: 18 },
  { labelKey: "presets.fontSize.large", value: 24 },
  { labelKey: "presets.fontSize.extraLarge", value: 32 },
]

const LINE_SPACING_PRESETS = [
  { labelKey: "presets.lineSpacing.normal", value: 1.2 },
  { labelKey: "presets.lineSpacing.comfortable", value: 1.5 },
  { labelKey: "presets.lineSpacing.spacious", value: 1.8 },
]

const NumberPresetField = ({
  label,
  customLabel,
  value,
  presets,
  step = 1,
  onChange,
}: {
  label: string
  customLabel: string
  value?: number
  presets: { labelKey: string; value: number }[]
  step?: number
  onChange: (value: number | undefined) => void
}) => {
  const translate = useTranslate()
  const [customSelected, setCustomSelected] = useState(false)
  const custom =
    customSelected ||
    (value !== undefined && !presets.some((preset) => preset.value === value))
  return (
    <div>
      <Row>
        <RowLabel>{label}</RowLabel>
        <Select
          value={custom ? "custom" : value === undefined ? "" : String(value)}
          onChange={(event) => {
            const selected = event.target.value
            setCustomSelected(selected === "custom")
            if (selected !== "custom") onChange(parseNumber(selected))
          }}
        >
          <option value="">
            {translate("personalizationEditor.original")}
          </option>
          {presets.map((preset) => (
            <option key={preset.value} value={preset.value}>
              {translate(`personalizationEditor.${preset.labelKey}`)}
            </option>
          ))}
          <option value="custom">
            {translate("personalizationEditor.custom")}
          </option>
        </Select>
      </Row>
      {custom && (
        <Row>
          <RowLabel>{customLabel}</RowLabel>
          <Input
            type="number"
            placeholder={translate("personalizationEditor.original")}
            min={step}
            step={step}
            value={value ?? ""}
            onChange={(event) => {
              const next = parseNumber(event.target.value)
              if (next === undefined) setCustomSelected(false)
              onChange(next)
            }}
          />
        </Row>
      )}
    </div>
  )
}

type TextStylingSpec = Pick<
  UserPresentationSpec,
  "size" | "font" | "lineSpacing" | "alignment" | "color" | "contrast"
>

export const TextStyleFields = ({
  presentation,
  onChange: patchPresentation,
  isVisible = () => true,
}: {
  presentation: TextStylingSpec
  onChange: (patch: Partial<TextStylingSpec>) => void
  isVisible?: (key: PersonalizationFieldKey) => boolean
}) => {
  const translate = useTranslate()
  return (
    <>
      {isVisible("presentation.size") && (
        <NumberPresetField
          label={translate("personalizationEditor.fields.fontSize")}
          customLabel={translate("personalizationEditor.fields.customFontSize")}
          value={presentation.size}
          presets={FONT_SIZE_PRESETS}
          onChange={(size) => patchPresentation({ size })}
        />
      )}
      {isVisible("presentation.font") && (
        <Row>
          <RowLabel>{translate("personalizationEditor.fields.font")}</RowLabel>
          <Select
            value={presentation.font ?? ""}
            onChange={(e) =>
              patchPresentation({
                font: (e.target.value ||
                  undefined) as UserPresentationSpec["font"],
              })
            }
          >
            <option value="">
              {translate("personalizationEditor.original")}
            </option>
            {PERSONALIZATION_OPTIONS.font.map((f) => (
              <option key={f} value={f}>
                {optionLabel(translate, f)}
              </option>
            ))}
          </Select>
        </Row>
      )}
      {isVisible("presentation.lineSpacing") && (
        <NumberPresetField
          label={translate("personalizationEditor.fields.lineSpacing")}
          customLabel={translate(
            "personalizationEditor.fields.customLineSpacing"
          )}
          value={presentation.lineSpacing}
          presets={LINE_SPACING_PRESETS}
          step={0.1}
          onChange={(lineSpacing) => patchPresentation({ lineSpacing })}
        />
      )}
      {isVisible("presentation.alignment") && (
        <Row>
          <RowLabel>
            {translate("personalizationEditor.fields.alignment")}
          </RowLabel>
          <Select
            value={presentation.alignment ?? ""}
            onChange={(e) =>
              patchPresentation({
                alignment: (e.target.value ||
                  undefined) as UserPresentationSpec["alignment"],
              })
            }
          >
            <option value="">
              {translate("personalizationEditor.original")}
            </option>
            {PERSONALIZATION_OPTIONS.alignment.map((a) => (
              <option key={a} value={a}>
                {optionLabel(translate, a)}
              </option>
            ))}
          </Select>
        </Row>
      )}
      {isVisible("presentation.contrast") && (
        <Row>
          <RowLabel>
            {translate("personalizationEditor.fields.contrast")}
          </RowLabel>
          <Select
            value={presentation.contrast ?? ""}
            onChange={(e) =>
              patchPresentation({
                contrast: (e.target.value ||
                  undefined) as UserPresentationSpec["contrast"],
              })
            }
          >
            <option value="">
              {translate("personalizationEditor.original")}
            </option>
            {PERSONALIZATION_OPTIONS.contrast.map((c) => (
              <option key={c} value={c}>
                {optionLabel(translate, c)}
              </option>
            ))}
          </Select>
        </Row>
      )}
      {isVisible("presentation.color") && (
        <ColorField
          value={presentation.color}
          onChange={(color) => patchPresentation({ color })}
        />
      )}
    </>
  )
}

const HELP_AGENT_ITEMS = [
  "language",
  "conversationalTone",
  "explanationStyle",
  "languageComplexity",
  "sentenceLength",
  "useAbbreviations",
  "interface",
  "adaptContent",
  "modality",
  "voice",
] as const
const HELP_GUI_ITEMS = [
  "language",
  "complexity",
  "styling",
  "adaptContent",
  "summarize",
  "readAloud",
] as const

export const PersonalizationHelp = ({ onClose }: { onClose: () => void }) => {
  const translate = useTranslate()
  const t = (key: string) => translate(`personalizationEditor.help.${key}`)
  return createPortal(
    <HelpOverlay onClick={onClose}>
      <HelpDialog
        role="dialog"
        aria-label={t("title")}
        onClick={(e) => e.stopPropagation()}
      >
        <HelpClose
          type="button"
          aria-label={translate("personalizationEditor.close")}
          onClick={onClose}
        >
          ×
        </HelpClose>
        <h3>{t("title")}</h3>
        <p>{t("intro")}</p>

        <h4>{t("agentHeading")}</h4>
        <ul>
          {HELP_AGENT_ITEMS.map((item) => (
            <li key={item}>
              <strong>{t(`agent.${item}.name`)}</strong>:{" "}
              {t(`agent.${item}.desc`)}
            </li>
          ))}
        </ul>

        <h4>{t("guiHeading")}</h4>
        <ul>
          {HELP_GUI_ITEMS.map((item) => (
            <li key={item}>
              <strong>{t(`gui.${item}.name`)}</strong>: {t(`gui.${item}.desc`)}
            </li>
          ))}
        </ul>

        <p style={{ marginTop: 14, opacity: 0.75 }}>{t("disclaimer")}</p>
      </HelpDialog>
    </HelpOverlay>,
    document.body
  )
}
