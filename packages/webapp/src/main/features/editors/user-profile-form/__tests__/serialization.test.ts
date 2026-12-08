import { describe, it, expect, beforeAll } from 'vitest';
import { diagramBridge, getUserMetaModelV4 } from '@besser/wme';
import type { UMLModel } from '@besser/wme';
import { buildMetamodelTree, MetaTree } from '../metamodel-tree';
import {
  buildUserDiagramModel,
  parseUserDiagramModel,
  parseUserDiagramProfiles,
  createEmptyInstance,
  instanceSignature,
  USER_LINK_TYPE,
  USER_NODE_TYPE,
} from '../model-serialization';
import { Instance } from '../types';
import { flattenUserDiagramForBackend } from '../../../../shared/utils/user-profile-graph';
// A profile saved by develop's gym template (v3): User -> Accessibility -> Disability.
import developParaplegicUser from './fixtures/develop-gym-paraplegic-user.json';

/* ------------------------------------------------------------------ */
/*  A small synthetic metamodel tree (independent of the bridge)       */
/* ------------------------------------------------------------------ */

const syntheticTree: MetaTree = (() => {
  const disability = {
    className: 'Disability',
    classId: 'c-dis',
    attributes: [
      { id: 'a-dis-name', name: 'name', type: 'str' },
      { id: 'a-dis-affects', name: 'affects', type: 'str' },
    ],
    children: [],
  };
  const accessibility = {
    className: 'Accessibility',
    classId: 'c-acc',
    attributes: [],
    children: [{ className: 'Disability', classId: 'c-dis', multiplicity: 'multiple' as const }],
  };
  const personal = {
    className: 'Personal_Information',
    classId: 'c-pi',
    attributes: [{ id: 'a-pi-age', name: 'age', type: 'int' }],
    children: [],
  };
  const user = {
    className: 'User',
    classId: 'c-user',
    attributes: [],
    children: [
      { className: 'Personal_Information', classId: 'c-pi', multiplicity: 'single' as const },
      { className: 'Accessibility', classId: 'c-acc', multiplicity: 'single' as const },
    ],
  };
  return {
    root: user,
    byClassName: { User: user, Personal_Information: personal, Accessibility: accessibility, Disability: disability },
  };
})();

const buildSampleProfile = (tree: MetaTree): Instance => {
  const root = createEmptyInstance(tree.root!);

  // Personal_Information with age >= 18
  const pi = createEmptyInstance(tree.byClassName.Personal_Information);
  pi.attributes[0].operator = '>=';
  pi.attributes[0].value = '18';
  root.children.Personal_Information = [pi];

  // Accessibility with two disabilities
  const acc = createEmptyInstance(tree.byClassName.Accessibility);
  const d1 = createEmptyInstance(tree.byClassName.Disability);
  d1.attributes[0].value = 'Low vision'; // name ==
  d1.attributes[1].value = 'vision'; // affects ==
  const d2 = createEmptyInstance(tree.byClassName.Disability);
  d2.attributes[0].value = 'Hearing loss';
  acc.children.Disability = [d1, d2];
  root.children.Accessibility = [acc];

  return root;
};

const boxesOf = (model: any) => (model.nodes as any[]).filter((n) => n.type === USER_NODE_TYPE);
const rowsOf = (model: any) => boxesOf(model).flatMap((n) => n.data.attributes as any[]);

