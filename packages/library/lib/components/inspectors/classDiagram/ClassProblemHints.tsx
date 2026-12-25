import React from "react"
import { useTranslation } from "@/i18n"
import type { ClassProblem } from "@/utils/classProblems"

const MESSAGES: Record<ClassProblem["kind"], { key: string; fallback: string }> = {
  unknownType: {
    key: "popup.problem.unknownType",
    fallback: "No type is named {{subject}}.",
  },
  duplicateAttribute: {
    key: "popup.problem.duplicateAttribute",
    fallback: "Another attribute of this class is named {{subject}}.",
  },
  duplicateLiteral: {
    key: "popup.problem.duplicateLiteral",
    fallback: "Another literal of this enumeration is named {{subject}}.",
  },
  duplicateName: {
    key: "popup.problem.duplicateName",
    fallback: "Another class or enumeration is named {{subject}}.",
  },
  primitiveName: {
    key: "popup.problem.primitiveName",
    fallback: "{{subject}} is the name of a basic type.",
  },
}

/** What is wrong with a class, in one line for each problem. */
export const useProblemTexts = () => {
  const { t } = useTranslation()
  return (problem: ClassProblem) => {
    const { key, fallback } = MESSAGES[problem.kind]
    return t(key, fallback, { subject: problem.subject })
  }
}

/**
 * The problems of one field, under it. A problem with one likely repair has a
 * button that applies it.
 */
export const ClassProblemHints: React.FC<{
  problems: ClassProblem[]
  onRepair?: (problem: ClassProblem & { repair: string }) => void
}> = ({ problems, onRepair }) => {
  const { t } = useTranslation()
  const textOf = useProblemTexts()
  if (problems.length === 0) return null
  return (
    <>
      {problems.map((problem) => (
        <div className="bp-problem" role="status" key={`${problem.kind}-${problem.subject}`}>
          <span className="bp-problem__sign" aria-hidden="true">
            !
          </span>
          <span className="bp-problem__text">{textOf(problem)}</span>
          {problem.repair && onRepair && (
            <button
              type="button"
              className="bp-text-btn bp-problem__repair"
              onClick={() => onRepair(problem as ClassProblem & { repair: string })}
            >
              {t("popup.problem.useType", "Use {{type}}", { type: problem.repair })}
            </button>
          )}
        </div>
      ))}
    </>
  )
}
