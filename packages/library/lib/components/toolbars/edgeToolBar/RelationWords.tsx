import type { Edge } from "@xyflow/react"
import { ArrowLeftRight } from "lucide-react"
import { useElementLock } from "@/hooks/useDiagramModifiable"
import { useTranslation } from "@/i18n"
import { useDiagramStore } from "@/store/context"
import { canTurnRelationRound, relationSentences, turnRelationRound } from "@/utils/relationWords"
import { keyboardButtonProps } from "../keyboardActivation"

const HAS = {
  any: "Each {{from}} has any number of {{to}}",
  exactly: "Each {{from}} has exactly {{min}} {{to}}",
  optional: "Each {{from}} has 0 or 1 {{to}}",
  atLeast: "Each {{from}} has {{min}} or more {{to}}",
  between: "Each {{from}} has {{min}} to {{max}} {{to}}",
} as const
const BELONGS_TO = {
  any: "Each {{from}} belongs to any number of {{to}}",
  exactly: "Each {{from}} belongs to exactly {{min}} {{to}}",
  optional: "Each {{from}} belongs to 0 or 1 {{to}}",
  atLeast: "Each {{from}} belongs to {{min}} or more {{to}}",
  between: "Each {{from}} belongs to {{min}} to {{max}} {{to}}",
} as const

/** What a relation between two classes says, in one sentence for each of them. */
export function RelationWords({ edgeId }: { edgeId: string }) {
  const { t } = useTranslation()
  const edge = useDiagramStore((state) => state.edges.find((e) => e.id === edgeId))
  const nodes = useDiagramStore((state) => state.nodes)
  const sentences = edge && relationSentences(edge, nodes, t("packages.ClassDiagram.Class", "Class"))
  if (!sentences) return null

  return (
    <div className="besser-relation-words">
      {sentences.map(({ key, min, max, from, to, isBelonging }, i) => {
        const sentence = isBelonging
          ? t(`relation.belongsTo.${key}`, BELONGS_TO[key], { min, max })
          : t(`relation.${key}`, HAS[key], { min, max })
        // `from` and `to` stay in the sentence, which is split there: every second part is a name.
        const parts = sentence.split(/\{\{(from|to)\}\}/)
        return <p key={i}>{parts.map((part, k) => (k % 2 ? <b key={k}>{part === "from" ? from : to}</b> : part))}</p>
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
    return !!edge && canTurnRelationRound(edge, state.nodes)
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
