import { Box, TextField as MuiTextField } from "@mui/material"
import React from "react"
import { useShallow } from "zustand/shallow"
import { useDiagramStore } from "@/store/context"
import { ClassOCLConstraintNodeProps, ViolatingEvent } from "@/types"
import { DividerLine, NodeStyleEditor, Typography } from "@/components/ui"
import { PopoverProps } from "@/components/popovers/types"
import { useTranslation } from "@/i18n"

/**
 * Inspector body for the free-standing OCL constraint node. Per user
 * request, only two fields are surfaced: the OCL expression itself and
 * an optional description. `name` and `kind` are intentionally NOT shown
 * here — they remain on `data` and round-trip via the migrator, but are
 * managed elsewhere (or left as defaults).
 *
 * Owned constraints (collapsed onto a class via `data.oclConstraints`)
 * are still edited via the `OCLConstraintRow` block inside
 * `ClassEditPanel`.
 */
export const ClassOCLConstraintEditPanel: React.FC<PopoverProps> = ({
  elementId,
}) => {
  const { nodes, setNodes } = useDiagramStore(
    useShallow((state) => ({
      nodes: state.nodes,
      setNodes: state.setNodes,
    }))
  )
  const { t } = useTranslation()

  const node = nodes.find((n) => n.id === elementId)
  if (!node) return null
  const data = node.data as ClassOCLConstraintNodeProps

  const updateData = (patch: Partial<ClassOCLConstraintNodeProps>) => {
    setNodes((all) =>
      all.map((n) =>
        n.id === elementId ? { ...n, data: { ...n.data, ...patch } } : n
      )
    )
  }

  const handleStyleFieldUpdate = (key: string, value: string) => {
    updateData({ [key]: value } as Partial<ClassOCLConstraintNodeProps>)
  }

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
      <NodeStyleEditor
        nodeData={data}
        handleDataFieldUpdate={handleStyleFieldUpdate}
      />
      <DividerLine width="100%" />
      <MuiTextField
        size="small"
        variant="outlined"
        multiline
        minRows={3}
        maxRows={12}
        placeholder={t(
          "packages.OCLConstraint.expressionPlaceholder",
          "OCL expression…"
        )}
        value={data.expression ?? ""}
        onChange={(e) => updateData({ expression: e.target.value })}
      />
      <MuiTextField
        size="small"
        variant="outlined"
        multiline
        minRows={2}
        maxRows={6}
        placeholder={t(
          "packages.OCLConstraint.descriptionOptionalPlaceholder",
          "Description (optional)"
        )}
        value={data.description ?? ""}
        onChange={(e) =>
          updateData({ description: e.target.value || undefined })
        }
      />
      <ViolatingEvents data={data} />
    </Box>
  )
}

const eventLabel = (event: ViolatingEvent): string =>
  event.kind === "UpdateAttribute"
    ? `UpdateAttribute(${event.attribute}, ${event.class})`
    : `${event.kind}(${event.association ?? event.class})`

/** The result of the incremental pre-analysis, once it has run on this box. */
const ViolatingEvents: React.FC<{ data: ClassOCLConstraintNodeProps }> = ({
  data,
}) => {
  const { t } = useTranslation()
  if (data.violatingEventsSource == null) return null
  const events = data.violatingEvents ?? []
  const severalInvariants = new Set(events.map((e) => e.constraint)).size > 1

  return (
    <Box>
      <Typography variant="caption">
        {t("packages.OCLConstraint.ViolatingEventsLabel")}
      </Typography>
      {data.violatingEventsSource !== (data.expression ?? "") && (
        <Typography variant="caption" component="p">
          {t("packages.OCLConstraint.ViolatingEventsStale")}
        </Typography>
      )}
      {events.length === 0 && (
        <Typography variant="caption" component="p">
          {t("packages.OCLConstraint.ViolatingEventsNone")}
        </Typography>
      )}
      <Box
        component="ul"
        sx={{ m: 0, pl: 2, fontSize: 12, overflowWrap: "anywhere" }}
      >
        {events.map((event, index) => (
          <li key={index}>
            {severalInvariants && event.constraint && `${event.constraint}: `}
            {eventLabel(event)}
            {event.approximated &&
              ` (${t("packages.OCLConstraint.ViolatingEventsApproximated")})`}
          </li>
        ))}
      </Box>
    </Box>
  )
}
