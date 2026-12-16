import { useEffect, useState } from "react"

const readTheme = (): "light" | "dark" =>
  typeof document !== "undefined" &&
  document.documentElement.getAttribute("data-theme") === "dark"
    ? "dark"
    : "light"

/**
 * CodeMirror `theme` prop that follows the app theme (`<html data-theme>`).
 * Usage: `<CodeMirror theme={useCodeMirrorTheme()} … />`.
 */
export const useCodeMirrorTheme = (): "light" | "dark" => {
  const [theme, setTheme] = useState(readTheme)
  useEffect(() => {
    const root = document.documentElement
    const observer = new MutationObserver(() => setTheme(readTheme()))
    observer.observe(root, { attributes: true, attributeFilter: ["data-theme"] })
    setTheme(readTheme())
    return () => observer.disconnect()
  }, [])
  return theme
}
