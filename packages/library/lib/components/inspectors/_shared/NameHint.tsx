import React, { useState } from "react"
import { useTranslation } from "@/i18n"
import { isUnusableName, sanitizeIdentifier } from "@/utils/classifierMemberDisplay"

/**
 * A name field over a sanitised store value: the typed text stays in the
 * field until blur, the store holds its identifier form. A text without one
 * usable character is not stored. The draft is dropped as soon as the stored
 * name is changed elsewhere (undo, assistant, another element).
 */
export const useNameDraft = (
  stored: string,
  commit: (name: string) => void
) => {
  const [draft, setDraft] = useState<string | null>(null)
  const live =
    draft !== null &&
    (sanitizeIdentifier(draft) === stored || isUnusableName(draft))
  return {
    value: live ? draft : stored,
    typed: live ? draft : "",
    onChange: (raw: string) => {
      setDraft(raw)
      if (!isUnusableName(raw)) commit(sanitizeIdentifier(raw))
    },
    onBlur: () => setDraft(null),
  }
}

/** Says what a typed name is stored as, when that differs from the text. */
export const NameHint: React.FC<{ typed: string }> = ({ typed }) => {
  const { t } = useTranslation()
  const name = sanitizeIdentifier(typed)
  if (name === typed.trim()) return null
  return (
    <div className="bp-name-hint" role="status">
      {name
        ? t("popup.nameHint.savedAs", "Saved as {{name}}", { name })
        : t(
            "popup.nameHint.unusable",
            "Use the letters A to Z, digits and _ in names."
          )}
    </div>
  )
}