describe('user-profile-form serialization', () => {
  it('builds a v4 UserDiagram model with the expected boxes, criteria and links', () => {
    const root = buildSampleProfile(syntheticTree);
    const model = buildUserDiagramModel(root, syntheticTree) as any;

    expect(model.version).toBe('4.0.0');
    expect(model.type).toBe('UserDiagram');
    expect(Array.isArray(model.nodes)).toBe(true);
    expect(Array.isArray(model.edges)).toBe(true);

    const boxes = boxesOf(model);
    const rows = rowsOf(model);
    const links = model.edges as any[];

    // User + Personal_Information + Accessibility + 2 Disabilities = 5 boxes
    expect(boxes).toHaveLength(5);
    // Every box is a UserModelName node (criteria live inline, no separate attribute nodes).
    expect(model.nodes).toHaveLength(5);
    // Links: PI, Accessibility, 2 Disabilities = 4 (User is the root, no inbound link)
    expect(links).toHaveLength(4);
    // Every metamodel attribute becomes a row: PI.age(1) + d1(name,affects) + d2(name,affects) = 5
    expect(rows).toHaveLength(5);

    const ageRow = rows.find((r) => r.name === 'age');
    expect(ageRow.attributeOperator).toBe('>=');
    expect(ageRow.value).toBe('18');
    expect(ageRow.attributeId).toBe('a-pi-age');
    expect(ageRow.attributeType).toBe('int');

    // className / classId / icon view are preserved on every box
    expect(boxes.every((b) => typeof b.data.className === 'string')).toBe(true);
    expect(boxes.every((b) => typeof b.data.classId === 'string')).toBe(true);
    expect(boxes.every((b) => b.data.view === 'icon')).toBe(true);
    expect(boxes.every((b) => typeof b.position?.x === 'number' && typeof b.width === 'number')).toBe(true);

    // Links are UserModelLink edges from the container to the part
    expect(links.every((l) => l.type === USER_LINK_TYPE)).toBe(true);
    const userBox = boxes.find((b) => b.data.className === 'User');
    const piBox = boxes.find((b) => b.data.className === 'Personal_Information');
    expect(links.some((l) => l.source === userBox.id && l.target === piBox.id)).toBe(true);
  });

  it('round-trips form state through the model (build -> parse) preserving structure and criteria', () => {
    const original = buildSampleProfile(syntheticTree);
    const model = buildUserDiagramModel(original, syntheticTree);
    const parsed = parseUserDiagramModel(model, syntheticTree);

    expect(instanceSignature(parsed)).toBe(instanceSignature(original));
  });

  it('emits every metamodel attribute as a row even when unset (for manual editing on the canvas)', () => {
    const root = createEmptyInstance(syntheticTree.root!);
    const acc = createEmptyInstance(syntheticTree.byClassName.Accessibility);
    // A disability with no values entered in the form.
    acc.children.Disability = [createEmptyInstance(syntheticTree.byClassName.Disability)];
    root.children.Accessibility = [acc];

    const model = buildUserDiagramModel(root, syntheticTree) as any;
    const boxes = boxesOf(model);
    const rows = rowsOf(model);

    expect(boxes).toHaveLength(3); // User + Accessibility + Disability
    // Disability has 2 metamodel attributes; both appear as rows though unset.
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.name).sort()).toEqual(['affects', 'name']);
    expect(rows.every((r) => !('value' in r))).toBe(true);

    const parsed = parseUserDiagramModel(model, syntheticTree);
    expect(parsed?.children.Accessibility?.[0].children.Disability).toHaveLength(1);
  });

  it('reuses the existing canvas layout for boxes it can match', () => {
    const root = buildSampleProfile(syntheticTree);
    const first = buildUserDiagramModel(root, syntheticTree) as any;
    const piBox = boxesOf(first).find((b) => b.data.className === 'Personal_Information');
    piBox.position = { x: 1234, y: 567 };
    piBox.width = 320;

    const second = buildUserDiagramModel(root, syntheticTree, first) as any;
    const piAgain = boxesOf(second).find((b) => b.data.className === 'Personal_Information');
    expect(piAgain.position).toEqual({ x: 1234, y: 567 });
    expect(piAgain.width).toBe(320);
    // Model identity carried over from the existing diagram.
    expect(second.id).toBe(first.id);
  });

  it('parses values from an editor-serialized v4 model (manually-created shape) without loss', () => {
    // Mimics what the editor stores for a hand-built model: boxes carry
    // className, criterion rows carry a bare name plus comparator / value and
    // the editor's own visibility/attributeType metadata (which parse ignores).
    const model = {
      version: '4.0.0',
      id: 'd1',
      title: 'profile',
      type: 'UserDiagram',
      nodes: [
        {
          id: 'u1',
          type: 'UserModelName',
          position: { x: 0, y: 0 },
          width: 200,
          height: 50,
          data: { name: 'user_1', className: 'User', attributes: [], methods: [] },
        },
        {
          id: 'pi1',
          type: 'UserModelName',
          position: { x: 0, y: 200 },
          width: 200,
          height: 80,
          data: {
            name: 'personal_Information_1',
            className: 'Personal_Information',
            attributes: [
              {
                id: 'a1',
                name: 'age',
                attributeId: 'a-pi-age',
                attributeOperator: '>=',
                value: 30,
                visibility: 'public',
                attributeType: 'str',
              },
            ],
            methods: [],
          },
        },
      ],
      edges: [{ id: 'r1', type: 'UserModelLink', source: 'u1', target: 'pi1', data: {} }],
      assessments: {},
    } as unknown as UMLModel;

    const parsed = parseUserDiagramModel(model, syntheticTree);
    const pi = parsed?.children.Personal_Information?.[0];
    const age = pi?.attributes.find((a) => a.name === 'age');
    expect(age?.value).toBe('30');
    expect(age?.operator).toBe('>=');

    // Re-building from the parsed state keeps the value (no emptying on write-back).
    const rebuilt = buildUserDiagramModel(parsed, syntheticTree) as any;
    const ageRow = rowsOf(rebuilt).find((r) => r.name === 'age');
    expect(ageRow.attributeOperator).toBe('>=');
    expect(ageRow.value).toBe('30');
  });

  it('lifts a legacy v3 payload (separate UserModelAttribute children) before parsing', () => {
    const legacy = {
      version: '3.0.0',
      type: 'UserDiagram',
      size: { width: 800, height: 600 },
      interactive: { elements: {}, relationships: {} },
      assessments: {},
      elements: {
        u1: {
          id: 'u1',
          type: 'UserModelName',
          name: 'user_1',
          className: 'User',
          owner: null,
          bounds: { x: 0, y: 0, width: 200, height: 50 },
          attributes: [],
          methods: [],
        },
        pi1: {
          id: 'pi1',
          type: 'UserModelName',
          name: 'personal_Information_1',
          className: 'Personal_Information',
          owner: null,
          bounds: { x: 0, y: 200, width: 200, height: 80 },
          attributes: ['a1'],
          methods: [],
        },
        a1: {
          id: 'a1',
          type: 'UserModelAttribute',
          name: 'age >= 30',
          owner: 'pi1',
          bounds: { x: 1, y: 240, width: 198, height: 30 },
          attributeId: 'a-pi-age',
          attributeOperator: '>=',
          visibility: 'public',
          attributeType: 'str',
        },
      },
      relationships: {
        r1: {
          id: 'r1',
          type: 'ObjectLink',
          name: '',
          bounds: { x: 0, y: 0, width: 0, height: 0 },
          path: [],
          source: { element: 'u1', direction: 'Right', bounds: { x: 0, y: 0, width: 0, height: 0 } },
          target: { element: 'pi1', direction: 'Left', bounds: { x: 0, y: 0, width: 0, height: 0 } },
        },
      },
    } as unknown as UMLModel;

    const parsed = parseUserDiagramModel(legacy, syntheticTree);
    const age = parsed?.children.Personal_Information?.[0]?.attributes.find((a) => a.name === 'age');
    expect(age?.value).toBe('30');
    expect(age?.operator).toBe('>=');
  });

  it('returns an empty root when the model has no nodes', () => {
    const parsed = parseUserDiagramModel(
      {
        version: '4.0.0',
        id: '',
        title: '',
        type: 'UserDiagram',
        nodes: [],
        edges: [],
        assessments: {},
      } as unknown as UMLModel,
      syntheticTree,
    );
    expect(parsed?.className).toBe('User');
    expect(Object.keys(parsed?.children ?? {})).toHaveLength(0);
  });

  it('returns an empty root for a missing model', () => {
    const parsed = parseUserDiagramModel(null, syntheticTree);
    expect(parsed?.className).toBe('User');
    expect(Object.keys(parsed?.children ?? {})).toHaveLength(0);
  });
});

