import { useEffect, useRef, useState } from "react"
import { useStore } from "@xyflow/react"
import { Plus } from "lucide-react"
import { ToolbarButton } from "@/components/toolbars/ToolbarButton"
import { useAddConnectedClass } from "@/hooks/useConnect"
import { useConnectButtonRects } from "@/hooks/useFloatingEdges"
import { useIsOnlyThisElementSelected } from "@/hooks/useIsOnlyThisElementSelected"
import { useTranslation } from "@/i18n"
import { useDiagramStoreApi } from "@/store/context"
import { useIsFinger } from "@/store/pointerStore"
import { isEnumerationClassNode } from "@/utils/bpmnConstraints"
import { CONNECT_SIDES } from "@/utils/connectButtons"

/**
 * The "+" on the sides of a hovered or selected class, for a mouse or a pen. A click adds a class
 * there, connected to this one; a drag draws a relation, as the port band does:
 * they lie in its handle, which starts the connection. Rendered only while
 * shown, so a large diagram carries none of it. `inset`: how far the handle
 * reaches past the class.
 */
export function ConnectButtons({ elementId, inset }: { elementId: string; inset: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const [hovered, setHovered] = useState(false)
  const selected = useIsOnlyThisElementSelected(elementId)
  const diagramStoreApi = useDiagramStoreApi()

  useEffect(() => {
    const nodeEl = ref.current?.closest(".react-flow__node")
    const onEnter = () => setHovered(true)
    const onLeave = () => setHovered(false)
    nodeEl?.addEventListener("pointerenter", onEnter)
    nodeEl?.addEventListener("pointerleave", onLeave)
    return () => {
      nodeEl?.removeEventListener("pointerenter", onEnter)
      nodeEl?.removeEventListener("pointerleave", onLeave)
    }
  }, [])

  const isShown =
    (hovered || selected) &&
    // Enumerations are not connected.
    !isEnumerationClassNode(diagramStoreApi.getState().nodes.find((n) => n.id === elementId))
  return (
    <div ref={ref} style={{ position: "absolute", left: inset, top: inset }}>
      {isShown && <Buttons elementId={elementId} />}
    </div>
  )
}

function Buttons({ elementId }: { elementId: string }) {
  const { t } = useTranslation()
  const addConnectedClass = useAddConnectedClass()
  const added = useRef(false)
  const finger = useIsFinger()
  const zoom = useStore((state) => state.transform[2])
  const { node, buttons } = useConnectButtonRects(elementId, zoom) ?? {}
  if (finger || !node || !buttons) return null

  return CONNECT_SIDES.map((side) => {
    const rect = buttons[side]
    if (!rect) return null
    const { x, y, width, height } = rect
    return (
      <ToolbarButton
        key={side}
        label={t("connection.add", "Click to add a connected class, or drag to connect")}
        // `source`: see `PortBand`.
        className={`besser-connect-button besser-connect-button--${side} source`}
        style={{
          left: x - node.x,
          top: y - node.y,
          width,
          height,
          ["--besser-screen-px" as string]: `${1 / zoom}px`,
        }}
        onClick={(event) => {
          event.stopPropagation()
          // The second click of a double-click adds no second class. A click
          // on the class just before can count as the first one.
          if (event.detail > 1 && added.current) return
          added.current = true
          addConnectedClass(elementId, side)
        }}
        onDoubleClick={(event) => event.stopPropagation()}
      >
        <span className="besser-connect-button__sign source">
          <Plus aria-hidden="true" />
        </span>
      </ToolbarButton>
    )
  })
}
