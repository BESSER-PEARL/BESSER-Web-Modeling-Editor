import { useState } from "react"
import { DividerLine } from "@/components/ui/DividerLine"
import { Locale } from "@/typings"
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
import {
  BORDER,
  Wrapper,
  TargetSection,
  TargetTitle,
  Section,
  SectionTitle,
  Row,
  RowLabel,
  Select,
  Input,
  ToggleButton,
  ShowAllToggle,
  InfoButton,
  Dot,
  CheckRow,
  CheckGroup,
  CheckLabel,
  InfoMark,
  speechModalities,
  CONTENT_DEFAULT,
  SENTENCE_LENGTH_OPTIONS,
  LANGUAGE_OPTIONS,
  HostLocaleContext,
  useTranslate,
  optionLabel,
  parseNumber,
  TextStyleFields,
  PersonalizationHelp,
} from "./PersonalizationControls"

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

type Props = {
  value?: UserPersonalizationSpec
  onChange: (next: UserPersonalizationSpec | undefined) => void
  /** Optional label for the toggle button (default: the translated "Personalization"). */
  label?: string
  /** Start expanded (default: expanded when a spec already exists). */
  defaultOpen?: boolean
  /**
   * Restrict the editor to a recommended subset of fields.  Fields not in this
   * list are hidden by default; the user can reveal them via "Show all options".
   * Fields that already have an active value are always shown regardless.
   * When omitted, all fields are always visible.
   */
  suggestedFields?: PersonalizationFieldKey[]
  /** UI language outside a diagram editor (the webapp's profile form); inside one the editor's locale is used. */
  locale?: Locale
}

