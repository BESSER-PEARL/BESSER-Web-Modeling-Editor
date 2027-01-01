import { useTranslation } from "@/i18n"

/** Says what to do first, until there is something on the canvas. */
export function EmptyCanvasHint() {
  const { t } = useTranslation()
  return <p className="besser-empty-canvas-hint">{t("sidebar.start", "Choose a shape on the left to start")}</p>
}
