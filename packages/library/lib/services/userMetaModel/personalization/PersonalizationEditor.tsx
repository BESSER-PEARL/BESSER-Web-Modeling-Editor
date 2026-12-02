import React, { useState } from "react"
import { ThemeProvider } from "@mui/material/styles"
import { inspectorTheme } from "@/styles/inspector-theme"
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
import { useTranslation, type Translate } from "@/i18n"
import {
  UserContentSpec,
  UserGuiPresentationSpec,
  UserModalitySpec,
  UserPersonalizationSpec,
  UserPresentationSpec,
  isPersonalizationSpecEmpty,
  cleanPersonalizationSpec as clean,
  PERSONALIZATION_OPTIONS,
} from "../personalization-spec"
import {
  ALL_PERSONALIZATION_FIELDS,
  PersonalizationFieldKey,
} from "./personalization-field-config"

/**
 * Compact editor for the agent and GUI personalization specs of a user-profile
 * element: the profile-level spec on the root `User` box and the attribute-level
 * spec on a criterion row. Shared by the canvas inspector and the webapp's
 * profile form. Writes a sparse spec: cleared fields are removed, so
 * serialization stays minimal and `isPersonalizationSpecEmpty` stays accurate.
 *
 * When `suggestedFields` is given, only those fields show (plus any field that
 * already has a value); "Show all options" reveals the rest.
 */
type Props = {
  value?: UserPersonalizationSpec
  onChange: (next: UserPersonalizationSpec | undefined) => void
  /** Label of the toggle (default: the translated "Personalization"). */
  label?: string
  /** Start expanded (default: expanded when a spec already exists). */
  defaultOpen?: boolean
  /** Restrict the editor to a recommended subset of fields (see above). */
  suggestedFields?: PersonalizationFieldKey[]
}

const CONTENT_DEFAULT = "original"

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

const parseNumber = (raw: string): number | undefined => {
  if (raw.trim() === "") return undefined
  const n = Number(raw)
  return Number.isFinite(n) ? n : undefined
}

/** `text` is always on; a list with `speech` implies text, and text-only is stored as unset. */
const speechModalities = (on: boolean): string[] | undefined =>
  on ? ["text", "speech"] : undefined

