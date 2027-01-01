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

/** The usual longest time between the two clicks of a double click. */
const DOUBLE_CLICK_MS = 500
/** Screen pixels a mouse may move between them. */
const DOUBLE_CLICK_SLOP = 5
const CLICK_EVENTS = ["pointerdown", "mousedown", "pointerup", "mouseup", "click", "dblclick"] as const

/**
 * Drops the clicks that follow a click on a "+" at once, at the same place: the
 * second one of a double click. The new class and its relation have moved the "+"
 * by then, so it would hit what lies there now and take the focus off the name.
 */
const dropNextClicks = (first: MouseEvent) => {
  let last = first.timeStamp
  let isDropping = false
  const onEvent = (event: MouseEvent) => {
    if (event.type === "pointerdown") {
      const distance = Math.hypot(event.clientX - first.clientX, event.clientY - first.clientY)
      isDropping = event.timeStamp - last < DOUBLE_CLICK_MS && distance <= DOUBLE_CLICK_SLOP
      last = event.timeStamp
      if (!isDropping) CLICK_EVENTS.forEach((type) => window.removeEventListener(type, onEvent, true))
    }
    // A key pressed on a button gives a click as well, without a count.
    if (!isDropping || (event.type === "click" && event.detail === 0)) return
    event.stopPropagation()
    // Keeps the focus where it is.
    if (event.type === "mousedown") event.preventDefault()
  }
  CLICK_EVENTS.forEach((type) => window.addEventListener(type, onEvent, true))
}

/**
 * The "+" on the sides of a hovered or selected class, for a mouse or a pen. A
 * click adds a class there, connected to this one; a drag draws a relation, as
 * the port band does: they lie in its handle, which starts the connection.
 * Rendered only while shown, so a large diagram carries none of it. `inset`:
 * how far the handle reaches past the class.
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
          // The second click of a double-click adds no second class.
          if (event.detail > 1) return
          addConnectedClass(elementId, side)
          // Not after a key.
          if (event.detail === 1) dropNextClicks(event.nativeEvent)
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
