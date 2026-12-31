import { LAYOUT } from "@/constants"

/** A tagged value as the backend sends it: text, or a list of texts. */
export type TagValue = string | string[]

/** Height of one line of the compartment, in SVG user units. */
export const TAGGED_VALUE_LINE_HEIGHT = 16

/** Width of one character of the 12px monospace text, as the backend measures it to size the box. */
export const TAGGED_VALUE_CHAR_WIDTH = 7.4

type Props = {
  /** Every tagged value of the element. */
  tags?: Record<string, TagValue>
  /** The keys to draw, in order; the others stay on the element (the properties panel). */
  shownTags?: string[]
  width: number
  /** y of the compartment's top edge. */
  top: number
  color: string
}

const formatTag = (value: TagValue): string => (Array.isArray(value) ? `[${value.join(", ")}]` : String(value))

/**
 * The lines of a tagged value in a box `width` wide: the first starts after `key = `, the others continue under the
 * value. Words are never split unless one is longer than a line. The backend sizes the box with the same rule
 * (`wrap_fact` in `besser/BUML/notations/db_to_buml/components.py`), so keep both in step.
 */
export const wrapTaggedValue = (key: string, value: TagValue, width: number): string[] => {
  const room = Math.max(
    1,
    Math.floor((width - 2 * LAYOUT.DEFAULT_PADDING) / TAGGED_VALUE_CHAR_WIDTH) - `${key} = `.length
  )
  const lines: string[] = []
  let line = ""
  for (let word of formatTag(value).split(/\s+/).filter(Boolean)) {
    while (word.length > room) {
      if (line) {
        lines.push(line)
        line = ""
      }
      lines.push(word.slice(0, room))
      word = word.slice(room)
    }
    if (line && line.length + 1 + word.length > room) {
      lines.push(line)
      line = word
    } else {
      line = line ? `${line} ${word}` : word
    }
  }
  return line || lines.length === 0 ? [...lines, line] : lines
}

/**
 * UML tagged values as a compartment under the header: one `key = value` entry per shown tag, over a divider line.
 * A long value continues on the next lines, under the value, without repeating its key.
 * Draws nothing when no tag is shown, so a node without `shownTags` is unchanged.
 */
export const TaggedValues: React.FC<Props> = ({ tags, shownTags, width, top, color }) => {
  const lines = (shownTags ?? [])
    .filter((key) => tags && key in tags)
    .flatMap((key) => {
      const indent = " ".repeat(`${key} = `.length)
      return wrapTaggedValue(key, tags![key], width).map((text, index) => (index === 0 ? `${key} = ${text}` : indent + text))
    })
  if (lines.length === 0) return null
  return (
    <g>
      <line x1={0} x2={width} y1={top} y2={top} stroke={color} strokeWidth={LAYOUT.LINE_WIDTH} />
      {lines.map((line, index) => (
        <text
          key={index}
          x={LAYOUT.DEFAULT_PADDING}
          y={top + TAGGED_VALUE_LINE_HEIGHT * (index + 1)}
          fill={color}
          fontSize={12}
          fontFamily="monospace"
          style={{ whiteSpace: "pre" }}
        >
          {line}
        </text>
      ))}
    </g>
  )
}
