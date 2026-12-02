import { useState } from "react"
import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Typography,
} from "@mui/material"
import { ComponentNodeProps } from "@/types"
import { DefaultNodeEditPopover } from "../DefaultNodeEditPopover"
import { PopoverProps } from "../types"
import { useDiagramStore } from "@/store"
import { useShallow } from "zustand/shallow"
import { HeaderSwitchElement } from "@/components"
import { ElementPickerField, PresetField } from "@/components/inspectors/shared"
import { COMPONENT_STEREOTYPE_PRESETS } from "@/utils/agenticTokens"
import { DEFAULT_COMPONENT_STEREOTYPE } from "@/nodes/componentDiagram/stereotypeDefaults"
import { useTranslation } from "@/i18n"
import {
  getComponentAgentRole,
  getComponentEdgeKind,
  isValidComponentRoleEdge,
} from "@/utils/componentTokens"

/** A component realizes classes (the v4 node type also covers interfaces and enumerations). */
const REALIZES_TYPE_TOKENS = ["class"]

export const ComponentEditPopover: React.FC<PopoverProps> = ({
  elementId,
}: PopoverProps) => {
  const { t } = useTranslation()
  const { nodes, edges, setNodes, setEdges } = useDiagramStore(
    useShallow((state) => ({
      nodes: state.nodes,
      edges: state.edges,
      setNodes: state.setNodes,
      setEdges: state.setEdges,
    }))
  )
  // A role change that would break agentic dependencies waits for the user's review.
  const [pendingRole, setPendingRole] = useState<{
    stereotype: string
    edgeIds: string[]
  } | null>(null)

  const node = nodes.find((node) => node.id === elementId)
  if (!node) {
    return null
  }

  const nodeData = node.data as ComponentNodeProps

  const update = (patch: Partial<ComponentNodeProps>) =>
    setNodes((nodes) =>
      nodes.map((node) =>
        node.id === elementId
          ? { ...node, data: { ...node.data, ...patch } }
          : node
      )
    )

  const stereotypeOf = (id: string): string | undefined => {
    const value = nodes.find((n) => n.id === id)?.data?.stereotype
    return typeof value === "string" ? value : undefined
  }
  /** The dependencies of this component that a role from `stereotype` would make invalid. */
  const invalidatedBy = (stereotype: string): string[] => {
    if (
      getComponentAgentRole(nodeData.stereotype) ===
      getComponentAgentRole(stereotype)
    )
      return []
    const roleOf = (id: string) =>
      getComponentAgentRole(id === elementId ? stereotype : stereotypeOf(id))
    return edges
      .filter(
        (edge) =>
          edge.type === "ComponentDependency" &&
          (edge.source === elementId || edge.target === elementId) &&
          !isValidComponentRoleEdge(
            getComponentEdgeKind(
              (edge.data as { stereotype?: string } | undefined)?.stereotype
            ),
            roleOf(edge.source),
            roleOf(edge.target),
            edge.source !== edge.target
          )
      )
      .map((edge) => edge.id)
  }
  const changeStereotype = (stereotype: string) => {
    const edgeIds = invalidatedBy(stereotype)
    if (edgeIds.length > 0) setPendingRole({ stereotype, edgeIds })
    else update({ stereotype })
  }
  const applyRoleChange = () => {
    if (!pendingRole) return
    const removed = new Set(pendingRole.edgeIds)
    update({ stereotype: pendingRole.stereotype })
    setEdges((all) => all.filter((edge) => !removed.has(edge.id)))
    setPendingRole(null)
  }
  const nodeName = (id: string) =>
    String(nodes.find((n) => n.id === id)?.data?.name ?? id)

  const HeaderSwitcher = (
    <HeaderSwitchElement
      onClick={() =>
        update({ isComponentHeaderShown: !nodeData.isComponentHeaderShown })
      }
      isComponentHeaderShown={nodeData.isComponentHeaderShown}
    />
  )
  return (
    <DefaultNodeEditPopover
      elementId={elementId}
      sideElements={[HeaderSwitcher]}
    >
      <Box sx={{ display: "flex", flexDirection: "column", gap: 1.5, mt: 1.5 }}>
        <PresetField
          label={t("popup.stereotype", "Stereotype")}
          value={nodeData.stereotype ?? DEFAULT_COMPONENT_STEREOTYPE}
          onChange={changeStereotype}
          presets={COMPONENT_STEREOTYPE_PRESETS}
          placeholder={t(
            "packages.ComponentDiagram.ComponentStereotypePlaceholder",
            "e.g. solution, skill, external"
          )}
        />
        <ElementPickerField
          label={t("packages.ComponentDiagram.Realizes", "Realizes")}
          selected={nodeData.realizes ?? []}
          typeTokens={REALIZES_TYPE_TOKENS}
          onChange={(realizes) => update({ realizes })}
        />
      </Box>
      <Dialog
        open={!!pendingRole}
        onClose={() => setPendingRole(null)}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle sx={{ fontSize: 15, fontWeight: 600 }}>
          {t("packages.ComponentDiagram.RoleChangeTitle", "Change agent role")}
        </DialogTitle>
        <DialogContent>
          <Typography sx={{ fontSize: 13 }}>
            {t(
              "packages.ComponentDiagram.RoleChangeAffected",
              "Changing the role will remove these relationships."
            )}
          </Typography>
          <Box component="ul" sx={{ fontSize: 13, pl: 2.5, my: 1 }}>
            {(pendingRole?.edgeIds ?? []).map((id) => {
              const edge = edges.find((e) => e.id === id)
              const kind = (edge?.data as { stereotype?: string } | undefined)
                ?.stereotype
              return (
                <li key={id}>
                  {edge
                    ? `${nodeName(edge.source)} «${kind ?? ""}» ${nodeName(edge.target)}`
                    : id}
                </li>
              )
            })}
          </Box>
        </DialogContent>
        <DialogActions>
          <Button size="small" onClick={() => setPendingRole(null)}>
            {t("packages.ComponentDiagram.CancelEdit", "Cancel")}
          </Button>
          <Button
            size="small"
            variant="contained"
            color="error"
            onClick={applyRoleChange}
          >
            {t(
              "packages.ComponentDiagram.ApplyRoleChange",
              "Change role and remove relationships"
            )}
          </Button>
        </DialogActions>
      </Dialog>
    </DefaultNodeEditPopover>
  )
}
