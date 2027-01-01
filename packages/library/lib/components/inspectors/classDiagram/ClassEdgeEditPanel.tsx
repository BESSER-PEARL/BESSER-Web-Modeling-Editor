import {
  Autocomplete,
  Box,
  Checkbox,
  IconButton,
  MenuItem,
  Select,
  Stack,
  TextField as MuiTextField,
  Tooltip,
} from "@mui/material"
import React, { useState } from "react"
import { useShallow } from "zustand/shallow"
import { useDiagramStore } from "@/store/context"
import { useSettingsStore } from "@/store/settingsStore"
import { DividerLine, EdgeStyleEditor, Typography } from "@/components/ui"
import { CustomEdgeProps } from "@/edges/EdgeProps"
import { PopoverProps } from "@/components/popovers/types"
import { SwapHorizIcon } from "@/components/Icon"
import {
  COMMON_MULTIPLICITIES,
  erCardinalityToUML,
  multiplicityWords,
  toERCardinality,
} from "@/utils/multiplicity"
import { InspectorSectionHeader, NameHint, useNameDraft } from "../_shared"
import { useTranslation } from "@/i18n"
import { flipEdge } from "@/utils/edgeUtils"
import {
  AssociationEnd,
  applyAssociationTypeChange,
  applyNavigabilityToggle,
  canToggleNavigability,
  normalizeAssociationType,
  normalizeEdgeNavigability,
  resolveAssociationNavigability,
  supportsNavigability,
} from "@/utils/uml-association-navigability"

/**
 * ClassEdgeEditPanel — single inspector body bound to all nine
 * v4 ClassDiagram edge types.
 *
 * Source-of-truth port: `v3 source: uml-class-association-update.tsx`.
 *
 * Fields:
 *
 *   - `name` text field (hidden for `ClassInheritance` / `ClassRealization`,
 *     mirroring v3 which only showed `name` for non-inheritance edges).
 *   - flip action — swaps source/target/handle pairs in the store.
 *   - association-type Select with the v3 7-entry dropdown (Bi /
 *     Uni / Aggregation / Composition / Inheritance / Realization /
 *     Dependency). v3's source comments out four of these; the new
 *     library exposes all seven plus the OCL link +
 *     LinkRel for completeness when authoring those types.
 *   - per-end multiplicity textfield with v3 placeholder `'1..1'`,
 *     swapping to `'(1,1) or 1..1'` when `classNotation === 'ER'`.
 *   - per-end role textfield.
 *   - per-end "navigable" checkbox for Association / Composition /
 *     Aggregation (v3 smart-generator parity). A type change or a toggle
 *     writes the type and both `sourceNavigable` / `targetNavigable`
 *     flags in ONE store update, so it is a single undo step and the
 *     rules (at least one navigable end; a composition's part end is
 *     always navigable) are never broken in between.
 *   - color editor (`strokeColor`, `textColor`) via `EdgeStyleEditor`,
 *     mirroring the v3 `<StylePane lineColor textColor>`.
 *
 * Registered for:
 *   ClassInheritance, ClassRealization, ClassComposition,
 *   ClassAggregation, ClassUnidirectional, ClassBidirectional,
 *   ClassDependency, ClassOCLLink, ClassLinkRel.
 */

// `ClassOCLLink` and `ClassLinkRel` are no longer manual
// picks — they're auto-detected by `useConnect` based on the endpoint
// node types. The user can't change a regular association into one of
// them, and a constraint-attached link can't accidentally be turned
// into something else. The current edge keeps its type; the dropdown
// just doesn't expose those two options.
// v3 BESSER parity: the editor only exposes the four edge kinds that
// have a BUML metamodel equivalent — bi / uni association, composition,
// and inheritance. Aggregation, Realization, and Dependency are masked
// from the picker (legacy fixtures still render correctly via
// ``edgeUtils.ts``; users just can't author new ones).
// A plain association is always `ClassBidirectional`; one-way navigation
// is expressed with the per-end "navigable" checkboxes, so the legacy
// `ClassUnidirectional` is no longer offered (it is shown as Association).
const EDGE_TYPE_OPTIONS = [
  {
    value: "ClassBidirectional",
    key: "packages.ClassDiagram.ClassBidirectional",
    label: "Association",
  },
  {
    value: "ClassComposition",
    key: "packages.ClassDiagram.ClassComposition",
    label: "Composition",
  },
  {
    value: "ClassInheritance",
    key: "packages.ClassDiagram.ClassInheritance",
    label: "Generalization",
  },
] as const

