import { useStore } from "@xyflow/react"
import { useProblemTexts } from "@/components/inspectors/classDiagram/ClassProblemHints"
import { useTranslation } from "@/i18n"
import { useDiagramStoreApi, usePopoverStore } from "@/store/context"
import { classProblems } from "@/utils/classProblems"

/**
 * The sign at the top left of a class the generators would refuse: what is
 * wrong is its tooltip, a click opens the class where each problem is shown
 * with its field. Rendered only for a class that has problems, and left out of
 * exported pictures.
 */
export function ClassProblemBadge({ elementId }: { elementId: string }) {
  const { t } = useTranslation()
  const textOf = useProblemTexts()
  const zoom = useStore((state) => state.transform[2])
  const setPopOverElementId = usePopoverStore((state) => state.setPopOverElementId)
  const problems = classProblems(useDiagramStoreApi().getState().nodes).get(elementId) ?? []
  if (problems.length === 0) return null
  const label = [t("popup.problem.title", "To correct before generating:"), ...problems.map(textOf)].join("\n")

  return (
    <button
      type="button"
      className="besser-class-problem nodrag nopan"
      data-export-skip
      aria-label={label}
      title={label}
      style={{ ["--besser-screen-px" as string]: `${1 / zoom}px` }}
      onClick={() => setPopOverElementId(elementId)}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      {problems.length > 1 ? problems.length : "!"}
    </button>
  )
}
