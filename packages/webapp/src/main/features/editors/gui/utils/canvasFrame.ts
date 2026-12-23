/**
 * Document of the canvas iframe. A project file can hold script in many places (on* attributes, `script`,
 * text HTML, javascript: URLs, srcdoc), and the canvas is same-origin with the editor, so none may run there.
 * BESSER's own components are rendered from the editor page and are not affected.
 */
export const CANVAS_FRAME_CONTENT =
  `<!DOCTYPE html><meta http-equiv="Content-Security-Policy" content="script-src 'none'">`;
