import { useState } from "react"
import {
  Box,
  Button,
  FormControl,
  Select,
  MenuItem,
  InputLabel,
} from "@mui/material"
import { useReactiveEdge, useReactiveNode } from "@/hooks/useReactiveElement"
import { EdgeStyleEditor, Typography } from "@/components/ui"
import { useReactFlow } from "@xyflow/react"
import { SwapHorizIcon } from "@/components/Icon"
import { useEdgePopOver } from "@/hooks"
import { PopoverProps } from "../types"
import { CustomEdgeProps } from "@/edges"
import { useTranslation } from "@/i18n"
import { useDiagramStore } from "@/store/context"
import { LineageSourceLink, PresetField } from "@/components/inspectors/shared"
import {
  COMPONENT_EDGE_STEREOTYPE_PRESETS,
  getCollaborationDirection,
  getComponentAgentRole,
  getComponentEdgeKind,
  isValidComponentRoleEdge,
  type CollaborationDirection,
  type InterfaceBinding,
} from "@/utils/componentTokens"
import type { Edge, Node } from "@xyflow/react"

const REQUIRED_TYPES = new Set([
  "ComponentRequiredInterface",
  "ComponentRequiredQuarterInterface",
  "ComponentRequiredThreeQuarterInterface",
])

/** The interfaces `componentId` requires (or provides) through its ownership links. */
const ownedInterfaces = (
  edges: Edge[],
  nodes: Node[],
  componentId: string,
  side: "required" | "provided"
): Node[] => {
  const ids = new Set(
    edges
      .filter(
        (e) =>
          e.source === componentId &&
          (side === "required"
            ? REQUIRED_TYPES.has(e.type ?? "")
            : e.type === "ComponentProvidedInterface")
      )
      .map((e) => e.target)
  )
  return nodes.filter((n) => ids.has(n.id) && n.type === "componentInterface")
}

/**
 * The interface pair a `knows` / `uses` dependency is bound through: one the
 * source component requires and one the target provides (BESSER's
 * `interfaceBinding`). Without a pair the dependency stays a plain component
 * dependency.
 */
