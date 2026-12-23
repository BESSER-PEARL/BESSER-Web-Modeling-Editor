# @besser/wme

[![npm version](https://img.shields.io/npm/v/@besser/wme)](https://www.npmjs.com/package/@besser/wme)

The BESSER Web Modeling Editor (WME) — an embeddable UML modeling editor for React. Mount it into any DOM node. 13 diagram types, SVG/PNG/PDF/JSON export, optional real-time collaboration via Yjs.

## Install

```sh
npm install @besser/wme
```

## Usage

```ts
import { BesserEditor, BesserMode, Locale, UMLDiagramType } from "@besser/wme"
import "@besser/wme/style.css"

const container = document.getElementById("besser")
if (!container) throw new Error("#besser container missing")

const editor = new BesserEditor(container, {
  type: UMLDiagramType.ClassDiagram,
  mode: BesserMode.Modelling,
  locale: Locale.en,
})

console.log(editor.model)
const svg = await editor.exportAsSVG({ svgMode: "web" })
editor.destroy()
```

The editor mounts into the DOM and is client-only — instantiate inside `useEffect` or behind a dynamic import in SSR frameworks. Type definitions ship with the package (`dist/index.d.ts`).

The stylesheet is a separate file: without it the canvas has no layout and no colors.

## Theme

The stylesheet defines a light palette and, for a page whose `<html>` has the class `dark` or `data-theme="dark"`, a dark one. Set any of these variables on `<html>` to use your own colors:

| Variable | Used for |
| --- | --- |
| `--besser-background` | Fill of the shapes, canvas and panels |
| `--besser-primary-contrast` | Text, outlines and relationship lines |
| `--besser-primary` | Selection and accents |
| `--besser-background-variant` | Panel surfaces |
| `--besser-gray`, `--besser-gray-variant` | Borders, secondary text |
| `--besser-grid`, `--besser-grid-minor` | Canvas grid |

`lib/styles/app.css` lists all of them with their default values. See [Embedding the Editor](https://github.com/BESSER-PEARL/BESSER-WEB-MODELING-EDITOR/blob/main/docs/source/webapp/embedding.rst) for embedding the web app's own components.

## License

MIT — see [LICENSE](./LICENSE).
