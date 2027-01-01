import { describe, it, expect } from 'vitest';
import { GENERATOR_MENU_CONFIG } from '../menus/generator-menu-config';
import type { GeneratorMenuAction, GeneratorMenuEntry } from '../menus/generator-menu-config';
import type { GeneratorMenuMode } from '../../../shared/types/workspace-types';

/** Flatten groups/actions of a menu mode into a single action list. */
const flattenActions = (entries: GeneratorMenuEntry[]): GeneratorMenuAction[] =>
  entries.flatMap((entry) => {
    if (entry.kind === 'action') return [entry];
    if (entry.kind === 'group') return entry.actions;
    return [];
  });

describe('GENERATOR_MENU_CONFIG', () => {
  it('lists Supabase in the class-mode Database group between SQL DDL and SQLAlchemy DDL', () => {
    const databaseGroup = GENERATOR_MENU_CONFIG.class.find(
      (entry) => entry.kind === 'group' && entry.label === 'Database',
    );
    expect(databaseGroup).toBeDefined();
    if (!databaseGroup || databaseGroup.kind !== 'group') throw new Error('Database group missing');

    const generators = databaseGroup.actions.map((a) => a.generator);
    expect(generators).toEqual(['sql', 'supabase', 'sqlalchemy']);

    const supabaseAction = databaseGroup.actions.find((a) => a.generator === 'supabase');
    expect(supabaseAction?.label).toBe('Supabase');
  });

  it('does not expose Supabase in any non-class mode', () => {
    const otherModes = (Object.keys(GENERATOR_MENU_CONFIG) as GeneratorMenuMode[]).filter(
      (mode) => mode !== 'class',
    );
    for (const mode of otherModes) {
      const generators = flattenActions(GENERATOR_MENU_CONFIG[mode]).map((a) => a.generator);
      expect(generators).not.toContain('supabase');
    }
  });

  it('offers the web app first and in no group, with a line that says what it is, and only once', () => {
    expect(GENERATOR_MENU_CONFIG.class[0]).toMatchObject({
      kind: 'action', generator: 'web_app', hintKey: 'menu.generate.actions.webApplicationHint',
    });
    expect(flattenActions(GENERATOR_MENU_CONFIG.class).filter((action) => action.generator === 'web_app')).toHaveLength(1);
  });

  it('gives every action in a group a unique label (the menu keys items by label)', () => {
    for (const entries of Object.values(GENERATOR_MENU_CONFIG)) {
      for (const entry of entries) {
        if (entry.kind !== 'group') continue;
        const labels = entry.actions.map((a) => a.label);
        expect(new Set(labels).size).toBe(labels.length);
      }
    }
  });
});