const NON_DIRECTIONAL_TYPES = new Set([
  "ClassInheritance",
  "ClassRealization",
])

/**
 * Whether a multiplicity is one the backend accepts: `N`, `*`, `N..M`,
 * `N..*` (min <= max), or the ER form `(min,max)` with max `N` / `*`.
 * Empty means "unset" and is valid.
 */
const isValidMultiplicity = (raw: string | null | undefined): boolean => {
  const value = erCardinalityToUML(raw ?? "").trim()
  if (!value) return true
  const match = value.match(/^(\d+|\*)(?:\.\.(\d+|\*))?$/)
  if (!match) return false
  const [, min, max] = match
  if (max === undefined || max === "*") return true
  return min !== "*" && Number(min) <= Number(max)
}

const WORDS: Record<NonNullable<ReturnType<typeof multiplicityWords>>["key"], string> = {
  any: "any number",
  exactly: "exactly {{min}}",
  optional: "0 or 1",
  atLeast: "{{min}} or more",
  between: "{{min}} to {{max}}",
}

interface MultiplicityFieldProps {
  value: string
  onChange: (value: string) => void
  onBlur: (value: string) => void
  /** Shown instead of the words while the text is no multiplicity. */
  errorText: string
  placeholder: string
  testId: string
  /** The form shown beside the words in the list. */
  notation: "UML" | "ER"
  autoFocus?: boolean
}

/**
 * The multiplicity of one end: a text field, as before, with the usual
 * multiplicities to pick in words ("any number" beside `0..*`). Under the
 * field, the words for what it holds.
 */
const MultiplicityField: React.FC<MultiplicityFieldProps> = ({
  value,
  onChange,
  onBlur,
  errorText,
  placeholder,
  testId,
  notation,
  autoFocus,
}) => {
  const { t } = useTranslation()
  const wordsOf = (multiplicity: string): string => {
    const words = multiplicityWords(multiplicity)
    return words
      ? t(`popup.multiplicityWords.${words.key}`, WORDS[words.key], {
          min: words.min,
          max: words.max,
        })
      : ""
  }
  const invalid = !isValidMultiplicity(value)

  return (
    <Autocomplete
      freeSolo
      disableClearable
      fullWidth
      size="small"
      options={COMMON_MULTIPLICITIES}
      filterOptions={(all) => all}
      value={value}
      inputValue={value}
      onInputChange={(_, next, reason) => {
        if (reason === "input" || reason === "clear") onChange(next)
      }}
      onChange={(_, picked, reason) => {
        if (reason === "selectOption") onChange(picked)
      }}
      slotProps={{
        popper: { className: "besser-inspector-portal bp-type-suggestions" },
        listbox: { "aria-label": t("popup.multiplicity", "Multiplicity") },
      }}
      renderOption={({ key, ...optionProps }, multiplicity) => (
        <li key={key} {...optionProps}>
          <span>{wordsOf(multiplicity)}</span>
          <span className="bp-type-suggestions__type bp-type-suggestions__kind">
            {notation === "ER" ? toERCardinality(multiplicity) : multiplicity}
          </span>
        </li>
      )}
      renderInput={(params) => (
        <MuiTextField
          {...params}
          size="small"
          variant="outlined"
          fullWidth
          autoFocus={autoFocus}
          placeholder={placeholder}
          error={invalid}
          helperText={invalid ? errorText : wordsOf(value) || undefined}
          inputProps={{
            ...params.inputProps,
            "data-testid": testId,
            "aria-label": t("popup.multiplicity", "Multiplicity"),
            onBlur: (event: React.FocusEvent<HTMLInputElement>) => {
              ;(params.inputProps.onBlur as React.FocusEventHandler<HTMLInputElement> | undefined)?.(event)
              onBlur(event.target.value)
            },
          }}
        />
      )}
    />
  )
}

