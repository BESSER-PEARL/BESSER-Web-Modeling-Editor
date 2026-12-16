import { describe, expect, it } from 'vitest';
import { GUIDiagramModifier } from '../modifiers/GUIDiagramModifier';

// Develop's remove_element removed a GUI page or section with every component nested under it (by `owner`).
const guiModel = (): any => ({
  type: 'GUINoCodeDiagram',
  elements: {
    page: { id: 'page', type: 'GUIPage', name: 'Home', owner: null },
    section: { id: 'section', type: 'GUISection', name: 'Hero', owner: 'page' },
    button: { id: 'button', type: 'GUIButton', name: 'Buy', owner: 'section' },
    other: { id: 'other', type: 'GUIPage', name: 'About', owner: null },
  },
  relationships: {
    nav: { id: 'nav', source: { element: 'button' }, target: { element: 'other' } },
    keep: { id: 'keep', source: { element: 'other' }, target: { element: 'other' } },
  },
});

describe('GUIDiagramModifier remove_element', () => {
  it('removes a page together with every component nested under it', () => {
    const model = new GUIDiagramModifier().applyModification(guiModel(), {
      action: 'remove_element',
      target: { className: 'Home' },
      changes: {},
    } as any) as any;

    expect(Object.keys(model.elements)).toEqual(['other']);
    expect(Object.keys(model.relationships)).toEqual(['keep']);
  });
});
