import { lazy, Suspense } from "react"
import type { ReactCodeMirrorProps } from "@uiw/react-codemirror"

export type CodeEditorProps = Omit<ReactCodeMirrorProps, "extensions"> & {
  language?: "bal" | "python"
}

// Keep the editor and its language parsers out of the initial canvas bundle.
const CodeEditor = lazy(() => import("./CodeEditorImpl"))

export default function LazyCodeEditor(props: CodeEditorProps) {
  return (
    <Suspense fallback={<pre aria-busy="true">{props.value}</pre>}>
      <CodeEditor {...props} />
    </Suspense>
  )
}
