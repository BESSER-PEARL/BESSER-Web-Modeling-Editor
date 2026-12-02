import React, { useState } from "react"
import {
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  IconButton,
  NativeSelect,
  OutlinedInput,
  TextField,
  Typography,
} from "@mui/material"
import { type Translate } from "@/i18n"
import {
  UserPresentationSpec,
  PERSONALIZATION_OPTIONS,
} from "../personalization-spec"
import { PersonalizationFieldKey } from "./personalization-field-config"

/** The fields, presets and help dialog the personalization editor is built from. */

export const CONTENT_DEFAULT = "original"

const COLOR_PRESETS: { key: string; value: string }[] = [
  { key: "black", value: "#000000" },
  { key: "red", value: "#ff0000" },
  { key: "green", value: "#008000" },
  { key: "blue", value: "#0000ff" },
]
const HEX_RE = /^#[0-9a-fA-F]{6}$/
const eqColor = (a?: string, b?: string) =>
  (a ?? "").toLowerCase() === (b ?? "").toLowerCase()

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

export const parseNumber = (raw: string): number | undefined => {
  if (raw.trim() === "") return undefined
  const n = Number(raw)
  return Number.isFinite(n) ? n : undefined
}

/** `text` is always on; a list with `speech` implies text, and text-only is stored as unset. */
export const speechModalities = (on: boolean): string[] | undefined =>
  on ? ["text", "speech"] : undefined

export const controlSx = {
  minWidth: 0,
  width: 150,
  fontSize: 13,
  "& .MuiSelect-select, & .MuiNativeSelect-select": { py: 0.5 },
  "& .MuiNativeSelect-icon": { color: "var(--besser-gray-variant, #495057)" },
}
const rowSx = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 1,
  my: 0.5,
  fontSize: 13,
}

export const Row: React.FC<{
  label: string
  children: React.ReactNode
  disabled?: boolean
  title?: string
}> = ({ label, children, disabled, title }) => (
  <Box sx={{ ...rowSx, opacity: disabled ? 0.5 : 1 }} title={title}>
    <Typography component="span" sx={{ fontSize: 13, whiteSpace: "nowrap" }}>
      {label}
    </Typography>
    {children}
  </Box>
)

/** A select whose empty choice reads "Original". */
export const OptionSelect: React.FC<{
  label: string
  value: string
  options: readonly string[]
  optionLabel: (value: string) => string
  onChange: (value: string) => void
  emptyLabel?: string
  disabled?: boolean
  title?: string
}> = ({
  label,
  value,
  options,
  optionLabel,
  onChange,
  emptyLabel,
  disabled,
  title,
}) => (
  <Row label={label} disabled={disabled} title={title}>
    <NativeSelect
      size="small"
      input={<OutlinedInput size="small" />}
      sx={controlSx}
      value={value}
      disabled={disabled}
      inputProps={{ "aria-label": label }}
      onChange={(event) => onChange(String(event.target.value))}
    >
      {emptyLabel !== undefined && <option value="">{emptyLabel}</option>}
      {options.map((option) => (
        <option key={option} value={option}>
          {optionLabel(option)}
        </option>
      ))}
    </NativeSelect>
  </Row>
)

export const CheckField: React.FC<{
  label: string
  checked: boolean
  onChange: (checked: boolean) => void
}> = ({ label, checked, onChange }) => (
  <FormControlLabel
    sx={{
      mx: 0,
      my: 0.25,
      width: "100%",
      justifyContent: "space-between",
      "& .MuiFormControlLabel-label": { fontSize: 13 },
    }}
    labelPlacement="start"
    label={label}
    control={
      <Checkbox
        size="small"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
    }
  />
)

