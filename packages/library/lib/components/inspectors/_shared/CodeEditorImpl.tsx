import CodeMirror from "@uiw/react-codemirror"
import { python } from "@codemirror/lang-python"
import { defaultHighlightStyle, HighlightStyle, syntaxHighlighting } from "@codemirror/language"
import { balLanguage } from "./balLanguage"
import type { CodeEditorProps } from "./LazyCodeEditor"

// CodeMirror's light colours, with its orange (f-strings, escapes: 3.6:1 on the line with the
// caret) and green (types: 4.3:1) darkened to pass 4.5:1.
const darker: Record<string, string> = { "#e40": "#c83900", "#085": "#007a4c" }
const lightColours = syntaxHighlighting(
  HighlightStyle.define(
    defaultHighlightStyle.specs.map((spec) =>
      spec.color in darker ? { ...spec, color: darker[spec.color] } : spec
    ),
    { themeType: "light" }
  )
)

const extensions = { python: [python(), lightColours], bal: [balLanguage, lightColours] }

export default function CodeEditorImpl({ language, ...props }: CodeEditorProps) {
  return <CodeMirror className="bp-code" {...props} extensions={language && extensions[language]} />
}