const BindingFields: React.FC<{
  edge: Edge
  binding?: InterfaceBinding
  change: (binding: InterfaceBinding | undefined) => void
}> = ({ edge, binding, change }) => {
  const { t } = useTranslation()
  const nodes = useDiagramStore((state) => state.nodes)
  const edges = useDiagramStore((state) => state.edges)
  const [required, setRequired] = useState(binding?.required ?? "")
  const [provided, setProvided] = useState(binding?.provided ?? "")
  const k = (name: string, fallback: string) =>
    t(`packages.ComponentDiagram.${name}`, fallback)
  const requiredNodes = ownedInterfaces(edges, nodes, edge.source, "required")
  const providedNodes = ownedInterfaces(edges, nodes, edge.target, "provided")
  const has = (list: Node[], id: string) => list.some((n) => n.id === id)
  const invalid =
    binding !== undefined &&
    (!has(requiredNodes, binding.required) ||
      !has(providedNodes, binding.provided))
  const changed =
    required !== binding?.required || provided !== binding?.provided
  const picker = (
    label: string,
    value: string,
    list: Node[],
    select: (id: string) => void
  ) => (
    <FormControl fullWidth size="small">
      <InputLabel>{label}</InputLabel>
      <Select
        label={label}
        value={has(list, value) ? value : ""}
        onChange={(e) => select(String(e.target.value))}
      >
        <MenuItem value="" disabled>
          {k("ChooseInterface", "Choose an interface")}
        </MenuItem>
        {list.map((n) => (
          <MenuItem key={n.id} value={n.id}>
            {String(n.data?.name || n.id)}
          </MenuItem>
        ))}
      </Select>
    </FormControl>
  )
  const note = (text: string) => (
    <Typography variant="body2" color="text.secondary">
      {text}
    </Typography>
  )
  if (providedNodes.length === 0 && binding === undefined) return null
  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
      {binding === undefined &&
        providedNodes.length > 1 &&
        note(
          k(
            "BindingRequired",
            "This provider has multiple interfaces. Choose the required and provided interfaces."
          )
        )}
      {invalid &&
        note(
          k(
            "BindingInvalid",
            "The saved binding does not match the interfaces required or provided by these components."
          )
        )}
      {providedNodes.length > 0 &&
        (requiredNodes.length === 0 ? (
          note(
            k(
              "AddRequiredSocket",
              "Add a required interface to the source component to bind this dependency."
            )
          )
        ) : (
          <>
            {picker(
              k("RequiredInterface", "Required interface"),
              required,
              requiredNodes,
              setRequired
            )}
            {picker(
              k("ProvidedInterface", "Provided interface"),
              provided,
              providedNodes,
              setProvided
            )}
            <Button
              size="small"
              variant="outlined"
              disabled={
                !changed ||
                !has(requiredNodes, required) ||
                !has(providedNodes, provided)
              }
              onClick={() => change({ required, provided })}
            >
              {k("ApplyBinding", "Apply binding")}
            </Button>
          </>
        ))}
      {binding !== undefined && (
        <Button size="small" variant="text" onClick={() => change(undefined)}>
          {k("UseComponentDependency", "Use component dependency")}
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
  const { handleEdgeTypeChange, handleSwap } = useEdgePopOver(elementId)
  const setEdges = useDiagramStore((state) => state.setEdges)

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
  const patchData = (patch: Partial<CustomEdgeProps>) =>
    setEdges((edges) =>
      edges.map((e) => {
        if (e.id !== elementId) return e
        const data = { ...e.data, ...patch } as Record<string, unknown>
        for (const [key, value] of Object.entries(patch))
          if (value === undefined) delete data[key]
        return { ...e, data }
      })
    )
  const kind =
    edge.type === "ComponentDependency"
      ? getComponentEdgeKind(edgeData?.stereotype)
      : undefined
  const roleOf = (node: typeof sourceNode) =>
    getComponentAgentRole(node?.data?.stereotype as string | undefined)
  const rolesFit = isValidComponentRoleEdge(
    kind,
    roleOf(sourceNode),
    roleOf(targetNode),
    edge.source !== edge.target
  )
  const collaborationDirection = edgeData
    ? getCollaborationDirection({
        stereotype: edgeData.stereotype,
        collaborationDirection: edgeData.collaborationDirection,
      })
    : undefined
  // Quarter / three-quarter sockets are render variants of a required interface.
  const selectedEdgeType = edge.type?.startsWith("ComponentRequired")
    ? "ComponentRequiredInterface"
    : edge.type

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
      <EdgeStyleEditor
        edgeData={edgeData}
        handleDataFieldUpdate={(key, value) =>
          updateEdgeData(elementId, { ...edge.data, [key]: value })
        }
        label={t("popup.association", "Association")}
        sideElements={[
          handleSwap && (
            <Box
              key="swap"
              sx={{ display: "flex", justifyContent: "flex-end" }}
            >
              <SwapHorizIcon
                style={{ cursor: "pointer" }}
                onClick={handleSwap}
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
          onChange={(e) => handleEdgeTypeChange(e.target.value)}
        >
          {componentEdgeTypeOptions.map((option) => (
            <MenuItem key={option.value} value={option.value}>
              {option.label}
            </MenuItem>
          ))}
        </Select>
      </FormControl>

      {edge.type === "ComponentDependency" && (
        <PresetField
          label={t("popup.stereotype", "Stereotype")}
          value={edgeData?.stereotype}
          onChange={(stereotype) => {
            const nextKind = getComponentEdgeKind(stereotype)
            // A binding belongs to a knows / uses dependency, a direction to a collaboration.
            patchData({
              stereotype,
              ...(nextKind !== "knows" &&
                nextKind !== "uses" && { interfaceBinding: undefined }),
              ...(nextKind !== "collaborates" && {
                collaborationDirection: undefined,
              }),
            })
          }}
          presets={COMPONENT_EDGE_STEREOTYPE_PRESETS}
          placeholder={t(
            "packages.ComponentDiagram.ComponentDependencyStereotypePlaceholder",
            "e.g. knows, uses, supervises"
          )}
        />
      )}
      {kind && !rolesFit && (
        <Typography variant="body2" color="error">
          {t(
            "packages.ComponentDiagram.RoleMismatch",
            "The roles of these components do not allow this relationship."
          )}
        </Typography>
      )}
      {(kind === "knows" || kind === "uses") && (
        <BindingFields
          key={JSON.stringify([elementId, edgeData?.interfaceBinding])}
          edge={edge}
          binding={edgeData?.interfaceBinding}
          change={(interfaceBinding) => patchData({ interfaceBinding })}
        />
      )}
      {collaborationDirection && (
        <FormControl fullWidth size="small">
          <InputLabel id="collaboration-direction-label">
            {t(
              "packages.ComponentDiagram.CollaborationDirection",
              "Collaboration direction"
            )}
          </InputLabel>
          <Select
            labelId="collaboration-direction-label"
            label={t(
              "packages.ComponentDiagram.CollaborationDirection",
              "Collaboration direction"
            )}
            value={collaborationDirection}
            onChange={(e) =>
              patchData({
                collaborationDirection: e.target
                  .value as CollaborationDirection,
              })
            }
          >
            <MenuItem value="directed">
              {t("packages.ComponentDiagram.DirectedCollaboration", "Directed")}
            </MenuItem>
            <MenuItem value="reciprocal">
              {t(
                "packages.ComponentDiagram.ReciprocalCollaboration",
                "Reciprocal"
              )}
            </MenuItem>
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