/* ------------------------------------------------------------------ */
/*  Form edits must not rewrite the rest of the canvas                 */
/* ------------------------------------------------------------------ */

// Live report: "Edit as form" rebuilt the whole diagram on every edit. Nodes not
// reachable from the User root were deleted, every box was re-laid out, and
// boxes were matched by className#ordinal (removing the first Disability moved
// the second one into its place).
describe('buildUserDiagramModel keeps the rest of the canvas', () => {
  const canvas = (): UMLModel => {
    const model = buildUserDiagramModel(buildSampleProfile(syntheticTree), syntheticTree) as any;
    boxesOf(model).forEach((box: any, i: number) => {
      box.position = { x: 1000 + i * 37, y: 500 + i * 11 };
      box.data.name = `${box.data.name}_renamed`;
    });
    model.nodes.push(
      // A box of a class outside the form's tree, and a free-floating second User box.
      {
        id: 'note-1',
        type: USER_NODE_TYPE,
        position: { x: 7, y: 9 },
        width: 200,
        height: 50,
        data: { name: 'x', className: 'Outside' },
      },
      {
        id: 'user-2',
        type: USER_NODE_TYPE,
        position: { x: 70, y: 90 },
        width: 200,
        height: 50,
        data: { name: 'other', className: 'User' },
      },
    );
    model.edges.push({
      id: 'free-link',
      type: USER_LINK_TYPE,
      source: 'user-2',
      target: 'note-1',
      data: { points: [] },
    });
    return model;
  };

  it('keeps nodes and links the form does not own, with their positions', () => {
    const existing = canvas() as any;
    const state = parseUserDiagramProfiles(existing, syntheticTree);
    state[0].children.Personal_Information[0].attributes[0].value = '21';
    const rebuilt = buildUserDiagramModel(state, syntheticTree, existing) as any;

    expect(rebuilt.nodes.find((n: any) => n.id === 'note-1')?.position).toEqual({ x: 7, y: 9 });
    expect(rebuilt.nodes.find((n: any) => n.id === 'user-2')?.position).toEqual({ x: 70, y: 90 });
    expect(rebuilt.edges.some((e: any) => e.id === 'free-link')).toBe(true);
  });

  it('leaves every owned box where it was, under the same id and name', () => {
    const existing = canvas() as any;
    const state = parseUserDiagramProfiles(existing, syntheticTree);
    state[0].children.Personal_Information[0].attributes[0].value = '21';
    const rebuilt = buildUserDiagramModel(state, syntheticTree, existing) as any;

    for (const before of boxesOf(existing)) {
      const after = rebuilt.nodes.find((n: any) => n.id === before.id);
      expect(after?.position).toEqual(before.position);
      expect(after?.data.name).toBe(before.data.name);
    }
    expect(rebuilt.nodes).toHaveLength(existing.nodes.length);
    expect(rebuilt.edges).toHaveLength(existing.edges.length);
  });

  it('matches boxes by id: removing the first Disability keeps the second one in place', () => {
    const existing = canvas() as any;
    const state = parseUserDiagramProfiles(existing, syntheticTree);
    const acc = state[0].children.Accessibility[0];
    const second = acc.children.Disability[1];
    const secondBefore = existing.nodes.find((n: any) => n.id === second.boxId);
    acc.children.Disability = [second];

    const rebuilt = buildUserDiagramModel(state, syntheticTree, existing) as any;
    const disabilities = boxesOf(rebuilt).filter((b: any) => b.data.className === 'Disability');
    expect(disabilities).toHaveLength(1);
    expect(disabilities[0].id).toBe(secondBefore.id);
    expect(disabilities[0].position).toEqual(secondBefore.position);
  });

  it('gives a newly added part the next free name and a spot that overlaps nothing', () => {
    const existing = canvas() as any;
    // disability_1 and disability_2 are on the canvas.
    boxesOf(existing).forEach((box: any) => {
      box.data.name = box.data.name.replace('_renamed', '');
    });
    const state = parseUserDiagramProfiles(existing, syntheticTree);
    state[0].children.Accessibility[0].children.Disability.push(
      createEmptyInstance(syntheticTree.byClassName.Disability),
    );

    const rebuilt = buildUserDiagramModel(state, syntheticTree, existing) as any;
    const added = rebuilt.nodes.find((n: any) => !existing.nodes.some((e: any) => e.id === n.id));
    expect(added.data.name).toBe('disability_3');
    const overlaps = rebuilt.nodes.some(
      (n: any) =>
        n !== added &&
        Math.abs(n.position.x - added.position.x) < 200 &&
        Math.abs(n.position.y - added.position.y) < 50,
    );
    expect(overlaps).toBe(false);
  });
});

