import type { Edge } from "@xyflow/react"
import { ArrowLeftRight } from "lucide-react"
import { useElementLock } from "@/hooks/useDiagramModifiable"
import { useTranslation } from "@/i18n"
import { useDiagramStore } from "@/store/context"
import { nodeRects } from "@/utils/floatingEdges"
import { canTurnRelationRound, relationCount, turnRelationRound } from "@/utils/relationWords"
import { keyboardButtonProps } from "../keyboardActivation"

const SENTENCES = {
  any: "Each {{from}} has any number of {{to}}",
  exactly: "Each {{from}} has exactly {{min}} {{to}}",
  optional: "Each {{from}} has 0 or 1 {{to}}",
  atLeast: "Each {{from}} has {{min}} or more {{to}}",
  between: "Each {{from}} has {{min}} to {{max}} {{to}}",
} as const

/** What a relation between two classes says, in one sentence for each of them. */
export function RelationWords({ edgeId }: { edgeId: string }) {
  const { t } = useTranslation()
  const edge = useDiagramStore((state) => state.edges.find((e) => e.id === edgeId))
  const nodes = useDiagramStore((state) => state.nodes)
  if (!edge) return null

  const end = (side: "source" | "target") => {
    const node = nodes.find((n) => n.id === edge[side])
    const name = String(node?.data.name ?? "").trim() || t("packages.ClassDiagram.Class", "Class")
    const role = String(edge.data?.[`${side}Role`] ?? "").trim()
    return {
      id: edge[side],
      name,
      // Only the role tells the two ends of a relation of a class with itself apart.
      asOther: role && edge.source === edge.target ? `${name} (${role})` : name,
      count: relationCount(edge.data?.[`${side}Multiplicity`] as string | undefined),
    }
  }
  const [source, target] = [end("source"), end("target")]
  if (!source.count || !target.count) return null

  // From left to right, or top down, so that turning the relation round changes the numbers only.
  const rects = nodeRects(nodes)
  const [a, b] = [rects.get(source.id), rects.get(target.id)]
  const isTargetFirst = !!a && !!b && (b.x - a.x || b.y - a.y) < 0
  const ends = isTargetFirst ? [target, source] : [source, target]

  return (
    <div className="besser-relation-words">
      {ends.map((from, i) => {
        const to = ends[1 - i]
        const { key, min, max } = to.count!
        const names: Record<string, string> = { from: from.name, to: to.asOther }
        // `from` and `to` stay in the sentence, which is split there: every second part is a name.
        const parts = t(`relation.${key}`, SENTENCES[key], { min, max }).split(/\{\{(from|to)\}\}/)
        return <p key={i}>{parts.map((part, k) => (k % 2 ? <b key={k}>{names[part]}</b> : part))}</p>
      })}
    </div>
  )
}

/** Turns the relation round in one step, when that says something else. */
export function TurnRelationRoundButton({ edgeId }: { edgeId: string }) {
  const { t } = useTranslation()
  const { locked } = useElementLock(edgeId)
  const setEdges = useDiagramStore((state) => state.setEdges)
  const canTurn = useDiagramStore((state) => {
    const edge = state.edges.find((e) => e.id === edgeId)
    return !!edge && canTurnRelationRound(edge)
  })
  if (locked || !canTurn) return null

  const label = t("relation.turnRound", "Other way round")
  return (
    <button
      type="button"
      {...keyboardButtonProps(label)}
      className="besser-toolbar-button besser-toolbar-button--text"
      onClick={(event) => {
        event.stopPropagation()
        setEdges((all: Edge[]) => all.map((e) => (e.id === edgeId ? turnRelationRound(e) : e)))
      }}
    >
      <ArrowLeftRight aria-hidden="true" />
      {label}
    </button>
  )
}
