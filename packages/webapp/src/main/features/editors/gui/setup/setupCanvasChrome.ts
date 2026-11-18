import type { Editor } from 'grapesjs';

/**
 * The selection/hover outlines GrapesJS draws inside the canvas frame use its own blue
 * (`#3b97e3`) and yellow; this restyles them in the app's teal. The frame is the user's page
 * and stays white in both themes, so the light-theme teal is used. Only editor chrome
 * (the `gjs-*` state classes) is touched: nothing here reaches the exported page.
 */
const CANVAS_CHROME_CSS = `
html body .gjs-selected { outline: 2px solid #1d6b7a !important; outline-offset: -2px; }
html body .gjs-selected-parent { outline: 2px solid rgb(29 107 122 / 45%) !important; }
`;

const STYLE_ID = 'besser-canvas-chrome';

function injectInto(doc: Document | null | undefined) {
  if (!doc?.head || doc.getElementById(STYLE_ID)) return;
  const style = doc.createElement('style');
  style.id = STYLE_ID;
  style.textContent = CANVAS_CHROME_CSS;
  doc.head.appendChild(style);
}

export function setupCanvasChrome(editor: Editor) {
  editor.on('canvas:frame:load', ({ window: frameWindow }: { window?: Window }) => {
    injectInto(frameWindow?.document);
  });
  editor.on('load', () => injectInto(editor.Canvas.getDocument?.()));
}