/* ------------------------------------------------------------------ */
/*  Metamodel-tree derivation against the real shipped metamodel       */
/* ------------------------------------------------------------------ */

describe('buildMetamodelTree (real metamodel)', () => {
  let tree: MetaTree;

  beforeAll(() => {
    diagramBridge.setClassDiagramData(getUserMetaModelV4());
    tree = buildMetamodelTree();
  });

  it('flattens hidden containers: User directly parents Disability/Skill/Language/Education', () => {
    expect(tree.root?.className).toBe('User');
    const parts = tree.root!.children.map((c) => c.className).sort();
    // Accessibility/Competence are hidden grouping containers — dropped from
    // User's direct children and replaced by their own children (repeatable).
    expect(parts).toEqual(
      ['Culture', 'Disability', 'Education', 'Goal', 'Language', 'Personal_Information', 'Skill'].sort(),
    );
    expect(parts).not.toContain('Accessibility');
    expect(parts).not.toContain('Competence');
    // The hoisted children keep their repeatable multiplicity.
    ['Disability', 'Skill', 'Language', 'Education'].forEach((name) => {
      expect(tree.root!.children.find((c) => c.className === name)!.multiplicity).toBe('multiple');
    });
  });

  it('round-trips a profile with Disability + Skill directly under User (flat tree)', () => {
    const root = createEmptyInstance(tree.root!);
    root.children.Disability = [createEmptyInstance(tree.byClassName.Disability)];
    root.children.Skill = [createEmptyInstance(tree.byClassName.Skill)];

    const model = buildUserDiagramModel(root, tree);
    const parsed = parseUserDiagramModel(model, tree);
    expect(instanceSignature(parsed)).toBe(instanceSignature(root));
    // The form model draws them flat (no Accessibility/Competence box on canvas).
    const classNames = boxesOf(model).map((b) => b.data.className);
    expect(classNames).toContain('Disability');
    expect(classNames).toContain('Skill');
    expect(classNames).not.toContain('Accessibility');
    expect(classNames).not.toContain('Competence');
  });

  it('nests Disability (repeatable) under Accessibility', () => {
    const accessibility = tree.byClassName.Accessibility;
    const disabilityRef = accessibility.children.find((c) => c.className === 'Disability');
    expect(disabilityRef).toBeDefined();
    expect(disabilityRef!.multiplicity).toBe('multiple');
  });

  it('nests Skill / Language / Education (repeatable) under Competence', () => {
    const competence = tree.byClassName.Competence;
    const childNames = competence.children.map((c) => c.className).sort();
    expect(childNames).toEqual(['Education', 'Language', 'Skill']);
    competence.children.forEach((c) => expect(c.multiplicity).toBe('multiple'));
  });

  it('resolves enumeration attributes to their literal values', () => {
    const affects = tree.byClassName.Disability.attributes.find((a) => a.name === 'affects');
    expect(affects?.type).toBe('AspectsEnum');
    expect(affects?.enumValues && affects.enumValues.length).toBeGreaterThan(0);

    const religion = tree.byClassName.Culture.attributes.find((a) => a.name === 'religion');
    expect(religion?.enumValues).toContain('Islam');
  });

  it('leaves primitive attributes without enum values', () => {
    const age = tree.byClassName.Personal_Information.attributes.find((a) => a.name === 'age');
    expect(age?.type).toBe('int');
    expect(age?.enumValues).toBeUndefined();

    const lastName = tree.byClassName.Personal_Information.attributes.find((a) => a.name === 'lastName');
    expect(lastName?.enumValues).toBeUndefined();
  });

  it('keeps enumerations out of the part tree', () => {
    expect(Object.keys(tree.byClassName).some((n) => n.endsWith('Enum'))).toBe(false);
  });

  it('seeds the bridge with the metamodel when it holds an unrelated class diagram', () => {
    diagramBridge.setClassDiagramData({ nodes: [], edges: [] });
    const rebuilt = buildMetamodelTree();
    expect(rebuilt.root?.className).toBe('User');
    expect(rebuilt.root!.children.length).toBeGreaterThan(0);
  });
});