/** Text color: four presets, a custom color (native picker) and "Original". */
const ColorField: React.FC<{
  value?: string
  onChange: (value: string | undefined) => void
  t: Translate
}> = ({ value, onChange, t }) => {
  const isCustom =
    !!value && !COLOR_PRESETS.some((preset) => eqColor(value, preset.value))
  const swatch = (selected: boolean) => ({
    width: 20,
    height: 20,
    p: 0,
    minWidth: 0,
    borderRadius: "50%",
    border: "1px solid",
    borderColor: "var(--besser-gray, #e9ecef)",
    outline: selected ? "2px solid" : "none",
    outlineColor: "primary.main",
    outlineOffset: 1,
    cursor: "pointer",
  })
  return (
    <Box sx={{ my: 0.75 }}>
      <Box sx={{ ...rowSx, my: 0 }}>
        <Typography component="span" sx={{ fontSize: 13 }}>
          {t("personalizationEditor.fields.color")}
        </Typography>
        <Button
          size="small"
          variant="text"
          title={t("personalizationEditor.color.keepOriginal")}
          aria-pressed={!value}
          sx={{
            fontSize: 12,
            minWidth: 0,
            py: 0,
            textTransform: "none",
            opacity: value ? 0.7 : 1,
          }}
          onClick={() => onChange(undefined)}
        >
          {t("personalizationEditor.original")}
        </Button>
      </Box>
      <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, mt: 0.5 }}>
        {COLOR_PRESETS.map((preset) => (
          <Box
            key={preset.value}
            component="button"
            type="button"
            title={t(`personalizationEditor.color.${preset.key}`)}
            aria-label={t(`personalizationEditor.color.${preset.key}`)}
            aria-pressed={eqColor(value, preset.value)}
            onClick={() => onChange(preset.value)}
            sx={{
              ...swatch(eqColor(value, preset.value)),
              bgcolor: preset.value,
            }}
          />
        ))}
        <Box
          component="label"
          title={t("personalizationEditor.color.custom")}
          sx={{
            ...swatch(isCustom),
            position: "relative",
            overflow: "hidden",
            background: isCustom
              ? value
              : "conic-gradient(from 90deg, #ef4444, #eab308, #22c55e, #3b82f6, #a855f7, #ef4444)",
          }}
        >
          <input
            type="color"
            aria-label={t("personalizationEditor.color.custom")}
            value={value && HEX_RE.test(value) ? value : "#000000"}
            onChange={(event) => onChange(event.target.value)}
            style={{
              position: "absolute",
              inset: 0,
              opacity: 0,
              cursor: "pointer",
            }}
          />
        </Box>
      </Box>
    </Box>
  )
}

/** A number chosen from presets, "Original", or a custom value. */
const NumberPresetField: React.FC<{
  label: string
  customLabel: string
  value?: number
  presets: { labelKey: string; value: number }[]
  step?: number
  onChange: (value: number | undefined) => void
  t: Translate
}> = ({ label, customLabel, value, presets, step = 1, onChange, t }) => {
  const [customSelected, setCustomSelected] = useState(false)
  const custom =
    customSelected ||
    (value !== undefined && !presets.some((preset) => preset.value === value))
  return (
    <>
      <Row label={label}>
        <NativeSelect
          size="small"
          input={<OutlinedInput size="small" />}
          sx={controlSx}
          inputProps={{ "aria-label": label }}
          value={custom ? "custom" : value === undefined ? "" : String(value)}
          onChange={(event) => {
            const selected = String(event.target.value)
            setCustomSelected(selected === "custom")
            if (selected !== "custom") onChange(parseNumber(selected))
          }}
        >
          <option value="">{t("personalizationEditor.original")}</option>
          {presets.map((preset) => (
            <option key={preset.value} value={String(preset.value)}>
              {t(`personalizationEditor.${preset.labelKey}`)}
            </option>
          ))}
          <option value="custom">{t("personalizationEditor.custom")}</option>
        </NativeSelect>
      </Row>
      {custom && (
        <Row label={customLabel}>
          <TextField
            size="small"
            type="number"
            sx={controlSx}
            placeholder={t("personalizationEditor.original")}
            inputProps={{ min: step, step, "aria-label": customLabel }}
            value={value ?? ""}
            onChange={(event) => {
              const next = parseNumber(event.target.value)
              if (next === undefined) setCustomSelected(false)
              onChange(next)
            }}
          />
        </Row>
      )}
    </>
  )
}

type TextStylingSpec = Pick<
  UserPresentationSpec,
  "size" | "font" | "lineSpacing" | "alignment" | "color" | "contrast"
>

