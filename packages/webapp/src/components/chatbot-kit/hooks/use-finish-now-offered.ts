import { useEffect, useState } from "react"

import {
  FALLBACK_SMART_GEN_CONFIG,
  getSpecDrivenConfig,
  peekServerSpecDrivenConfig,
  type SpecDrivenConfig,
} from "@/main/shared/services/specDrivenConfig"

const offered = (cfg: SpecDrivenConfig | null): boolean => cfg?.features.finish_now_enabled === true

/** Whether the server serves "Finish now" (`features.finish_now_enabled`); false until it says so. */
export function useFinishNowOffered(): boolean {
  const [value, setValue] = useState(() => offered(peekServerSpecDrivenConfig()))
  useEffect(() => {
    let cancelled = false
    void getSpecDrivenConfig().then((cfg) => {
      if (!cancelled) setValue(offered(cfg === FALLBACK_SMART_GEN_CONFIG ? null : cfg))
    })
    return () => {
      cancelled = true
    }
  }, [])
  return value
}