/* ------------------------------------------------------------------ */
/*  Multiple profiles on one canvas                                    */
/* ------------------------------------------------------------------ */

describe('user-profile-form multi-profile serialization', () => {
  const namedTree: MetaTree = {
    ...syntheticTree,
    root: { ...syntheticTree.root!, attributes: [{ id: 'a-user-name', name: 'name', type: 'str' }] },
  };
  namedTree.byClassName = { ...syntheticTree.byClassName, User: namedTree.root! };

  const namedRoot = (name: string): Instance => {
    const root = createEmptyInstance(namedTree.root!);
    root.attributes[0].value = name;
    return root;
  };
  const usersOf = (model: any) => boxesOf(model).filter((b) => b.data.className === 'User');

  it('emits several Users into one model and parses them back as separate profiles', () => {
    const a = namedRoot('Alice');
    const pa = createEmptyInstance(namedTree.byClassName.Personal_Information);
    pa.attributes[0].operator = '>=';
    pa.attributes[0].value = '18';
    a.children.Personal_Information = [pa];
    const b = namedRoot('Bob');

    const model = buildUserDiagramModel([a, b], namedTree) as any;
    expect(usersOf(model)).toHaveLength(2);
    // The root box is labelled with the profile name.
    expect(
      usersOf(model)
        .map((u) => u.data.name)
        .sort(),
    ).toEqual(['Alice', 'Bob']);

    const profiles = parseUserDiagramProfiles(model, namedTree);
    expect(profiles).toHaveLength(2);
    expect(profiles.map(instanceSignature).sort()).toEqual([instanceSignature(a), instanceSignature(b)].sort());
  });

  it('does not stack profiles: each root User gets a distinct x position', () => {
    const model = buildUserDiagramModel([namedRoot('Alice'), namedRoot('Bob')], namedTree) as any;
    expect(new Set(usersOf(model).map((u) => u.position.x)).size).toBe(2);
  });

  it('preserves both root identities when another profile gains a box', () => {
    const before = buildUserDiagramModel([namedRoot('Alice'), namedRoot('Bob')], namedTree) as any;
    const profiles = parseUserDiagramProfiles(before, namedTree);
    const bobId = profiles[1].boxId!;
    profiles[0].children.Accessibility = [createEmptyInstance(namedTree.byClassName.Accessibility)];
    const after = buildUserDiagramModel(profiles, namedTree, before) as any;
    expect(after.nodes.find((n: any) => n.id === bobId)?.data.className).toBe('User');
    expect(parseUserDiagramProfiles(after, namedTree)[1].boxId).toBe(bobId);
  });

  it('keeps a box shared between two Users as a single node on round-trip', () => {
    const box = (id: string, className: string, rows: any[] = []) => ({
      id,
      type: USER_NODE_TYPE,
      position: { x: 0, y: 0 },
      width: 200,
      height: 50,
      data: { name: `${className.toLowerCase()}_${id}`, className, attributes: rows, methods: [] },
    });
    const model = {
      version: '4.0.0',
      id: 'd',
      title: '',
      type: 'UserDiagram',
      nodes: [
        box('u1', 'User', [{ id: 'u1n', name: 'name', value: 'Alice', attributeOperator: '==' }]),
        box('u2', 'User', [{ id: 'u2n', name: 'name', value: 'Bob', attributeOperator: '==' }]),
        box('shared', 'Accessibility'),
      ],
      edges: [
        { id: 'r1', type: USER_LINK_TYPE, source: 'u1', target: 'shared', data: { points: [] } },
        { id: 'r2', type: USER_LINK_TYPE, source: 'u2', target: 'shared', data: { points: [] } },
      ],
      assessments: {},
    } as unknown as UMLModel;

    const profiles = parseUserDiagramProfiles(model, namedTree);
    expect(profiles).toHaveLength(2);
    // The shared box shows up under each profile (same backing box id).
    expect(profiles.map((p) => p.children.Accessibility?.[0].boxId)).toEqual(['shared', 'shared']);

    // Re-emitting must not duplicate the shared box, and both Users keep their link.
    const rebuilt = buildUserDiagramModel(profiles, namedTree, model) as any;
    const accBoxes = boxesOf(rebuilt).filter((b) => b.data.className === 'Accessibility');
    expect(accBoxes).toHaveLength(1);
    const touching = rebuilt.edges.filter((e: any) => e.source === 'shared' || e.target === 'shared');
    expect(touching.map((e: any) => e.id).sort()).toEqual(['r1', 'r2']);
  });
});