/** The name of an association or of one of its ends: generated code uses it, so it is kept as an identifier. */
const EdgeNameField: React.FC<
  Pick<React.ComponentProps<typeof MuiTextField>, "label" | "helperText"> & {
    value: string
    onChange: (name: string) => void
    /** For a field whose label stands beside it. */
    ariaLabel?: string
  }
> = ({ value, onChange, ariaLabel, ...field }) => {
  const { typed, onChange: onType, ...draft } = useNameDraft(value, onChange)
  return (
    <Box sx={{ width: "100%" }}>
      <MuiTextField
        size="small"
        variant="outlined"
        fullWidth
        {...field}
        {...draft}
        inputProps={{ "aria-label": ariaLabel }}
        onChange={(e) => onType(e.target.value)}
      />
      <NameHint typed={typed} />
    </Box>
  )
}

export const ClassEdgeEditPanel: React.FC<PopoverProps> = ({ elementId }) => {
  const { nodes, edges, setEdges } = useDiagramStore(
    useShallow((state) => ({
      nodes: state.nodes,
      edges: state.edges,
      setEdges: state.setEdges,
    }))
  )
  const classNotation = useSettingsStore((s) => s.classNotation)
  const showAssociationNames = useSettingsStore((s) => s.showAssociationNames)
  const { t } = useTranslation()
  // Invalid multiplicity text stays here (shown with its error) and never
  // reaches the model, so the canvas keeps the last valid value.
  const [multiplicityDrafts, setMultiplicityDrafts] = useState<
    Record<string, string>
  >({})

  const edge = edges.find((e) => e.id === elementId)
  if (!edge) return null

  const data = (edge.data ?? {}) as CustomEdgeProps & {
    name?: string
    sourceMultiplicity?: string | null
    targetMultiplicity?: string | null
    sourceRole?: string | null
    targetRole?: string | null
  }

  const isInheritance = NON_DIRECTIONAL_TYPES.has(edge.type as string)

  // Resolve the source/target node names so the inspector section
  // headers carry the same orientation cue v3 provided.
  const sourceNode = nodes.find((n) => n.id === edge.source)
  const targetNode = nodes.find((n) => n.id === edge.target)
  const sourceName =
    (sourceNode?.data as { name?: string } | undefined)?.name ||
    t("common.source", "Source")
  const targetName =
    (targetNode?.data as { name?: string } | undefined)?.name ||
    t("common.target", "Target")

  // Mirror the v3 ER hint: storage is always UML, but ER users get a
  // hint that `(1,N)` syntax is also accepted on input.
  const multiplicityPlaceholder =
    classNotation === "ER"
      ? t("popup.class.erMultiplicityPlaceholder", "(1,1) or 1..1")
      : "1..1"

  const multiplicityError =
    classNotation === "ER"
      ? t(
          "popup.multiplicityInvalidER",
          "Use (min,max), e.g. (0,1), (1,N) — or 1, 0..1, 1..*"
        )
      : t("popup.multiplicityInvalid", "Use e.g. 1, 0..1, *, 1..* or 2..5")

  const updateData = (patch: Partial<CustomEdgeProps & { name?: string }>) => {
    setEdges((all) =>
      all.map((e) =>
        e.id === elementId ? { ...e, data: { ...e.data, ...patch } } : e
      )
    )
  }

  type MultiplicityKey = "sourceMultiplicity" | "targetMultiplicity"
  const draftKey = (key: MultiplicityKey) => `${elementId}:${key}`
  const multiplicityValue = (key: MultiplicityKey): string =>
    multiplicityDrafts[draftKey(key)] ?? data[key] ?? ""
  const setMultiplicityDraft = (key: MultiplicityKey, value?: string) =>
    setMultiplicityDrafts((drafts) => {
      const next = { ...drafts }
      if (value === undefined) delete next[draftKey(key)]
      else next[draftKey(key)] = value
      return next
    })
  const onMultiplicityChange = (key: MultiplicityKey, value: string) => {
    if (isValidMultiplicity(value)) {
      setMultiplicityDraft(key)
      updateData({ [key]: value, multiplicitiesAsDrawn: undefined })
    } else {
      setMultiplicityDraft(key, value)
    }
  }
  const onMultiplicityBlur = (key: MultiplicityKey, value: string) => {
    if (isValidMultiplicity(value)) updateData({ [key]: erCardinalityToUML(value) })
  }

  // The heading names the edge's own kind (develop: "Generalization", …).
  const edgeTypeKey = normalizeAssociationType(edge.type) ?? edge.type ?? ""
  const edgeTypeLabel = t(
    `packages.ClassDiagram.${edgeTypeKey}`,
    EDGE_TYPE_OPTIONS.find((o) => o.value === edgeTypeKey)?.label ??
      t("popup.association", "Association")
  )

  const handleEdgeTypeChange = (newType: string) => {
    setEdges((all) =>
      all.map((e) =>
        e.id === elementId ? applyAssociationTypeChange(e, newType) : e
      )
    )
  }

  const showsNavigability = supportsNavigability(edge.type)
  const navigability = resolveAssociationNavigability(edge)

  // Disabled checkboxes don't show their tooltip in most browsers, so the
  // explanation lives on the always-hoverable label as well.
  const navigableInfoText = (end: AssociationEnd): string => {
    if (edge.type === "ClassComposition" && end === "source") {
      return t(
        "popup.navigableCompositionHint",
        "The composite can always navigate to its parts"
      )
    }
    if (!canToggleNavigability(edge, end)) {
      return t(
        "popup.navigableDisabledHint",
        "At least one end of an association must be navigable"
      )
    }
    return t("popup.navigableInfo", "At least one end must be navigable")
  }

  const handleToggleNavigable = (end: AssociationEnd, checked: boolean) => {
    setEdges((all) =>
      all.map((e) =>
        e.id === elementId ? applyNavigabilityToggle(e, end, checked) : e
      )
    )
  }

  const renderNavigableRow = (end: AssociationEnd) => (
    <Stack direction="row" spacing={0.5} alignItems="center">
      <Tooltip title={navigableInfoText(end)}>
        <Typography variant="caption" sx={{ minWidth: 70, cursor: "help" }}>
          {t("popup.navigable", "Navigable")}
        </Typography>
      </Tooltip>
      <Checkbox
        size="small"
        checked={navigability[end]}
        disabled={!canToggleNavigability(edge, end)}
        onChange={(e) => handleToggleNavigable(end, e.target.checked)}
        inputProps={{
          "aria-label": `${
            end === "source"
              ? t("common.source", "Source")
              : t("common.target", "Target")
          } ${t("popup.navigable", "Navigable")}`,
        }}
        data-testid={`${end}-navigable`}
      />
    </Stack>
  )

  const handleSwap = () => {
    setEdges((all) =>
      all.map((e) => {
        if (e.id !== elementId) return e
        // Each end's multiplicity, role and navigability belong to the
        // class at that end, so they swap together with the endpoints.
        // Normalizing first makes implicit (legacy) flags explicit.
        const swapped = flipEdge(normalizeEdgeNavigability(e), [
          ["sourceMultiplicity", "targetMultiplicity"],
          ["sourceRole", "targetRole"],
          ["sourceNavigable", "targetNavigable"],
        ])
        const drawnFrom = e.data?.multiplicitiesAsDrawn
        if (drawnFrom) {
          swapped.data!.multiplicitiesAsDrawn = drawnFrom === "source" ? "target" : "source"
        }
        // The swapped flags may break a rule (a composition's part end).
        return normalizeEdgeNavigability(swapped)
      })
    )
  }

  const handleStyleFieldUpdate = (
    key: "strokeColor" | "textColor",
    value: string
  ) => {
    updateData({ [key]: value })
  }

  // develop opened its plain `DefaultRelationshipPopup` (colours only) for
  // OCL links and association-class links — no name, type, ends or flip.
  if (edge.type === "ClassOCLLink" || edge.type === "ClassLinkRel") {
    return (
      <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
        <EdgeStyleEditor
          edgeData={data}
          handleDataFieldUpdate={handleStyleFieldUpdate}
          label={t("popup.relationship", "Relationship")}
        />
      </Box>
    )
  }

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
      {/* Color editor + flip action — matches v3 layout */}
      <EdgeStyleEditor
        edgeData={data}
        handleDataFieldUpdate={handleStyleFieldUpdate}
        label={edgeTypeLabel}
        sideElements={[
          <Tooltip
            key="flip"
            title={t("common.flipSourceTarget", "Flip source / target")}
          >
            <IconButton size="small" onClick={handleSwap}>
              <SwapHorizIcon />
            </IconButton>
          </Tooltip>,
        ]}
      />

      <DividerLine width="100%" />

      {/* v3 hides the name field for inheritance / realization */}
      {!isInheritance && (
        <EdgeNameField
          key={elementId}
          label={t("popup.associationNamePlaceholder", "Association name")}
          value={data.name ?? ""}
          onChange={(name) => updateData({ name })}
          helperText={
            showAssociationNames
              ? undefined
              : t(
                  "popup.associationNameHiddenHint",
                  "Hidden on the canvas. Turn on “Show Association Names” in Settings."
                )
          }
        />
      )}

      <Select
        size="small"
        value={normalizeAssociationType(edge.type) ?? "ClassBidirectional"}
        onChange={(e) => handleEdgeTypeChange(String(e.target.value))}
      >
        {EDGE_TYPE_OPTIONS.map((option) => (
          <MenuItem key={option.value} value={option.value}>
            {t(option.key, option.label)}
          </MenuItem>
        ))}
        {/* Legacy kinds (aggregation, realization, dependency) are not
            authorable any more but must still show in the picker when
            an edge already carries one. */}
        {!EDGE_TYPE_OPTIONS.some(
          (o) => o.value === normalizeAssociationType(edge.type)
        ) &&
          edge.type && (
            <MenuItem value={edge.type}>
              {t(`packages.ClassDiagram.${edge.type}`, edge.type)}
            </MenuItem>
          )}
      </Select>

      {!isInheritance && (
        <>
          <DividerLine width="100%" />
          {/* Shared section header; #6: caption col 80 → 70. */}
          <InspectorSectionHeader>{sourceName}</InspectorSectionHeader>
          <Stack direction="row" spacing={0.5} alignItems="center">
            <Typography variant="caption" sx={{ minWidth: 70 }}>
              {t("popup.multiplicity", "Multiplicity")}
            </Typography>
            <MultiplicityField
              autoFocus
              testId="source-multiplicity"
              notation={classNotation}
              placeholder={multiplicityPlaceholder}
              errorText={multiplicityError}
              value={multiplicityValue("sourceMultiplicity")}
              onChange={(value) => onMultiplicityChange("sourceMultiplicity", value)}
              onBlur={(value) => onMultiplicityBlur("sourceMultiplicity", value)}
            />
          </Stack>
          <Stack direction="row" spacing={0.5} alignItems="center">
            <Typography variant="caption" sx={{ minWidth: 70 }}>
              {t("popup.role", "Role")}
            </Typography>
            <EdgeNameField
              key={elementId}
              ariaLabel={`${t("popup.role", "Role")}: ${sourceName}`}
              value={data.sourceRole ?? ""}
              onChange={(sourceRole) => updateData({ sourceRole })}
            />
          </Stack>
          {showsNavigability && renderNavigableRow("source")}

          <DividerLine width="100%" />
          <InspectorSectionHeader>{targetName}</InspectorSectionHeader>
          <Stack direction="row" spacing={0.5} alignItems="center">
            <Typography variant="caption" sx={{ minWidth: 70 }}>
              {t("popup.multiplicity", "Multiplicity")}
            </Typography>
            <MultiplicityField
              testId="target-multiplicity"
              notation={classNotation}
              placeholder={multiplicityPlaceholder}
              errorText={multiplicityError}
              value={multiplicityValue("targetMultiplicity")}
              onChange={(value) => onMultiplicityChange("targetMultiplicity", value)}
              onBlur={(value) => onMultiplicityBlur("targetMultiplicity", value)}
            />
          </Stack>
          <Stack direction="row" spacing={0.5} alignItems="center">
            <Typography variant="caption" sx={{ minWidth: 70 }}>
              {t("popup.role", "Role")}
            </Typography>
            <EdgeNameField
              key={elementId}
              ariaLabel={`${t("popup.role", "Role")}: ${targetName}`}
              value={data.targetRole ?? ""}
              onChange={(targetRole) => updateData({ targetRole })}
            />
          </Stack>
          {showsNavigability && renderNavigableRow("target")}
        </>
      )}
    </Box>
  )
}
