import { describe, it, expect } from 'vitest';
import { collectPersonalizationConflicts } from '../validate-user-profile-personalization';

// ---------------------------------------------------------------------------
// Helpers to build minimal model fixtures
// ---------------------------------------------------------------------------

type Row = { id: string; name: string; value?: string; attributeOperator: string; personalization?: object };
type Box = { id: string; type: 'UserModelName'; position: { x: number; y: number }; data: Record<string, any> };

/** A criterion row (`name = Alice` becomes name `name`, value `Alice`). */
function makeAttr(id: string, criterion: string, personalization?: object): Row {
  const [name, value] = criterion.split('=').map((part) => part.trim());
  return {
    id,
    name,
    ...(value ? { value } : {}),
    attributeOperator: '==',
    ...(personalization ? { personalization } : {}),
  };
}

// Box -> ids of its rows, resolved by buildModel from the rows passed next to it.
const rowIds = new WeakMap<Box, string[]>();

function makeBox(id: string, className: string, attrs: string[], personalization?: object): Box {
  const node: Box = {
    id,
    type: 'UserModelName',
    position: { x: 0, y: 0 },
    data: {
      className,
      name: `${className.toLowerCase()}Instance`,
      attributes: [],
      ...(personalization ? { personalization } : {}),
    },
  };
  rowIds.set(node, attrs);
  return node;
}

function makeLink(id: string, sourceId: string, targetId: string) {
  return { id, type: 'UserModelLink', source: sourceId, target: targetId, data: { points: [] } };
}

