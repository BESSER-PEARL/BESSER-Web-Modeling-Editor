import { Background, BackgroundVariant } from "@xyflow/react"

/**
 * Canvas background: a quiet dot grid (one dot every 20 px), the same
 * pattern the host app's Knowledge Graph canvas draws. Snapping keeps its own
 * grid size; this pattern is visual only.
 */
export const CustomBackground = () => {
  return (
    <Background
      id="1"
      gap={20}
      size={1.1}
      color="var(--besser-grid-minor, rgba(0, 0, 0, 0.2))"
      variant={BackgroundVariant.Dots}
    />
  )
}
