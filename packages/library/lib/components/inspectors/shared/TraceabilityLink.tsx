import React from "react"
import { Link } from "@mui/material"
import { DividerLine } from "@/components/ui"
import { useTraceability } from "@/components/hostProviders/contexts"
import { useTranslation } from "@/i18n"

export interface TraceabilityLinkProps {
  elementId: string
}

/**
 * Inspector footer: a "Show traceability" link for an element the host's
 * trace knows. Renders nothing without a host traceability provider or for an
 * element with no trace, so the inspector surfaces mount it under every body.
 */
export const TraceabilityLink: React.FC<TraceabilityLinkProps> = ({
  elementId,
}) => {
  const traceability = useTraceability()
  const { t } = useTranslation()
  if (!traceability || !traceability.hasTrace(elementId)) return null

  return (
    <div data-testid="traceability-link">
      <DividerLine />
      <Link
        component="button"
        type="button"
        underline="hover"
        onClick={() => traceability.onShowTrace(elementId)}
        sx={{
          display: "block",
          mt: 0.5,
          color: "var(--bp-accent)",
          fontSize: 13,
          lineHeight: "18px",
          textAlign: "left",
        }}
      >
        {t("popup.showTraceability", "Show traceability")} →
      </Link>
    </div>
  )
}