/* ------------------------------------------------------------------ */
/*  Personalization specs round-trip on both element levels            */
/* ------------------------------------------------------------------ */

describe('user-profile-form personalization round-trip', () => {
  it('preserves profile-level and attribute-level specs through build -> parse', () => {
    const root = createEmptyInstance(syntheticTree.root!);
    root.personalization = { presentation: { languageComplexity: 'simple', useAbbreviations: true } };

    const pi = createEmptyInstance(syntheticTree.byClassName.Personal_Information);
    pi.attributes[0].operator = '>=';
    pi.attributes[0].value = '18';
    pi.attributes[0].personalization = {
      presentation: { size: 18, font: 'serif' },
      modality: { outputModalities: ['voice'], voiceSpeed: 0.9 },
    } as any;
    root.children.Personal_Information = [pi];

    const model = buildUserDiagramModel(root, syntheticTree) as any;

    // Specs are written onto the box and the criterion row.
    const userBox = boxesOf(model).find((b) => b.data.className === 'User');
    expect(userBox.data.personalization).toEqual(root.personalization);
    expect(rowsOf(model).find((r) => r.name === 'age').personalization).toEqual(pi.attributes[0].personalization);

    // And they survive the parse back into form state.
    const parsed = parseUserDiagramModel(model, syntheticTree);
    expect(parsed?.personalization).toEqual(root.personalization);
    const parsedAge = parsed?.children.Personal_Information?.[0].attributes.find((a) => a.name === 'age');
    expect(parsedAge?.personalization).toEqual(pi.attributes[0].personalization);
    expect(instanceSignature(parsed)).toBe(instanceSignature(root));
  });

  it('keeps an attribute-level spec even when the criterion value is empty', () => {
    const root = createEmptyInstance(syntheticTree.root!);
    const pi = createEmptyInstance(syntheticTree.byClassName.Personal_Information);
    pi.attributes[0].personalization = { presentation: { contrast: 'high' } };
    root.children.Personal_Information = [pi];

    const parsed = parseUserDiagramModel(buildUserDiagramModel(root, syntheticTree), syntheticTree);
    const parsedAge = parsed?.children.Personal_Information?.[0].attributes.find((a) => a.name === 'age');
    expect(parsedAge?.personalization).toEqual({ presentation: { contrast: 'high' } });
    expect(instanceSignature(parsed)).toBe(instanceSignature(root));
  });

  it('drops a cleared box spec from the node on the next write', () => {
    const root = createEmptyInstance(syntheticTree.root!);
    root.personalization = { presentation: { contrast: 'high' } };
    const first = buildUserDiagramModel(root, syntheticTree);
    root.personalization = undefined;
    const second = buildUserDiagramModel(root, syntheticTree, first) as any;
    expect('personalization' in boxesOf(second)[0].data).toBe(false);
  });

  it('instanceSignature changes iff a spec changes', () => {
    const a = createEmptyInstance(syntheticTree.root!);
    const b = createEmptyInstance(syntheticTree.root!);
    expect(instanceSignature(a)).toBe(instanceSignature(b));

    b.personalization = { presentation: { sentenceLength: 'concise' } };
    expect(instanceSignature(a)).not.toBe(instanceSignature(b));

    a.personalization = { presentation: { sentenceLength: 'concise' } };
    expect(instanceSignature(a)).toBe(instanceSignature(b));
  });
});

