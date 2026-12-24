import { useState } from "react"
import { Box, Button, FormControl, Select, MenuItem, InputLabel } from "@mui/material"
import { useReactiveEdge, useReactiveNode } from "@/hooks/useReactiveElement"
import { EdgeStyleEditor, Typography } from "@/components/ui"
import { useReactFlow, type Edge, type Node } from "@xyflow/react"
import { SwapHorizIcon } from "@/components/Icon"
import { useEdgePopOver } from "@/hooks"
import { PopoverProps } from "../types"
import { CustomEdgeProps } from "@/edges"
import { useTranslation } from "@/i18n"
import { flipEdge } from "@/utils/edgeUtils"
import { useDiagramStore } from "@/store/context"
import { useShallow } from "zustand/shallow"
import { LineageSourceLink, PresetField } from "@/components/inspectors/shared"
import { useComponentEdits } from "@/hooks/useComponentEdits"
import {
  COMPONENT_EDGE_STEREOTYPE_PRESETS,
  getCollaborationDirection,
  type CollaborationDirection,
  type InterfaceBinding,
} from "@/utils/agenticTokens"
import {
  bindingOf,
  bindingOwnership,
  canFlipDependency,
  componentInterfaceIds,
  flippedDependencyStereotype,
  isCapabilityDependency,
} from "@/utils/componentProfile"

const profileKey = (name: string) => `packages.ComponentDiagram.${name}`

/** develop `BindingFields`: bind a KNOWS/USES dependency to a required/provided interface pair. */
const BindingFields = ({
  edge,
  nodes,
  edges,
  onChange,
}: {
  edge: Edge
  nodes: Node[]
  edges: Edge[]
  onChange: (binding: InterfaceBinding | undefined) => void
}) => {
  const { t } = useTranslation()
  const binding = bindingOf(edge)
  const [required, setRequired] = useState(binding?.required ?? "")
  const [provided, setProvided] = useState(binding?.provided ?? "")
  const requiredIds = componentInterfaceIds(nodes, edges, edge.source, "required")
  const providedIds = componentInterfaceIds(nodes, edges, edge.target, "provided")
  const invalid = binding !== undefined && !bindingOwnership(nodes, edges, edge)
  const changed = required !== binding?.required || provided !== binding?.provided
  const nameOf = (id: string) => (nodes.find((n) => n.id === id)?.data?.name as string | undefined) || id
  const picker = (labelKey: string, value: string, ids: string[], select: (id: string) => void) => (
    <FormControl fullWidth size="small">
      <InputLabel id={`${edge.id}-${labelKey}`}>{t(profileKey(labelKey))}</InputLabel>
      <Select
        labelId={`${edge.id}-${labelKey}`}
        label={t(profileKey(labelKey))}
        value={ids.includes(value) ? value : ""}
        displayEmpty
        onChange={(e) => select(e.target.value)}
      >
        <MenuItem value="" disabled>
          {t(profileKey("ChooseInterface"))}
        </MenuItem>
        {ids.map((id) => (
          <MenuItem key={id} value={id}>
            {nameOf(id)}
          </MenuItem>
        ))}
      </Select>
    </FormControl>
  )
  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
      {binding === undefined && providedIds.length > 1 && (
        <Typography variant="body2">{t(profileKey("BindingRequired"))}</Typography>
      )}
      {invalid && <Typography variant="body2">{t(profileKey("BindingInvalid"))}</Typography>}
      {providedIds.length > 0 &&
        (!requiredIds.length ? (
          <Typography variant="body2">{t(profileKey("AddRequiredSocket"))}</Typography>
        ) : (
          <>
            {picker("RequiredInterface", required, requiredIds, setRequired)}
            {picker("ProvidedInterface", provided, providedIds, setProvided)}
            <Button
              variant="outlined"
              size="small"
              disabled={!changed || !requiredIds.includes(required) || !providedIds.includes(provided)}
              onClick={() => onChange({ required, provided })}
            >
              {t(profileKey("ApplyBinding"))}
            </Button>
          </>
        ))}
      {binding !== undefined && providedIds.length <= 1 && (
        <Button size="small" onClick={() => onChange(undefined)}>
          {t(profileKey("UseComponentDependency"))}
        </Button>
      )}
    </Box>
  )
}

