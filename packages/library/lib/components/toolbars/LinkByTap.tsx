import { useCallback, useEffect } from "react"
import { Panel, type Connection, type Node } from "@xyflow/react"
import { REFUSAL_MESSAGES } from "@/edges/connectRules"
import { clearConnectionNotice, showConnectionNoticeAtNode } from "@/edges/connectionNotice"
import { useTranslation } from "@/i18n"
import { useDiagramStore, usePopoverStore } from "@/store/context"
import { useIsFinger } from "@/store/pointerStore"
import { isEnumerationClassNode } from "@/utils/bpmnConstraints"
import { keyboardButtonProps } from "./keyboardActivation"

const isLinkable = (node: Node) => node.type === "class" && !isEnumerationClassNode(node)

/**
 * Links two classes with two taps, for a finger: this button, then the other
 * class. A finger has no "+" to draw from, and the edge of a class is too thin
 * for it.
 */
export function LinkButton({ elementId }: { elementId: string }) {
  const { t } = useTranslation()
  const isFinger = useIsFinger()
  const setLinkFromId = usePopoverStore((state) => state.setLinkFromId)
  const canLink = useDiagramStore((state) => {
    const linkable = state.nodes.filter(isLinkable)
    return linkable.length > 1 && linkable.some(({ id }) => id === elementId)
  })
  if (!isFinger || !canLink) return null

  const label = t("connection.link", "Link")
  return (
    <button
      type="button"
      {...keyboardButtonProps(label)}
      className="besser-toolbar-button besser-toolbar-button--text"
      onClick={() => setLinkFromId(elementId)}
    >
      <svg viewBox="0 0 16 16" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
        <rect x="1" y="1.75" width="5" height="5" rx="1" />
        <rect x="10" y="9.25" width="5" height="5" rx="1" />
        <path d="M6 4.25h6.5v5" />
      </svg>
      {label}
    </button>
  )
}

/** Says which tap comes next, until it comes or the user cancels. */
export function LinkNotice() {
  const { t } = useTranslation()
  const linkFromId = usePopoverStore((state) => state.linkFromId)
  const setLinkFromId = usePopoverStore((state) => state.setLinkFromId)
  const from = useDiagramStore((state) => state.nodes.find(({ id }) => id === linkFromId))
  // Over as well when the class is gone, by an undo for example, or the diagram was locked.
  const isGone = linkFromId !== null && !from
  useEffect(() => {
    if (isGone) setLinkFromId(null)
  }, [isGone, setLinkFromId])
  useEffect(() => () => setLinkFromId(null), [setLinkFromId])
  if (!from) return null

  const cancel = t("connection.cancel", "Cancel")
  return (
    <Panel position="top-center" className="besser-link-notice">
      <div className="besser-canvas-toolbar">
        <span role="status">
          {t("connection.linkTarget", "Tap the class to link with {{name}}", { name: String(from.data.name ?? "") })}
        </span>
        <button
          type="button"
          {...keyboardButtonProps(cancel)}
          className="besser-toolbar-button besser-toolbar-button--text"
          onClick={() => setLinkFromId(null)}
        >
          {cancel}
        </button>
      </div>
    </Panel>
  )
}

/** The second tap: links the class of the first one with the node, if it is a class. */
export const useLinkTo = (onConnect: (connection: Connection) => void) => {
  const { t } = useTranslation()
  const linkFromId = usePopoverStore((state) => state.linkFromId)
  const setLinkFromId = usePopoverStore((state) => state.setLinkFromId)
  return useCallback(
    (node: Node) => {
      if (!linkFromId || node.type !== "class" || node.id === linkFromId) return
      if (!isLinkable(node)) {
        showConnectionNoticeAtNode(t("connection.refused.enumeration", REFUSAL_MESSAGES.enumeration), node.id)
        return
      }
      setLinkFromId(null)
      clearConnectionNotice()
      onConnect({ source: linkFromId, target: node.id, sourceHandle: null, targetHandle: null })
    },
    [linkFromId, onConnect, setLinkFromId, t]
  )
}