function buildModel(elements: Record<string, Box | Row>, relationships: Record<string, object> = {}) {
  const all = Object.values(elements);
  const rows = new Map(all.filter((e): e is Row => !('type' in e)).map((r) => [r.id, r]));
  const nodes = all.filter((e): e is Box => 'type' in e);
  nodes.forEach((node) => {
    node.data.attributes = (rowIds.get(node) ?? []).map((rid) => rows.get(rid)).filter(Boolean);
  });
  return {
    version: '4.0.0',
    id: 'u',
    title: '',
    type: 'UserDiagram',
    nodes,
    edges: Object.values(relationships),
    assessments: {},
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('collectPersonalizationConflicts', () => {
  it('reports GUI content conflicts independently of agent content', () => {
    const user = makeBox('u1', 'User', [], {
      content: { adaptContentToUserProfile: false },
      gui: { content: { adaptContentToUserProfile: true } },
    });
    const disability = makeBox('d1', 'Disability', [], { gui: { content: { adaptContentToUserProfile: false } } });
    const model = buildModel({ u1: user, d1: disability }, { r1: makeLink('r1', 'u1', 'd1') }) as any;
    expect(collectPersonalizationConflicts(model)).toEqual([
      expect.stringContaining('adaptContentToUserProfile (GUI content)'),
    ]);
    disability.data.personalization = { gui: { content: { adaptContentToUserProfile: true } } };
    expect(collectPersonalizationConflicts(model)).toEqual([]);
  });

  it('checks GUI conflicts independently from agent presentation', () => {
    const user = makeBox('u1', 'User', [], { presentation: { size: 16 }, gui: { presentation: { size: 24 } } });
    const disability = makeBox('d1', 'Disability', [], { gui: { presentation: { size: 28 } } });
    const model = buildModel({ u1: user, d1: disability }, { r1: makeLink('r1', 'u1', 'd1') }) as any;
    const errors = collectPersonalizationConflicts(model);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('size (GUI presentation)');
    disability.data.personalization = { gui: { presentation: { size: 24 } } };
    expect(collectPersonalizationConflicts(model)).toEqual([]);
  });

  it('returns [] for non-UserDiagram models', () => {
    const model = buildModel({}) as any;
    model.type = 'ClassDiagram';
    expect(collectPersonalizationConflicts(model)).toEqual([]);
  });

  it('returns [] when there are no personalization specs at all', () => {
    const user = makeBox('u1', 'User', ['a1']);
    const attr = makeAttr('a1', 'name = Alice');
    const model = buildModel({ u1: user, a1: attr }) as any;
    expect(collectPersonalizationConflicts(model)).toEqual([]);
  });

  it('returns [] when only one element has a spec', () => {
    const user = makeBox('u1', 'User', [], { presentation: { language: 'french' } });
    const lang = makeBox('l1', 'Language', []);
    const model = buildModel({ u1: user, l1: lang }, { r1: makeLink('r1', 'u1', 'l1') }) as any;
    expect(collectPersonalizationConflicts(model)).toEqual([]);
  });

  it('returns [] when two elements set the same field to the same value', () => {
    const user = makeBox('u1', 'User', [], { presentation: { language: 'french' } });
    const lang = makeBox('l1', 'Language', [], { presentation: { language: 'french' } });
    const model = buildModel({ u1: user, l1: lang }, { r1: makeLink('r1', 'u1', 'l1') }) as any;
    expect(collectPersonalizationConflicts(model)).toEqual([]);
  });

  it('reports a conflict when two boxes in the same profile set the same field to different values', () => {
    const user = makeBox('u1', 'User', [], { presentation: { language: 'french' } });
    const lang = makeBox('l1', 'Language', [], { presentation: { language: 'german' } });
    const model = buildModel({ u1: user, l1: lang }, { r1: makeLink('r1', 'u1', 'l1') }) as any;
    const errors = collectPersonalizationConflicts(model);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/language/i);
    expect(errors[0]).toMatch(/french/);
    expect(errors[0]).toMatch(/german/);
  });

  it('reports a conflict between root user spec and a connected box spec', () => {
    const user = makeBox('u1', 'User', [], { presentation: { font: 'serif' } });
    const skill = makeBox('s1', 'Skill', [], { presentation: { font: 'sans' } });
    const model = buildModel({ u1: user, s1: skill }, { r1: makeLink('r1', 'u1', 's1') }) as any;
    const errors = collectPersonalizationConflicts(model);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/font/i);
  });

  it('does NOT flag fields set by only one source even if other fields conflict', () => {
    // language conflicts, but size is only set in one spec
    const user = makeBox('u1', 'User', [], { presentation: { language: 'french', size: 14 } });
    const lang = makeBox('l1', 'Language', [], { presentation: { language: 'german' } });
    const model = buildModel({ u1: user, l1: lang }, { r1: makeLink('r1', 'u1', 'l1') }) as any;
    const errors = collectPersonalizationConflicts(model);
    expect(errors).toHaveLength(1); // only language conflicts
    expect(errors[0]).toMatch(/language/i);
  });

  it('handles legacy attribute-level specs (different attribute specs conflict)', () => {
    const user = makeBox('u1', 'User', []);
    const attr1 = makeAttr('a1', 'iso693_3 = fr', { presentation: { language: 'french' } });
    const attr2 = makeAttr('a2', 'level = B2', { presentation: { language: 'german' } });
    const lang = makeBox('l1', 'Language', ['a1', 'a2']);
    const model = buildModel({ u1: user, l1: lang, a1: attr1, a2: attr2 }, { r1: makeLink('r1', 'u1', 'l1') }) as any;
    const errors = collectPersonalizationConflicts(model);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/language/i);
  });

  it('does not report a conflict between profiles on the same canvas (different User roots)', () => {
    // Two independent profiles, each sets language to a different value — that is fine
    const user1 = makeBox('u1', 'User', [], { presentation: { language: 'french' } });
    const user2 = makeBox('u2', 'User', [], { presentation: { language: 'german' } });
    const model = buildModel({ u1: user1, u2: user2 }) as any;
    expect(collectPersonalizationConflicts(model)).toEqual([]);
  });

  it('reports separate conflict messages per affected profile', () => {
    const user1 = makeBox('u1', 'User', ['n1'], { presentation: { language: 'french' } });
    const nameAttr1 = makeAttr('n1', 'name = Alice');
    const lang1 = makeBox('l1', 'Language', [], { presentation: { language: 'german' } });

    const user2 = makeBox('u2', 'User', ['n2'], { presentation: { language: 'english' } });
    const nameAttr2 = makeAttr('n2', 'name = Bob');
    const lang2 = makeBox('l2', 'Language', [], { presentation: { language: 'spanish' } });

    const model = buildModel(
      { u1: user1, n1: nameAttr1, l1: lang1, u2: user2, n2: nameAttr2, l2: lang2 },
      { r1: makeLink('r1', 'u1', 'l1'), r2: makeLink('r2', 'u2', 'l2') },
    ) as any;

    const errors = collectPersonalizationConflicts(model);
    expect(errors).toHaveLength(2);
  });

  it('normalises array modality values order-independently', () => {
    const user = makeBox('u1', 'User', [], { modality: { inputModalities: ['text', 'speech'] } });
    const lang = makeBox('l1', 'Language', [], { modality: { inputModalities: ['speech', 'text'] } });
    const model = buildModel({ u1: user, l1: lang }, { r1: makeLink('r1', 'u1', 'l1') }) as any;
    // Same set of modalities in different order → no conflict
    expect(collectPersonalizationConflicts(model)).toEqual([]);
  });

  it('reports a conflict when array modality values differ', () => {
    const user = makeBox('u1', 'User', [], { modality: { inputModalities: ['text'] } });
    const lang = makeBox('l1', 'Language', [], { modality: { inputModalities: ['speech'] } });
    const model = buildModel({ u1: user, l1: lang }, { r1: makeLink('r1', 'u1', 'l1') }) as any;
    const errors = collectPersonalizationConflicts(model);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/inputModalities/i);
  });
});

it('detects explanation style conflicts and treats saved style as conversational tone', () => {
  const model = buildModel(
    {
      user: makeBox('user', 'User', [], { presentation: { style: 'formal', explanationStyle: 'direct' } }),
      skill: makeBox('skill', 'Skill', [], {
        presentation: { conversationalTone: 'formal', explanationStyle: 'narrative' },
      }),
    },
    { link: makeLink('link', 'user', 'skill') },
  ) as any;
  expect(collectPersonalizationConflicts(model)).toEqual([expect.stringContaining('explanationStyle')]);
  model.nodes.find((n: Box) => n.id === 'skill').data.personalization.presentation.conversationalTone = 'informal';
  expect(collectPersonalizationConflicts(model)).toHaveLength(2);
});