export const ComponentEdgeEditPopover: React.FC<PopoverProps> = ({
  elementId,
}) => {
  const { t } = useTranslation()
  const { updateEdgeData } = useReactFlow()

  const edge = useReactiveEdge(elementId)
  const sourceNode = useReactiveNode(edge?.source)
  const targetNode = useReactiveNode(edge?.target)
  const { handleSwap } = useEdgePopOver(elementId)
  const { nodes, edges } = useDiagramStore(
    useShallow((state) => ({ nodes: state.nodes, edges: state.edges }))
  )
  const { changeRelationship } = useComponentEdits()

  if (!edge) {
    return null
  }
  const sourceName =
    (sourceNode?.data?.name as string) ?? t("common.source", "Source")
  const targetName =
    (targetNode?.data?.name as string) ?? t("common.target", "Target")

  const componentEdgeTypeOptions = [
    {
      value: "ComponentDependency",
      label: t("packages.ComponentDiagram.ComponentDependency", "Dependency"),
    },
    {
      value: "ComponentProvidedInterface",
      label: t(
        "packages.ComponentDiagram.ComponentInterfaceProvided",
        "Provided Interface"
      ),
    },
    {
      value: "ComponentRequiredInterface",
      label: t(
        "packages.ComponentDiagram.ComponentInterfaceRequired",
        "Required Interface"
      ),
    },
  ]

  const edgeData = edge.data as CustomEdgeProps | undefined
  // Quarter / three-quarter sockets are render variants of a required interface.
  const selectedEdgeType = edge.type?.startsWith("ComponentRequired")
    ? "ComponentRequiredInterface"
    : edge.type
  const isDependency = edge.type === "ComponentDependency"
  const isCapability = isDependency && isCapabilityDependency(edge)
  const collaborationDirection = isDependency
    ? getCollaborationDirection({
        stereotype: edgeData?.stereotype,
        collaborationDirection: edgeData?.collaborationDirection,
      })
    : undefined
  const change = (data: Record<string, unknown>) => changeRelationship(elementId, { data })
  // develop: SUPERVISES and SUBMITS swap with the direction; capabilities and reciprocal collaborations keep theirs.
  const flip = isDependency
    ? canFlipDependency(edge) &&
      (() => {
        const { source, target, sourceHandle, targetHandle, data } = flipEdge(edge)
        changeRelationship(elementId, {
          source,
          target,
          sourceHandle,
          targetHandle,
          data: {
            ...data,
            // Named even when undefined: changeRelationship merges into the old data.
            sourcePort: data?.sourcePort,
            targetPort: data?.targetPort,
            stereotype: flippedDependencyStereotype(edgeData?.stereotype),
          },
        })
      })
    : handleSwap

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
      <EdgeStyleEditor
        edgeData={edgeData}
        handleDataFieldUpdate={(key, value) =>
          updateEdgeData(elementId, { ...edge.data, [key]: value })
        }
        label={t("popup.association", "Association")}
        sideElements={[
          flip && (
            <Box key="swap" sx={{ display: "flex", justifyContent: "flex-end" }}>
              <SwapHorizIcon
                style={{ cursor: "pointer" }}
                aria-label={t(profileKey("FlipDependency"), "Reverse dependency")}
                onClick={flip}
              />
            </Box>
          ),
        ]}
      />

      <FormControl fullWidth size="small">
        <InputLabel id="edge-type-label">
          {t("common.edgeType", "Edge Type")}
        </InputLabel>
        <Select
          labelId="edge-type-label"
          id="edge-type-select"
          value={selectedEdgeType}
          label={t("common.edgeType", "Edge Type")}
          onChange={(e) => changeRelationship(elementId, { type: e.target.value })}
        >
          {componentEdgeTypeOptions.map((option) => (
            <MenuItem key={option.value} value={option.value}>
              {option.label}
            </MenuItem>
          ))}
        </Select>
      </FormControl>

      {isDependency && (
        <PresetField
          label={t("popup.stereotype", "Stereotype")}
          value={edgeData?.stereotype}
          onChange={(stereotype) => change({ stereotype })}
          commitOnBlur
          presets={COMPONENT_EDGE_STEREOTYPE_PRESETS}
          placeholder={t(
            "packages.ComponentDiagram.ComponentDependencyStereotypePlaceholder",
            "e.g. knows, uses, submits"
          )}
        />
      )}

      {isCapability && (
        <BindingFields
          key={JSON.stringify([elementId, edgeData?.interfaceBinding])}
          edge={edge}
          nodes={nodes}
          edges={edges}
          onChange={(interfaceBinding) => change({ interfaceBinding })}
        />
      )}

      {collaborationDirection && (
        <FormControl fullWidth size="small">
          <InputLabel id={`${elementId}-direction`}>
            {t(profileKey("CollaborationDirection"))}
          </InputLabel>
          <Select
            labelId={`${elementId}-direction`}
            label={t(profileKey("CollaborationDirection"))}
            value={collaborationDirection}
            onChange={(e) =>
              change({ collaborationDirection: e.target.value as CollaborationDirection })
            }
          >
            <MenuItem value="directed">{t(profileKey("DirectedCollaboration"))}</MenuItem>
            <MenuItem value="reciprocal">{t(profileKey("ReciprocalCollaboration"))}</MenuItem>
          </Select>
        </FormControl>
      )}

      <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
        {sourceName} → {targetName}
      </Typography>
      <LineageSourceLink elementId={elementId} />
    </Box>
  )
}
