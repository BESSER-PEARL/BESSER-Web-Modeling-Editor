import { useEffect, useState } from "react"

import {
  FALLBACK_SMART_GEN_CONFIG,
  getSpecDrivenConfig,
  peekServerSpecDrivenConfig,
  type SpecDrivenConfig,
} from "@/main/shared/services/specDrivenConfig"

const readFeatures = (cfg: SpecDrivenConfig | null) => {
  const { finish_now_enabled, cancel_abandoned_runs, disconnected_grace_seconds: grace } = cfg?.features ?? {}
  return {
    /** The server serves "Finish now". */
    finishNow: finish_now_enabled === true,
    /** How long a run goes on with nobody connected; undefined when the server does not stop it then. */
    graceSeconds: cancel_abandoned_runs === true && typeof grace === "number" ? grace : undefined,
  }
}

/** What the server says about running runs (`features` of its config); nothing until it says so. */
export function useRunFeatures(): ReturnType<typeof readFeatures> {
  const [value, setValue] = useState(() => readFeatures(peekServerSpecDrivenConfig()))
  useEffect(() => {
    let cancelled = false
    void getSpecDrivenConfig().then((cfg) => {
      if (!cancelled) setValue(readFeatures(cfg === FALLBACK_SMART_GEN_CONFIG ? null : cfg))
    })
    return () => {
      cancelled = true
    }
  }, [])
  return value
}
