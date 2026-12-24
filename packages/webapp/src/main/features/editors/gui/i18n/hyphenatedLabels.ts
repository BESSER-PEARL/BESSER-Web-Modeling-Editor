/**
 * GrapesJS's own labels with a word that is wider than the side panel on a phone (phonePanel.css), with soft hyphens: a
 * browser hyphenates only the languages it has a dictionary for, and no capitalised English word. On a laptop they keep
 * two labels of an opened shadow or background apart. Luxembourgish has them in grapesjsLocaleLb.ts.
 */
export const hyphenatedLabels: Record<string, { fileButton?: string; properties: Record<string, string> }> = {
  en: {
    properties: {
      background: 'Back\u00adground',
      'background-color': 'Back\u00adground color',
      'background-repeat': 'Back\u00adground repeat',
      'background-position': 'Back\u00adground position',
      'background-attachment': 'Back\u00adground attach\u00adment',
      'background-size': 'Back\u00adground size',
    },
  },
  de: {
    properties: {
      background: 'Hinter\u00adgrund',
      'background-color': 'Hinter\u00adgrund\u00adfarbe',
      'background-image': 'Hinter\u00adgrund\u00adbild',
      'background-repeat': 'Hinter\u00adgrund wieder\u00adholen',
      'background-position': 'Hinter\u00adgrund\u00adposi\u00adtion',
      'background-attachment': 'Hinter\u00adgrund\u00adanhang',
      'background-size': 'Hinter\u00adgrund\u00adgröße',
      'box-shadow': 'Box\u00adschatten',
      'box-shadow-blur': 'Un\u00adschärfe',
    },
  },
  fr: {
    properties: {
      'box-shadow-h': 'Ombre de boîte: hori\u00adzontale',
    },
  },
  es: {
    fileButton: 'Imá\u00adgenes',
    properties: {
      'background-image-gradient': 'Degra\u00addado',
      'border-radius': 'Borde Redon\u00addeado',
      'box-shadow-blur': 'Desen\u00adfoque de sombra de caja',
    },
  },
  ca: {
    fileButton: 'Imat\u00adges',
    properties: {
      'background-attachment': 'Despla\u00adçament del fons',
      'box-shadow-blur': "Desen\u00adfocament de l'ombra de la capsa",
      'box-shadow-spread': "Propa\u00adgació de l'ombra de la capsa",
    },
  },
};