export const TextStyleFields: React.FC<{
  presentation: TextStylingSpec
  onChange: (patch: Partial<TextStylingSpec>) => void
  isVisible?: (key: PersonalizationFieldKey) => boolean
  t: Translate
  optionLabel: (value: string) => string
}> = ({ presentation, onChange, isVisible = () => true, t, optionLabel }) => (
  <>
    {isVisible("presentation.size") && (
      <NumberPresetField
        label={t("personalizationEditor.fields.fontSize")}
        customLabel={t("personalizationEditor.fields.customFontSize")}
        value={presentation.size}
        presets={FONT_SIZE_PRESETS}
        onChange={(size) => onChange({ size })}
        t={t}
      />
    )}
    {isVisible("presentation.font") && (
      <OptionSelect
        label={t("personalizationEditor.fields.font")}
        value={presentation.font ?? ""}
        options={PERSONALIZATION_OPTIONS.font}
        optionLabel={optionLabel}
        emptyLabel={t("personalizationEditor.original")}
        onChange={(font) =>
          onChange({
            font: (font || undefined) as UserPresentationSpec["font"],
          })
        }
      />
    )}
    {isVisible("presentation.lineSpacing") && (
      <NumberPresetField
        label={t("personalizationEditor.fields.lineSpacing")}
        customLabel={t("personalizationEditor.fields.customLineSpacing")}
        value={presentation.lineSpacing}
        presets={LINE_SPACING_PRESETS}
        step={0.1}
        onChange={(lineSpacing) => onChange({ lineSpacing })}
        t={t}
      />
    )}
    {isVisible("presentation.alignment") && (
      <OptionSelect
        label={t("personalizationEditor.fields.alignment")}
        value={presentation.alignment ?? ""}
        options={PERSONALIZATION_OPTIONS.alignment}
        optionLabel={optionLabel}
        emptyLabel={t("personalizationEditor.original")}
        onChange={(alignment) =>
          onChange({
            alignment: (alignment ||
              undefined) as UserPresentationSpec["alignment"],
          })
        }
      />
    )}
    {isVisible("presentation.contrast") && (
      <OptionSelect
        label={t("personalizationEditor.fields.contrast")}
        value={presentation.contrast ?? ""}
        options={PERSONALIZATION_OPTIONS.contrast}
        optionLabel={optionLabel}
        emptyLabel={t("personalizationEditor.original")}
        onChange={(contrast) =>
          onChange({
            contrast: (contrast ||
              undefined) as UserPresentationSpec["contrast"],
          })
        }
      />
    )}
    {isVisible("presentation.color") && (
      <ColorField
        value={presentation.color}
        onChange={(color) => onChange({ color })}
        t={t}
      />
    )}
  </>
)

export const PersonalizationHelp: React.FC<{
  open: boolean
  onClose: () => void
  t: Translate
}> = ({ open, onClose, t }) => {
  const h = (key: string) => t(`personalizationEditor.help.${key}`)
  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="sm"
      fullWidth
      aria-label={h("title")}
    >
      <DialogTitle sx={{ fontSize: 15, fontWeight: 600, pr: 6 }}>
        {h("title")}
        <IconButton
          aria-label={t("personalizationEditor.close")}
          onClick={onClose}
          size="small"
          sx={{ position: "absolute", right: 12, top: 12 }}
        >
          ×
        </IconButton>
      </DialogTitle>
      <DialogContent
        sx={{
          fontSize: 13,
          "& h4": { fontSize: 12, fontWeight: 600, mt: 2, mb: 0.5 },
        }}
      >
        <p>{h("intro")}</p>
        <h4>{h("agentHeading")}</h4>
        <ul>
          {HELP_AGENT_ITEMS.map((item) => (
            <li key={item}>
              <strong>{h(`agent.${item}.name`)}</strong>:{" "}
              {h(`agent.${item}.desc`)}
            </li>
          ))}
        </ul>
        <h4>{h("guiHeading")}</h4>
        <ul>
          {HELP_GUI_ITEMS.map((item) => (
            <li key={item}>
              <strong>{h(`gui.${item}.name`)}</strong>: {h(`gui.${item}.desc`)}
            </li>
          ))}
        </ul>
        <Typography
          sx={{
            mt: 1.5,
            fontSize: 12,
            color: "var(--besser-gray-variant, #495057)",
          }}
        >
          {h("disclaimer")}
        </Typography>
      </DialogContent>
    </Dialog>
  )
}

export const SectionTitle: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => (
  <Typography
    sx={{
      fontSize: 12,
      fontWeight: 600,
      color: "var(--besser-gray-variant, #495057)",
      mt: 1,
      mb: 0.25,
    }}
  >
    {children}
  </Typography>
)

export const TargetSection: React.FC<{
  title: string
  ariaLabel: string
  children: React.ReactNode
}> = ({ title, ariaLabel, children }) => (
  <Box
    component="section"
    aria-label={ariaLabel}
    sx={{
      my: 1,
      p: 1.25,
      border: "1px solid",
      borderColor: "var(--besser-gray, #e9ecef)",
      borderRadius: 1,
    }}
  >
    <Typography component="h3" sx={{ fontSize: 13, fontWeight: 600, m: 0 }}>
      {title}
    </Typography>
    {children}
  </Box>
)
