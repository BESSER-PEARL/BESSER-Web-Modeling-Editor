import CodeMirror from "@uiw/react-codemirror"
import { python } from "@codemirror/lang-python"
import { balLanguage } from "./balLanguage"
import type { CodeEditorProps } from "./LazyCodeEditor"

const extensions = { python: [python()], bal: [balLanguage] }

export default function CodeEditorImpl({ language, ...props }: CodeEditorProps) {
  return <CodeMirror {...props} extensions={language && extensions[language]} />
}