const PersonalizationEditorBase = ({
  value,
  onChange,
  label,
  defaultOpen,
  suggestedFields,
}: Omit<Props, "locale">) => {
  const translate = useTranslate()
  const t = (key: string) => translate(`personalizationEditor.${key}`)
  const opt = (v: string) => optionLabel(translate, v)
  const [helpOpen, setHelpOpen] = useState(false)
  const [open, setOpen] = useState<boolean>(
    defaultOpen ?? !isPersonalizationSpecEmpty(value)
  )
  const [showAll, setShowAll] = useState(false)
  const spec = value ?? {}
  const presentation = spec.presentation ?? {}
  const modality = spec.modality ?? {}
  const speechOutputEnabled = (modality.outputModalities ?? []).includes(
    "speech"
  )
  const content = spec.content ?? {}
  const guiPresentation = spec.gui?.presentation ?? {}
  const guiContent = spec.gui?.content ?? {}
  const active = !isPersonalizationSpecEmpty(value)

  // Whether a "show all / recommended" toggle should appear.
  // Only when a non-trivial suggested subset is defined (not when all fields are recommended).
  const hasSuggestions =
    suggestedFields !== undefined &&
    suggestedFields.length < ALL_PERSONALIZATION_FIELDS.length

  /** True when the field already carries a user-set value (always show regardless of filtering). */
  const hasActiveValue = (key: PersonalizationFieldKey): boolean => {
    switch (key) {
      case "presentation.language":
        return !!presentation.language && presentation.language !== "original"
      case "presentation.conversationalTone":
        return (
          !!(presentation.conversationalTone ?? presentation.style) &&
          (presentation.conversationalTone ?? presentation.style) !== "original"
        )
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

  /**
   * Whether to render a given field control.
   * - No `suggestedFields` → always show.
   * - `showAll` mode → always show.
   * - Otherwise: show only if the field is in the suggested list, or it already has a value.
   */
  const isVisible = (key: PersonalizationFieldKey): boolean => {
    if (showAll || !suggestedFields) return true
    return suggestedFields.includes(key) || hasActiveValue(key)
  }

  // Section-level visibility: hide a section entirely when none of its fields would render.
  const section1Visible = (
    [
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
    ] as PersonalizationFieldKey[]
  ).some(isVisible)

  const interfaceVisible = (
    [
      "presentation.size",
      "presentation.font",
      "presentation.lineSpacing",
      "presentation.alignment",
      "presentation.contrast",
      "presentation.color",
    ] as PersonalizationFieldKey[]
  ).some(isVisible)

  const section2Visible = isVisible("content.adaptContentToUserProfile")
  const section3Visible = (
    [
      "modality.inputModalities",
      "modality.outputModalities",
      "modality.voiceGender",
      "modality.voiceSpeed",
    ] as PersonalizationFieldKey[]
  ).some(isVisible)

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
    for (const [field, value] of Object.entries(patch))
      recordGuiRuleChange(field, value !== undefined && value !== "original")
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
    for (const [field, value] of Object.entries(patch))
      recordGuiRuleChange(field, value === true)
  }

  return (
    <Wrapper>
      <ToggleButton
        type="button"
        active={active}
        onClick={() => setOpen((o) => !o)}
        title={t("toggleTitle")}
      >
        <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <span style={{ opacity: 0.9, fontSize: 18, lineHeight: 1 }}>✦</span>
          {label ?? t("defaultLabel")}
          {active && <Dot />}
        </span>
        <span style={{ opacity: 0.75, fontSize: 14 }}>{open ? "▾" : "▸"}</span>
      </ToggleButton>

      {open && (
        <div style={{ marginTop: 6 }}>
          <div style={{ display: "flex" }}>
            <InfoButton
              type="button"
              onClick={() => setHelpOpen(true)}
              title={t("helpButtonTitle")}
            >
              <span aria-hidden>ⓘ</span> {t("helpButton")}
            </InfoButton>
          </div>
          {helpOpen && (
            <PersonalizationHelp onClose={() => setHelpOpen(false)} />
          )}
          <TargetSection aria-label={t("agentAria")}>
            <TargetTitle>{t("agent")}</TargetTitle>
            {/* Section 1: language/style/complexity + interface styling */}
            {section1Visible && (
              <Section>
                <SectionTitle>{t("sections.presentation")}</SectionTitle>
                {isVisible("presentation.language") && (
                  <Row>
                    <RowLabel>{t("fields.language")}</RowLabel>
                    <Select
                      value={presentation.language ?? CONTENT_DEFAULT}
                      onChange={(e) =>
                        patchPresentation({
                          language: (e.target.value ||
                            undefined) as UserPresentationSpec["language"],
                        })
                      }
                    >
                      {LANGUAGE_OPTIONS.map((v) => (
                        <option key={v} value={v}>
                          {opt(v)}
                        </option>
                      ))}
                    </Select>
                  </Row>
                )}
                {isVisible("presentation.conversationalTone") && (
                  <Row>
                    <RowLabel>{t("fields.conversationalTone")}</RowLabel>
                    <Select
                      aria-label={t("fields.conversationalTone")}
                      title={t("fields.conversationalToneHelp")}
                      value={
                        presentation.conversationalTone ??
                        presentation.style ??
                        CONTENT_DEFAULT
                      }
                      onChange={(e) =>
                        patchPresentation({
                          conversationalTone: (e.target.value ||
                            undefined) as UserPresentationSpec["conversationalTone"],
                          style: undefined,
                        })
                      }
                    >
                      {PERSONALIZATION_OPTIONS.conversationalTone.map((v) => (
                        <option key={v} value={v}>
                          {opt(v)}
                        </option>
                      ))}
                    </Select>
                  </Row>
                )}
                {isVisible("presentation.explanationStyle") && (
                  <>
                    <Row>
                      <RowLabel>{t("fields.explanationStyle")}</RowLabel>
                      <Select
                        aria-label={t("fields.explanationStyle")}
                        title={t("fields.explanationStyleHelp")}
                        value={presentation.explanationStyle ?? CONTENT_DEFAULT}
                        onChange={(e) =>
                          patchPresentation({
                            explanationStyle: e.target
                              .value as UserPresentationSpec["explanationStyle"],
                          })
                        }
                      >
                        {PERSONALIZATION_OPTIONS.explanationStyle.map((v) => (
                          <option key={v} value={v}>
                            {opt(v)}
                          </option>
                        ))}
                      </Select>
                    </Row>
                  </>
                )}
                {isVisible("presentation.languageComplexity") && (
                  <Row>
                    <RowLabel>{t("fields.languageComplexity")}</RowLabel>
                    <Select
                      value={presentation.languageComplexity ?? CONTENT_DEFAULT}
                      onChange={(e) =>
                        patchPresentation({
                          languageComplexity: (e.target.value ||
                            undefined) as UserPresentationSpec["languageComplexity"],
                        })
                      }
                    >
                      {PERSONALIZATION_OPTIONS.languageComplexity.map((v) => (
                        <option key={v} value={v}>
                          {opt(v)}
                        </option>
                      ))}
                    </Select>
                  </Row>
                )}
                {isVisible("presentation.sentenceLength") && (
                  <Row>
                    <RowLabel>{t("fields.sentenceLength")}</RowLabel>
                    <Select
                      value={presentation.sentenceLength ?? CONTENT_DEFAULT}
                      onChange={(e) =>
                        patchPresentation({
                          sentenceLength: (e.target.value ||
                            undefined) as UserPresentationSpec["sentenceLength"],
                        })
                      }
                    >
                      {SENTENCE_LENGTH_OPTIONS.map((v) => (
                        <option key={v} value={v}>
                          {opt(v)}
                        </option>
                      ))}
                    </Select>
                  </Row>
                )}
                {isVisible("presentation.useAbbreviations") && (
                  <Row>
                    <RowLabel>{t("fields.useAbbreviations")}</RowLabel>
                    <input
                      type="checkbox"
                      checked={presentation.useAbbreviations ?? false}
                      onChange={(e) =>
                        patchPresentation({
                          useAbbreviations: e.target.checked || undefined,
                        })
                      }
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
            {section1Visible && (section2Visible || section3Visible) && (
              <DividerLine backgroundColor={BORDER} />
            )}

            {/* Section 2: adapt content flag */}
            {section2Visible && (
              <Section>
                <SectionTitle>{t("sections.content")}</SectionTitle>
                <CheckRow style={{ alignItems: "flex-start" }}>
                  <RowLabel style={{ whiteSpace: "normal" }}>
                    {t("fields.adaptContent")}
                  </RowLabel>
                  <input
                    type="checkbox"
                    checked={content.adaptContentToUserProfile ?? false}
                    onChange={(e) =>
                      patchContent({
                        adaptContentToUserProfile:
                          e.target.checked || undefined,
                      })
                    }
                  />
                </CheckRow>
                <div style={{ opacity: 0.6, fontSize: 12, marginTop: 2 }}>
                  {t("fields.adaptContentHint")}
                </div>
              </Section>
            )}
            {section2Visible && section3Visible && (
              <DividerLine backgroundColor={BORDER} />
            )}

            {/* Section 3: modality */}
            {section3Visible && (
              <Section>
                <SectionTitle>{t("sections.modality")}</SectionTitle>
                {isVisible("modality.inputModalities") && (
                  <CheckRow>
                    <RowLabel>{t("fields.input")}</RowLabel>
                    <CheckGroup>
                      <CheckLabel
                        disabled
                        title={t("modalities.textAlwaysEnabled")}
                      >
                        <input type="checkbox" checked readOnly disabled />
                        {t("modalities.text")}
                        <InfoMark title={t("modalities.textAlwaysEnabled")}>
                          ⓘ
                        </InfoMark>
                      </CheckLabel>
                      <CheckLabel>
                        <input
                          type="checkbox"
                          checked={(modality.inputModalities ?? []).includes(
                            "speech"
                          )}
                          onChange={(e) =>
                            patchModality({
                              inputModalities: speechModalities(
                                e.target.checked
                              ),
                            })
                          }
                        />
                        {t("modalities.speech")}
                      </CheckLabel>
                    </CheckGroup>
                  </CheckRow>
                )}
                {isVisible("modality.outputModalities") && (
                  <CheckRow>
                    <RowLabel>{t("fields.output")}</RowLabel>
                    <CheckGroup>
                      <CheckLabel
                        disabled
                        title={t("modalities.textAlwaysEnabled")}
                      >
                        <input type="checkbox" checked readOnly disabled />
                        {t("modalities.text")}
                        <InfoMark title={t("modalities.textAlwaysEnabled")}>
                          ⓘ
                        </InfoMark>
                      </CheckLabel>
                      <CheckLabel>
                        <input
                          type="checkbox"
                          checked={(modality.outputModalities ?? []).includes(
                            "speech"
                          )}
                          onChange={(e) =>
                            patchModality({
                              outputModalities: speechModalities(
                                e.target.checked
                              ),
                            })
                          }
                        />
                        {t("modalities.speech")}
                      </CheckLabel>
                    </CheckGroup>
                  </CheckRow>
                )}
                {isVisible("modality.voiceGender") && (
                  <Row style={{ opacity: speechOutputEnabled ? 1 : 0.45 }}>
                    <RowLabel>{t("fields.voiceGender")}</RowLabel>
                    <Select
                      disabled={!speechOutputEnabled}
                      title={
                        speechOutputEnabled
                          ? undefined
                          : t("fields.voiceGenderDisabled")
                      }
                      value={modality.voiceGender ?? ""}
                      onChange={(e) =>
                        patchModality({
                          voiceGender: (e.target.value ||
                            undefined) as UserModalitySpec["voiceGender"],
                        })
                      }
                    >
                      <option value="">{t("original")}</option>
                      {PERSONALIZATION_OPTIONS.voiceGender.map((g) => (
                        <option key={g} value={g}>
                          {opt(g)}
                        </option>
                      ))}
                    </Select>
                  </Row>
                )}
                {isVisible("modality.voiceSpeed") && (
                  <Row style={{ opacity: speechOutputEnabled ? 1 : 0.45 }}>
                    <RowLabel>{t("fields.voiceSpeed")}</RowLabel>
                    <Input
                      disabled={!speechOutputEnabled}
                      title={
                        speechOutputEnabled
                          ? undefined
                          : t("fields.voiceSpeedDisabled")
                      }
                      type="number"
                      placeholder={t("original")}
                      step="0.1"
                      value={modality.voiceSpeed ?? ""}
                      onChange={(e) =>
                        patchModality({
                          voiceSpeed: parseNumber(e.target.value),
                        })
                      }
                    />
                  </Row>
                )}
              </Section>
            )}

            {/* Show all / recommended toggle — only when a non-trivial filter is active */}
            {hasSuggestions && (
              <ShowAllToggle
                type="button"
                onClick={() => setShowAll((v) => !v)}
              >
                {showAll ? t("showRecommended") : t("showAll")}
              </ShowAllToggle>
            )}
          </TargetSection>
          <TargetSection aria-label={t("guiAria")}>
            <TargetTitle>{t("gui")}</TargetTitle>
            <Section>
              <SectionTitle>{t("sections.presentation")}</SectionTitle>
              <Row>
                <RowLabel>{t("fields.language")}</RowLabel>
                <Select
                  value={guiPresentation.language ?? "original"}
                  onChange={(event) =>
                    patchGuiPresentation({
                      language:
                        event.target.value === "original"
                          ? undefined
                          : (event.target
                              .value as UserGuiPresentationSpec["language"]),
                    })
                  }
                >
                  {LANGUAGE_OPTIONS.map((language) => (
                    <option key={language} value={language}>
                      {opt(language)}
                    </option>
                  ))}
                </Select>
              </Row>
              <Row>
                <RowLabel>{t("fields.textComplexity")}</RowLabel>
                <Select
                  value={guiPresentation.languageComplexity ?? "original"}
                  onChange={(event) =>
                    patchGuiPresentation({
                      languageComplexity:
                        event.target.value === "simple" ? "simple" : undefined,
                    })
                  }
                >
                  <option value="original">{t("original")}</option>
                  <option value="simple">{t("options.simpleText")}</option>
                </Select>
              </Row>
              <Row>
                <RowLabel>{t("fields.sentenceLength")}</RowLabel>
                <Select
                  value={guiPresentation.sentenceLength ?? "original"}
                  onChange={(event) =>
                    patchGuiPresentation({
                      sentenceLength:
                        event.target.value === "original"
                          ? undefined
                          : (event.target
                              .value as UserGuiPresentationSpec["sentenceLength"]),
                    })
                  }
                >
                  {SENTENCE_LENGTH_OPTIONS.map((length) => (
                    <option key={length} value={length}>
                      {opt(length)}
                    </option>
                  ))}
                </Select>
              </Row>
              <TextStyleFields
                presentation={guiPresentation}
                onChange={patchGuiPresentation}
              />
            </Section>
            <Section>
              <SectionTitle>{t("sections.content")}</SectionTitle>
              <CheckRow style={{ alignItems: "flex-start" }}>
                <RowLabel style={{ whiteSpace: "normal" }}>
                  {t("fields.adaptContent")}
                </RowLabel>
                <input
                  type="checkbox"
                  aria-label={t("fields.adaptContent")}
                  checked={guiContent.adaptContentToUserProfile ?? false}
                  onChange={(event) =>
                    patchGuiContent({
                      adaptContentToUserProfile:
                        event.target.checked || undefined,
                    })
                  }
                />
              </CheckRow>
              <CheckRow as="label" style={{ alignItems: "flex-start" }}>
                <RowLabel style={{ whiteSpace: "normal" }}>
                  {t("fields.summarizeLongContent")}
                </RowLabel>
                <input
                  type="checkbox"
                  checked={guiContent.summarizeLongContent ?? false}
                  onChange={(event) =>
                    patchGuiContent({
                      summarizeLongContent: event.target.checked || undefined,
                    })
                  }
                />
              </CheckRow>
            </Section>
            <Section>
              <SectionTitle>{t("sections.modality")}</SectionTitle>
              <CheckRow as="label">
                <RowLabel>{t("fields.readAloud")}</RowLabel>
                <input
                  type="checkbox"
                  checked={spec.gui?.modality?.readAloud ?? false}
                  onChange={(event) => {
                    onChange(
                      clean({
                        ...spec,
                        gui: {
                          ...spec.gui,
                          modality: {
                            readAloud: event.target.checked || undefined,
                          },
                        },
                      })
                    )
                    recordGuiRuleChange("readAloud", event.target.checked)
                  }}
                />
              </CheckRow>
            </Section>
          </TargetSection>
        </div>
      )}
    </Wrapper>
  )
}

export const PersonalizationEditor = ({ locale, ...props }: Props) => (
  <HostLocaleContext.Provider value={locale}>
    <PersonalizationEditorBase {...props} />
  </HostLocaleContext.Provider>
)
