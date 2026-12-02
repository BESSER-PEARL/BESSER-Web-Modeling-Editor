/**
 * `UserModelLink` edge — `ObjectDiagramEdge` registered under a dedicated
 * edge type. Per the brief, the user model is a special case of object
 * diagram with semantic constraints, so the edge visual is identical to
 * `ObjectLink` — the difference is purely the type discriminator the
 * backend OCL validator uses.
 *
 * A link that touches a hidden grouping container (Competence,
 * Accessibility) is not drawn, like the container itself
 * (`services/userMetaModel/hidden-containers.ts`); it stays in the model.
 *
 * Side-effect registration extends `_edgeTypeRegistry` so the editor
 * resolves `<ReactFlow edges={[{ type: 'UserModelLink', … }]} />` to
 * the same renderer.
 */
import { useStore } from "@xyflow/react"
import { ObjectDiagramEdge } from "./ObjectDiagramEdge"
import { registerEdgeTypes } from "../types"
import { isHiddenUserModelContainer } from "@/services/userMetaModel/hidden-containers"

type ObjectEdgeProps = Parameters<typeof ObjectDiagramEdge>[0]

export const UserModelLink = (props: ObjectEdgeProps) => {
  const hidden = useStore((state) =>
    [props.source, props.target].some((id) => {
      const className = state.nodeLookup.get(id)?.data?.className
      return (
        typeof className === "string" && isHiddenUserModelContainer(className)
      )
    })
  )
  return hidden ? null : <ObjectDiagramEdge {...props} />
}

// Side-effect: extend the edge-type registry.
registerEdgeTypes({ UserModelLink })