/* ------------------------------------------------------------------ */
/*  A develop-era (v3) profile with hidden containers on the canvas    */
/* ------------------------------------------------------------------ */

describe('user-profile-form round-trip of a develop-era profile (hidden containers on the canvas)', () => {
  let tree: MetaTree;

  beforeAll(() => {
    diagramBridge.setClassDiagramData(getUserMetaModelV4());
    tree = buildMetamodelTree();
  });

  const byClass = (model: any, cn: string) => boxesOf(model).filter((b) => b.data.className === cn);
  const criteriaOf = (box: any) =>
    (box.data.attributes as any[])
      .map((r) => {
        const m = String(r.name).match(/^(.*?)\s*(?:==|=)\s*(.*)$/);
        const name = (m ? m[1] : r.name).trim();
        const value =
          r.value !== undefined && r.value !== null && String(r.value) !== '' ? String(r.value) : m ? m[2] : '';
        return value ? `${name} = ${value}` : '';
      })
      .filter(Boolean)
      .sort();
  const linked = (model: any, a: string, b: string) =>
    model.edges.some((e: any) => (e.source === a && e.target === b) || (e.source === b && e.target === a));

  it('parses the Disability behind the Accessibility box', () => {
    const [profile] = parseUserDiagramProfiles(developParaplegicUser as unknown as UMLModel, tree);
    const disabilities = profile.children.Disability ?? [];
    expect(disabilities).toHaveLength(1);
    expect(disabilities[0].attributes.find((a) => a.name === 'name')?.value).toBe('Paraplegia');
  });

  it('keeps the Accessibility and Disability boxes when an unrelated field is edited', () => {
    const existing = developParaplegicUser as unknown as UMLModel;
    const [profile] = parseUserDiagramProfiles(existing, tree);
    profile.attributes.find((a) => a.name === 'name')!.value = 'Paraplegic';

    const written = buildUserDiagramModel([profile], tree, existing) as any;
    const before = parseUserDiagramProfiles(existing, tree);
    expect(before).toHaveLength(1);

    expect(
      boxesOf(written)
        .map((b) => b.data.className)
        .sort(),
    ).toEqual(['Accessibility', 'Disability', 'User']);
    const [user] = byClass(written, 'User');
    const [acc] = byClass(written, 'Accessibility');
    const [dis] = byClass(written, 'Disability');
    expect(criteriaOf(dis)).toContain('name = Paraplegia');
    expect(criteriaOf(user)).toEqual(['name = Paraplegic']);
    // Same nesting as before: User - Accessibility - Disability, no shortcut link.
    expect(linked(written, user.id, acc.id)).toBe(true);
    expect(linked(written, acc.id, dis.id)).toBe(true);
    expect(linked(written, user.id, dis.id)).toBe(false);
    // The Accessibility box keeps its icon.
    expect(typeof acc.data.icon).toBe('string');

    // And the written model parses back to the same profile.
    const [reparsed] = parseUserDiagramProfiles(written as UMLModel, tree);
    expect(instanceSignature(reparsed)).toBe(instanceSignature(profile));
  });

  it('puts a Disability added in the form under the existing Accessibility box', () => {
    const existing = JSON.parse(JSON.stringify(developParaplegicUser));
    const [profile] = parseUserDiagramProfiles(existing, tree);
    const added = createEmptyInstance(tree.byClassName.Disability);
    added.attributes.find((a) => a.name === 'name')!.value = 'Blindness';
    profile.children.Disability = [...(profile.children.Disability ?? []), added];

    const written = buildUserDiagramModel([profile], tree, existing) as any;
    const flat = flattenUserDiagramForBackend(written);
    const users = byClass(flat, 'User');
    const accs = byClass(flat, 'Accessibility');
    const dis = byClass(flat, 'Disability');
    // One Accessibility per User, or the backend rejects Accessibility_end 0..1.
    expect(users).toHaveLength(1);
    expect(accs).toHaveLength(1);
    expect(dis).toHaveLength(2);
    expect(linked(flat, users[0].id, accs[0].id)).toBe(true);
    dis.forEach((d) => expect(linked(flat, accs[0].id, d.id)).toBe(true));
  });

  it('drops the Accessibility box when its develop-era profile is removed in the form', () => {
    const existing = JSON.parse(JSON.stringify(developParaplegicUser));
    const [profile] = parseUserDiagramProfiles(existing, tree);
    const other = createEmptyInstance(tree.root!);
    other.attributes.find((a) => a.name === 'name')!.value = 'Other';
    const step1 = buildUserDiagramModel([profile, other], tree, existing) as any;
    const step2 = buildUserDiagramModel([other], tree, step1) as any;

    expect(step2.nodes.map((n: any) => n.data.className)).toEqual(['User']);
    expect(step2.edges).toHaveLength(0);
  });
});