const controlSx = {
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

const Row: React.FC<{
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
const OptionSelect: React.FC<{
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

const CheckField: React.FC<{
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

const TextStyleFields: React.FC<{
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

const PersonalizationHelp: React.FC<{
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

const SectionTitle: React.FC<{ children: React.ReactNode }> = ({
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

const TargetSection: React.FC<{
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

export const PersonalizationEditor: React.FC<Props> = ({
  value,
  onChange,
  label,
  defaultOpen,
  suggestedFields,
}) => {
  const { t } = useTranslation()
  const p = (key: string) => t(`personalizationEditor.${key}`)
  const optionLabel = (option: string) =>
    t(`personalizationEditor.options.${option}`, option)
  const [helpOpen, setHelpOpen] = useState(false)
  const [open, setOpen] = useState<boolean>(
    defaultOpen ?? !isPersonalizationSpecEmpty(value)
  )
  const [showAll, setShowAll] = useState(false)

  const spec = value ?? {}
  const presentation = spec.presentation ?? {}
  const modality = spec.modality ?? {}
  const content = spec.content ?? {}
  const guiPresentation = spec.gui?.presentation ?? {}
  const guiContent = spec.gui?.content ?? {}
  const speechOutputEnabled = (modality.outputModalities ?? []).includes(
    "speech"
  )
  const active = !isPersonalizationSpecEmpty(value)

  const hasSuggestions =
    suggestedFields !== undefined &&
    suggestedFields.length < ALL_PERSONALIZATION_FIELDS.length

  /** True when the field already carries a value (always shown). */
  const hasActiveValue = (key: PersonalizationFieldKey): boolean => {
    switch (key) {
      case "presentation.language":
        return !!presentation.language && presentation.language !== "original"
      case "presentation.conversationalTone": {
        const tone = presentation.conversationalTone ?? presentation.style
        return !!tone && tone !== "original"
      }
      case "presentation.explanationStyle":
        return (
          !!presentation.explanationStyle &&
          presentation.explanationStyle !== "original"
        )
      case "presentation.languageComplexity":
        return (
          !!presentation.languageComplexity &&
          presentation.languageComplexity !== "original"
        )
      case "presentation.sentenceLength":
        return (
          !!presentation.sentenceLength &&
          presentation.sentenceLength !== "original"
        )
      case "presentation.useAbbreviations":
        return !!presentation.useAbbreviations
      case "content.adaptContentToUserProfile":
        return !!content.adaptContentToUserProfile
      case "presentation.size":
        return presentation.size !== undefined
      case "presentation.font":
        return !!presentation.font
      case "presentation.lineSpacing":
        return presentation.lineSpacing !== undefined
      case "presentation.alignment":
        return !!presentation.alignment
      case "presentation.color":
        return !!presentation.color
      case "presentation.contrast":
        return !!presentation.contrast
      case "modality.inputModalities":
        return (modality.inputModalities ?? []).length > 0
      case "modality.outputModalities":
        return (modality.outputModalities ?? []).length > 0
      case "modality.voiceGender":
        return !!modality.voiceGender
      case "modality.voiceSpeed":
        return modality.voiceSpeed !== undefined
      default:
        return false
    }
  }
  const isVisible = (key: PersonalizationFieldKey): boolean =>
    showAll ||
    !suggestedFields ||
    suggestedFields.includes(key) ||
    hasActiveValue(key)

  const presentationKeys: PersonalizationFieldKey[] = [
    "presentation.language",
    "presentation.conversationalTone",
    "presentation.explanationStyle",
    "presentation.languageComplexity",
    "presentation.sentenceLength",
    "presentation.useAbbreviations",
    "presentation.size",
    "presentation.font",
    "presentation.lineSpacing",
    "presentation.alignment",
    "presentation.contrast",
    "presentation.color",
  ]
  const modalityKeys: PersonalizationFieldKey[] = [
    "modality.inputModalities",
    "modality.outputModalities",
    "modality.voiceGender",
    "modality.voiceSpeed",
  ]
  const presentationVisible = presentationKeys.some(isVisible)
  const contentVisible = isVisible("content.adaptContentToUserProfile")
  const modalityVisible = modalityKeys.some(isVisible)

  const patchPresentation = (patch: Partial<UserPresentationSpec>) =>
    onChange(clean({ ...spec, presentation: { ...presentation, ...patch } }))
  const patchModality = (patch: Partial<UserModalitySpec>) =>
    onChange(clean({ ...spec, modality: { ...modality, ...patch } }))
  const patchContent = (patch: Partial<UserContentSpec>) =>
    onChange(clean({ ...spec, content: { ...content, ...patch } }))
  const recordGuiRuleChange = (field: string, enabled: boolean) =>
    window.dispatchEvent(
      new CustomEvent("besser:gui-personalization-rule-changed", {
        detail: { field, enabled },
      })
    )
  const patchGuiPresentation = (patch: Partial<UserGuiPresentationSpec>) => {
    onChange(
      clean({
        ...spec,
        gui: { ...spec.gui, presentation: { ...guiPresentation, ...patch } },
      })
    )
    for (const [field, fieldValue] of Object.entries(patch))
      recordGuiRuleChange(
        field,
        fieldValue !== undefined && fieldValue !== "original"
      )
  }
  const patchGuiContent = (
    patch: Partial<
      NonNullable<NonNullable<UserPersonalizationSpec["gui"]>["content"]>
    >
  ) => {
    onChange(
      clean({
        ...spec,
        gui: { ...spec.gui, content: { ...guiContent, ...patch } },
      })
    )
    for (const [field, fieldValue] of Object.entries(patch))
      recordGuiRuleChange(field, fieldValue === true)
  }

  // Themed here so it looks the same inside the editor's inspector and in the webapp's profile form.
  return (
    <ThemeProvider theme={inspectorTheme}>
      <Box sx={{ fontSize: 13 }}>
        <Button
          fullWidth
          variant="outlined"
          size="small"
          onClick={() => setOpen((o) => !o)}
          title={p("toggleTitle")}
          aria-expanded={open}
          sx={{
            justifyContent: "space-between",
            textTransform: "none",
            fontSize: 13,
            fontWeight: 600,
            height: 32,
          }}
        >
          <Box
            component="span"
            sx={{ display: "flex", alignItems: "center", gap: 0.75 }}
          >
            {label ?? p("defaultLabel")}
            {active && (
              <Box
                component="span"
                aria-hidden
                sx={{
                  width: 7,
                  height: 7,
                  borderRadius: "50%",
                  bgcolor: "primary.main",
                  flexShrink: 0,
                }}
              />
            )}
          </Box>
          <Box component="span" aria-hidden sx={{ fontSize: 12 }}>
            {open ? "▾" : "▸"}
          </Box>
        </Button>
        {open && (
          <Box sx={{ mt: 0.75 }}>
            <Box sx={{ display: "flex", justifyContent: "flex-end" }}>
              <Button
                size="small"
                variant="text"
                onClick={() => setHelpOpen(true)}
                title={p("helpButtonTitle")}
                sx={{ textTransform: "none", fontSize: 12, py: 0 }}
              >
                {p("helpButton")}
              </Button>
            </Box>
            <PersonalizationHelp
              open={helpOpen}
              onClose={() => setHelpOpen(false)}
              t={t}
            />

            <TargetSection title={p("agent")} ariaLabel={p("agentAria")}>
              {presentationVisible && (
                <>
                  <SectionTitle>{p("sections.presentation")}</SectionTitle>
                  {isVisible("presentation.language") && (
                    <OptionSelect
                      label={p("fields.language")}
                      value={presentation.language ?? CONTENT_DEFAULT}
                      options={PERSONALIZATION_OPTIONS.language}
                      optionLabel={optionLabel}
                      onChange={(language) =>
                        patchPresentation({
                          language: (language ||
                            undefined) as UserPresentationSpec["language"],
                        })
                      }
                    />
                  )}
                  {isVisible("presentation.conversationalTone") && (
                    <OptionSelect
                      label={p("fields.conversationalTone")}
                      title={p("fields.conversationalToneHelp")}
                      value={
                        presentation.conversationalTone ??
                        presentation.style ??
                        CONTENT_DEFAULT
                      }
                      options={PERSONALIZATION_OPTIONS.conversationalTone}
                      optionLabel={optionLabel}
                      onChange={(tone) =>
                        patchPresentation({
                          conversationalTone: (tone ||
                            undefined) as UserPresentationSpec["conversationalTone"],
                          style: undefined,
                        })
                      }
                    />
                  )}
                  {isVisible("presentation.explanationStyle") && (
                    <OptionSelect
                      label={p("fields.explanationStyle")}
                      title={p("fields.explanationStyleHelp")}
                      value={presentation.explanationStyle ?? CONTENT_DEFAULT}
                      options={PERSONALIZATION_OPTIONS.explanationStyle}
                      optionLabel={optionLabel}
                      onChange={(style) =>
                        patchPresentation({
                          explanationStyle:
                            style as UserPresentationSpec["explanationStyle"],
                        })
                      }
                    />
                  )}
                  {isVisible("presentation.languageComplexity") && (
                    <OptionSelect
                      label={p("fields.languageComplexity")}
                      value={presentation.languageComplexity ?? CONTENT_DEFAULT}
                      options={PERSONALIZATION_OPTIONS.languageComplexity}
                      optionLabel={optionLabel}
                      onChange={(complexity) =>
                        patchPresentation({
                          languageComplexity: (complexity ||
                            undefined) as UserPresentationSpec["languageComplexity"],
                        })
                      }
                    />
                  )}
                  {isVisible("presentation.sentenceLength") && (
                    <OptionSelect
                      label={p("fields.sentenceLength")}
                      value={presentation.sentenceLength ?? CONTENT_DEFAULT}
                      options={PERSONALIZATION_OPTIONS.sentenceLength}
                      optionLabel={optionLabel}
                      onChange={(length) =>
                        patchPresentation({
                          sentenceLength: (length ||
                            undefined) as UserPresentationSpec["sentenceLength"],
                        })
                      }
                    />
                  )}
                  {isVisible("presentation.useAbbreviations") && (
                    <CheckField
                      label={p("fields.useAbbreviations")}
                      checked={presentation.useAbbreviations ?? false}
                      onChange={(checked) =>
                        patchPresentation({
                          useAbbreviations: checked || undefined,
                        })
                      }
                    />
                  )}
                  <TextStyleFields
                    presentation={presentation}
                    onChange={patchPresentation}
                    isVisible={isVisible}
                    t={t}
                    optionLabel={optionLabel}
                  />
                </>
              )}
              {contentVisible && (
                <>
                  <SectionTitle>{p("sections.content")}</SectionTitle>
                  <CheckField
                    label={p("fields.adaptContent")}
                    checked={content.adaptContentToUserProfile ?? false}
                    onChange={(checked) =>
                      patchContent({
                        adaptContentToUserProfile: checked || undefined,
                      })
                    }
                  />
                  <Typography
                    sx={{
                      fontSize: 12,
                      color: "var(--besser-gray-variant, #495057)",
                    }}
                  >
                    {p("fields.adaptContentHint")}
                  </Typography>
                </>
              )}
              {modalityVisible && (
                <>
                  <SectionTitle>{p("sections.modality")}</SectionTitle>
                  {isVisible("modality.inputModalities") && (
                    <Row
                      label={p("fields.input")}
                      title={p("modalities.textAlwaysEnabled")}
                    >
                      <CheckField
                        label={p("modalities.speech")}
                        checked={(modality.inputModalities ?? []).includes(
                          "speech"
                        )}
                        onChange={(checked) =>
                          patchModality({
                            inputModalities: speechModalities(checked),
                          })
                        }
                      />
                    </Row>
                  )}
                  {isVisible("modality.outputModalities") && (
                    <Row
                      label={p("fields.output")}
                      title={p("modalities.textAlwaysEnabled")}
                    >
                      <CheckField
                        label={p("modalities.speech")}
                        checked={speechOutputEnabled}
                        onChange={(checked) =>
                          patchModality({
                            outputModalities: speechModalities(checked),
                          })
                        }
                      />
                    </Row>
                  )}
                  {isVisible("modality.voiceGender") && (
                    <OptionSelect
                      label={p("fields.voiceGender")}
                      disabled={!speechOutputEnabled}
                      title={
                        speechOutputEnabled
                          ? undefined
                          : p("fields.voiceGenderDisabled")
                      }
                      value={modality.voiceGender ?? ""}
                      options={PERSONALIZATION_OPTIONS.voiceGender}
                      optionLabel={optionLabel}
                      emptyLabel={p("original")}
                      onChange={(gender) =>
                        patchModality({
                          voiceGender: (gender ||
                            undefined) as UserModalitySpec["voiceGender"],
                        })
                      }
                    />
                  )}
                  {isVisible("modality.voiceSpeed") && (
                    <Row
                      label={p("fields.voiceSpeed")}
                      disabled={!speechOutputEnabled}
                      title={
                        speechOutputEnabled
                          ? undefined
                          : p("fields.voiceSpeedDisabled")
                      }
                    >
                      <TextField
                        size="small"
                        type="number"
                        sx={controlSx}
                        disabled={!speechOutputEnabled}
                        placeholder={p("original")}
                        inputProps={{
                          step: 0.1,
                          "aria-label": p("fields.voiceSpeed"),
                        }}
                        value={modality.voiceSpeed ?? ""}
                        onChange={(event) =>
                          patchModality({
                            voiceSpeed: parseNumber(event.target.value),
                          })
                        }
                      />
                    </Row>
                  )}
                </>
              )}
              {hasSuggestions && (
                <Button
                  size="small"
                  variant="text"
                  onClick={() => setShowAll((v) => !v)}
                  sx={{ textTransform: "none", fontSize: 12, mt: 0.5, px: 0 }}
                >
                  {showAll ? p("showRecommended") : p("showAll")}
                </Button>
              )}
            </TargetSection>

            <TargetSection title={p("gui")} ariaLabel={p("guiAria")}>
              <SectionTitle>{p("sections.presentation")}</SectionTitle>
              <OptionSelect
                label={p("fields.language")}
                value={guiPresentation.language ?? "original"}
                options={PERSONALIZATION_OPTIONS.language}
                optionLabel={optionLabel}
                onChange={(language) =>
                  patchGuiPresentation({
                    language:
                      language === "original"
                        ? undefined
                        : (language as UserGuiPresentationSpec["language"]),
                  })
                }
              />
              <OptionSelect
                label={p("fields.textComplexity")}
                value={guiPresentation.languageComplexity ?? "original"}
                options={["original", "simple"]}
                optionLabel={(option) =>
                  option === "simple" ? p("options.simpleText") : p("original")
                }
                onChange={(complexity) =>
                  patchGuiPresentation({
                    languageComplexity:
                      complexity === "simple" ? "simple" : undefined,
                  })
                }
              />
              <OptionSelect
                label={p("fields.sentenceLength")}
                value={guiPresentation.sentenceLength ?? "original"}
                options={PERSONALIZATION_OPTIONS.sentenceLength}
                optionLabel={optionLabel}
                onChange={(length) =>
                  patchGuiPresentation({
                    sentenceLength:
                      length === "original"
                        ? undefined
                        : (length as UserGuiPresentationSpec["sentenceLength"]),
                  })
                }
              />
              <TextStyleFields
                presentation={guiPresentation}
                onChange={patchGuiPresentation}
                t={t}
                optionLabel={optionLabel}
              />
              <SectionTitle>{p("sections.content")}</SectionTitle>
              <CheckField
                label={p("fields.adaptContent")}
                checked={guiContent.adaptContentToUserProfile ?? false}
                onChange={(checked) =>
                  patchGuiContent({
                    adaptContentToUserProfile: checked || undefined,
                  })
                }
              />
              <CheckField
                label={p("fields.summarizeLongContent")}
                checked={guiContent.summarizeLongContent ?? false}
                onChange={(checked) =>
                  patchGuiContent({
                    summarizeLongContent: checked || undefined,
                  })
                }
              />
              <SectionTitle>{p("sections.modality")}</SectionTitle>
              <CheckField
                label={p("fields.readAloud")}
                checked={spec.gui?.modality?.readAloud ?? false}
                onChange={(checked) => {
                  onChange(
                    clean({
                      ...spec,
                      gui: {
                        ...spec.gui,
                        modality: { readAloud: checked || undefined },
                      },
                    })
                  )
                  recordGuiRuleChange("readAloud", checked)
                }}
              />
            </TargetSection>
          </Box>
        )}
      </Box>
    </ThemeProvider>
  )
}
