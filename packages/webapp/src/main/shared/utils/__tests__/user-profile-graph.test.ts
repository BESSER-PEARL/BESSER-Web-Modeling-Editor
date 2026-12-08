import { describe, it, expect } from 'vitest';
import type { UMLModel } from '@besser/wme';
import {
  splitUserDiagramIntoProfiles,
  readUserBoxName,
  uniquifyNames,
  uniquifyUserModelNames,
  mergeSingletonBoxes,
  flattenUserDiagramForBackend,
  reinjectHiddenContainers,
  applyGoalDefaults,
} from '../user-profile-graph';
import { collectPersonalizationConflicts } from '../validate-user-profile-personalization';
import { box, link, nodeById, row, userDiagram, type Row } from './userDiagramFixtures';

/* ------------------------------------------------------------------ */
/*  Model builders (v4: rows inline on the box, UserModelLink edges)   */
/* ------------------------------------------------------------------ */

/** A row from a criterion string: `name = Alice`, `age >= 18`. */
const crit = (id: string, criterion: string, extra: Partial<Row> = {}): Row => {
  const m = criterion.match(/^(.*?)\s*(<=|>=|==|=|<|>)\s*(.*)$/);
  if (!m) return row(id, criterion.trim(), undefined, extra);
  return row(id, m[1].trim(), m[3].trim(), { attributeOperator: m[2] === '=' ? '==' : m[2], ...extra });
};

/** A box named after its class in lower case (the palette default before uniquification). */
const userBox = (id: string, className: string, rows: Row[] = [], personalization?: unknown) =>
  box(id, className, { name: className.toLowerCase(), rows, personalization });

const ids = (m: any) => (m.nodes as any[]).map((n) => n.id).sort();
const boxIdsOf = (m: any) =>
  (m.nodes as any[])
    .filter((n) => n.type === 'UserModelName')
    .map((n) => n.id)
    .sort();
const criteria = (b: any) =>
  (b.data.attributes as any[]).map((r) =>
    `${r.name} ${r.attributeOperator === '==' ? '=' : r.attributeOperator} ${r.value ?? ''}`.trim(),
  );

/* ------------------------------------------------------------------ */
/*  Tests                                                              */
/* ------------------------------------------------------------------ */

describe('splitUserDiagramIntoProfiles', () => {
  it('keeps every original personalization rule when backend conversion merges boxes', () => {
    const rootSpec = { gui: { modality: { readAloud: true } } };
    const firstSpec = { presentation: { font: 'serif' } };
    const secondSpec = { presentation: { size: 20 } };
    const ageSpec = { content: { adaptContentToUserProfile: true } };
    const model = userDiagram(
      [
        userBox('u1', 'User', [], rootSpec),
        userBox('p1', 'Personal_Information', [crit('a1', 'age >= 18', { personalization: ageSpec })], firstSpec),
        userBox('p2', 'Personal_Information', [crit('a2', 'nationality = French')], secondSpec),
      ],
      [link('r1', 'u1', 'p1'), link('r2', 'u1', 'p2')],
    );
    const flattened = flattenUserDiagramForBackend(model);
    const rules = nodeById(flattened, 'p0_u1').data.profilePersonalizationRules;
    expect(rules).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ source: 'profile', elementId: 'u1', rules: rootSpec }),
        expect.objectContaining({ source: 'box', elementId: 'p1', rules: firstSpec }),
        expect.objectContaining({ source: 'box', elementId: 'p2', rules: secondSpec }),
        expect.objectContaining({ source: 'attribute', elementId: 'a1', attribute: 'age', rules: ageSpec }),
      ]),
    );
    expect(nodeById(model, 'u1').data.profilePersonalizationRules).toBeUndefined();
  });

  it('splits two Users sharing a box into two profiles that both contain the shared box', () => {
    // u1 --- culture (shared) --- u2 ;  u1 also owns pi1
    const model = userDiagram(
      [
        userBox('u1', 'User', [crit('u1name', 'name = Alice')]),
        userBox('u2', 'User', [crit('u2name', 'name = Bob')]),
        userBox('culture', 'Culture', [crit('crel', 'religion = Islam')]),
        userBox('pi1', 'Personal_Information', [crit('age', 'age >= 18')]),
      ],
      [link('r1', 'u1', 'culture'), link('r2', 'u2', 'culture'), link('r3', 'u1', 'pi1')],
    );

    const profiles = splitUserDiagramIntoProfiles(model);
    expect(profiles).toHaveLength(2);

    const byRoot = Object.fromEntries(profiles.map((p) => [p.rootBoxId, p]));
    const alice = byRoot.u1;
    const bob = byRoot.u2;

    expect(alice.name).toBe('Alice');
    expect(bob.name).toBe('Bob');

    // Shared culture box is present in BOTH profiles (not duplicated away).
    expect(boxIdsOf(alice.model)).toEqual(['culture', 'pi1', 'u1']);
    expect(boxIdsOf(bob.model)).toEqual(['culture', 'u2']);
  });

  it('treats other Users as walls: two Users linked only through each other do not merge', () => {
    // u1 --- u2 : traversal from u1 must not cross into u2's subgraph.
    const model = userDiagram(
      [userBox('u1', 'User'), userBox('u2', 'User'), userBox('pi', 'Personal_Information')],
      [link('r1', 'u1', 'u2'), link('r2', 'u2', 'pi')],
    );

    const profiles = splitUserDiagramIntoProfiles(model);
    const byRoot = Object.fromEntries(profiles.map((p) => [p.rootBoxId, p]));

    // u1's profile is just u1 (the wall stops it reaching pi through u2).
    expect(boxIdsOf(byRoot.u1.model)).toEqual(['u1']);
    // u2 reaches pi normally.
    expect(boxIdsOf(byRoot.u2.model)).toEqual(['pi', 'u2']);
  });

  it('includes each member box with its rows, icon and legacy child nodes, and only in-profile links', () => {
    const legacyRow = {
      id: 'u1legacy',
      type: 'UserModelAttribute',
      parentId: 'u1',
      position: { x: 0, y: 0 },
      data: { name: 'name = Alice' },
    } as any;
    const model = userDiagram(
      [
        box('u1', 'User', { name: 'user', rows: [crit('u1name', 'name = Alice')], icon: '<svg/>' }),
        legacyRow,
        userBox('pi', 'Personal_Information', [crit('age', 'age >= 18')]),
        // A stray User + box that must not leak into u1's profile.
        userBox('u2', 'User'),
        userBox('other', 'Personal_Information'),
      ],
      [link('r1', 'u1', 'pi'), link('r2', 'u2', 'other')],
    );

    const [alice] = splitUserDiagramIntoProfiles(model);
    expect(ids(alice.model)).toEqual(['pi', 'u1', 'u1legacy']);
    expect(nodeById(alice.model, 'u1').data.icon).toBe('<svg/>');
    expect(criteria(nodeById(alice.model, 'pi'))).toEqual(['age >= 18']);

    // Only the u1<->pi link survives; the u2<->other link is excluded.
    expect((alice.model as any).edges.map((e: any) => e.id)).toEqual(['r1']);
  });

  it('de-dups duplicate box names within a profile (backend rejects duplicate object names)', () => {
    // A User linked to two Personal_Information boxes that both carry the
    // palette default name `personal_information` — a model saved before
    // create-time uniquification. The emitted sub-model must rename the clash.
    const model = userDiagram(
      [userBox('u1', 'User'), userBox('pi1', 'Personal_Information'), userBox('pi2', 'Personal_Information')],
      [link('r1', 'u1', 'pi1'), link('r2', 'u1', 'pi2')],
    );

    const [profile] = splitUserDiagramIntoProfiles(model);
    const names = (profile.model as any).nodes.map((n: any) => n.data.name);
    // All box names are distinct.
    expect(new Set(names).size).toBe(names.length);

    // The original canvas model is untouched (we clone on rename).
    expect(nodeById(model, 'pi1').data.name).toBe('personal_information');
    expect(nodeById(model, 'pi2').data.name).toBe('personal_information');
  });

  it('returns [] when the model has no User box', () => {
    expect(splitUserDiagramIntoProfiles(userDiagram([userBox('pi', 'Personal_Information')]))).toEqual([]);
  });

  it('reads an empty name when the User has no name attribute', () => {
    const [p] = splitUserDiagramIntoProfiles(userDiagram([userBox('u1', 'User')]));
    expect(p.name).toBe('');
  });
});

describe('readUserBoxName', () => {
  it('reads the value of the sibling name criterion', () => {
    expect(readUserBoxName(userBox('u1', 'User', [crit('n', 'name = Claire')]))).toBe('Claire');
    // A legacy row that embeds the value in its name.
    expect(readUserBoxName(userBox('u1', 'User', [row('n', 'name = Claire')]))).toBe('Claire');
  });

  it('returns empty string when no name attribute is present', () => {
    expect(readUserBoxName(userBox('u1', 'User', [crit('x', 'age >= 18')]))).toBe('');
  });

  it('reads a legacy standalone name node parented to the box', () => {
    const legacy = { id: 'n', type: 'UserModelAttribute', parentId: 'u1', data: { name: 'name = Dana' } };
    expect(readUserBoxName(userBox('u1', 'User'), [legacy])).toBe('Dana');
  });
});

describe('uniquifyUserModelNames', () => {
  it('gives every UserModelName box a diagram-wide-unique name', () => {
    // Two Users + two Personal_Information boxes, all at the palette default.
    const model = userDiagram([
      box('u1', 'User', { name: 'user_1' }),
      box('u2', 'User', { name: 'user_1' }),
      box('pi1', 'Personal_Information', { name: 'personal_Information_1', rows: [crit('a1', 'age >= 18')] }),
      box('pi2', 'Personal_Information', { name: 'personal_Information_1' }),
    ]);

    const out = uniquifyUserModelNames(model);
    const names = out.nodes.map((n: any) => n.data.name).sort();
    expect(names).toEqual(['personal_Information_1', 'personal_Information_2', 'user_1', 'user_2']);
    // Rows are untouched.
    expect(criteria(nodeById(out, 'pi1'))).toEqual(['age >= 18']);
    // Input model is not mutated (pure).
    expect(nodeById(model, 'u2').data.name).toBe('user_1');
  });

  it('returns the same reference when nothing collides (no needless clone)', () => {
    const model = userDiagram([box('u1', 'User', { name: 'user_1' })]);
    expect(uniquifyUserModelNames(model)).toBe(model);
  });

  it('passes non-UserDiagram models through untouched', () => {
    const model = { type: 'ClassDiagram', nodes: [], edges: [] } as any;
    expect(uniquifyUserModelNames(model)).toBe(model);
    expect(uniquifyUserModelNames(null)).toBe(null);
  });
});

describe('mergeSingletonBoxes', () => {
  const boxIdsOfClass = (m: any, className: string) =>
    (m.nodes as any[]).filter((n) => n.type === 'UserModelName' && n.data.className === className).map((n) => n.id);

  it('fuses same-parent siblings of a single-cardinality class (age + nationality → one Personal_Information)', () => {
    // u1 --- piAge (Personal_Information: age)   [both 0..1 children of User]
    //    \--- piNat (Personal_Information: nationality)
    const legacyNatIcon = { id: 'natIcon', type: 'UserModelIcon', parentId: 'piNat', data: {} } as any;
    const model = userDiagram(
      [
        userBox('u1', 'User'),
        userBox('piAge', 'Personal_Information', [crit('age', 'age >= 18')]),
        userBox('piNat', 'Personal_Information', [crit('nat', 'nationality_iso3166 = FR')]),
        legacyNatIcon,
      ],
      [link('r1', 'u1', 'piAge'), link('r2', 'u1', 'piNat')],
    );

    const out = mergeSingletonBoxes(model);

    // The two Personal_Information boxes collapse into one.
    const piBoxes = boxIdsOfClass(out, 'Personal_Information');
    expect(piBoxes).toHaveLength(1);

    // The surviving box carries BOTH criteria.
    expect(criteria(nodeById(out, piBoxes[0])).sort()).toEqual(['age >= 18', 'nationality_iso3166 = FR']);
    // A legacy child node follows its box.
    expect(nodeById(out, 'natIcon').parentId).toBe(piBoxes[0]);

    // Only one User→Personal_Information link survives (the duplicate is dropped).
    expect(out.edges).toHaveLength(1);

    // Input model is untouched (pure).
    expect(boxIdsOfClass(model, 'Personal_Information')).toHaveLength(2);
    expect(criteria(nodeById(model, 'piAge'))).toEqual(['age >= 18']);
    expect(legacyNatIcon.parentId).toBe('piNat');
  });

  it('merges complementary rules and rejects only fields set to different values', () => {
    const a = userBox('a', 'Personal_Information', [], {
      presentation: { size: 20 },
      gui: { presentation: { color: 'red' } },
    });
    const b = userBox('b', 'Personal_Information', [], {
      presentation: { contrast: 'high' },
      gui: { presentation: { size: 'large' } },
    });
    const model = userDiagram([userBox('u1', 'User'), a, b], [link('r1', 'u1', 'a'), link('r2', 'u1', 'b')]);
    expect(nodeById(mergeSingletonBoxes(model), 'a').data.personalization).toEqual({
      presentation: { size: 20, contrast: 'high' },
      gui: { presentation: { color: 'red', size: 'large' } },
    });
    expect((a.data as any).personalization.presentation).toEqual({ size: 20 });
    (b.data as any).personalization.presentation.size = 24;
    expect(() => mergeSingletonBoxes(model)).toThrow('presentation.size');
  });

  it('merges two chips that set the same field to the same value (age + nationality both GUI size large)', () => {
    // Same value on two boxes is not a conflict for the validator, so the merge
    // must accept it too; otherwise validation/export/deploy fail with a raw error.
    const model = userDiagram(
      [
        userBox('u1', 'User'),
        userBox('a', 'Personal_Information', [], {
          gui: { presentation: { size: 'large' } },
          modality: { inputModalities: ['text', 'speech'] },
        }),
        userBox('b', 'Personal_Information', [], {
          gui: { presentation: { size: 'large' } },
          modality: { inputModalities: ['speech', 'text'] },
        }),
      ],
      [link('r1', 'u1', 'a'), link('r2', 'u1', 'b')],
    );
    expect(collectPersonalizationConflicts(model)).toEqual([]);
    expect(nodeById(mergeSingletonBoxes(model), 'a').data.personalization).toEqual({
      gui: { presentation: { size: 'large' } },
      modality: { inputModalities: ['text', 'speech'] },
    });
    expect(() => flattenUserDiagramForBackend(model)).not.toThrow();
  });

  it('treats a GUI value the validator ignores ("original", "") as unset when merging', () => {
    const model = userDiagram(
      [
        userBox('u1', 'User'),
        userBox('a', 'Personal_Information', [], { gui: { presentation: { size: 'original', color: '' } } }),
        userBox('b', 'Personal_Information', [], { gui: { presentation: { size: 'large', color: 'red' } } }),
      ],
      [link('r1', 'u1', 'a'), link('r2', 'u1', 'b')],
    );
    expect(collectPersonalizationConflicts(model)).toEqual([]);
    expect(nodeById(mergeSingletonBoxes(model), 'a').data.personalization).toEqual({
      gui: { presentation: { size: 'large', color: 'red' } },
    });
  });

  it('leaves different values on singleton siblings to the validator, which reports them', () => {
    const model = userDiagram(
      [
        userBox('u1', 'User'),
        userBox('a', 'Personal_Information', [], { gui: { presentation: { size: 'large' } } }),
        userBox('b', 'Personal_Information', [], { gui: { presentation: { size: 'small' } } }),
      ],
      [link('r1', 'u1', 'a'), link('r2', 'u1', 'b')],
    );
    expect(collectPersonalizationConflicts(model)).toEqual([expect.stringContaining('size (GUI presentation)')]);
  });

  it('does NOT fuse a repeatable (0..*) child class (two Skills stay two objects)', () => {
    // u1 --- comp (Competence) --- skill1, skill2   [Competence→Skill is 0..*]
    const model = userDiagram(
      [userBox('u1', 'User'), userBox('comp', 'Competence'), userBox('s1', 'Skill'), userBox('s2', 'Skill')],
      [link('r1', 'u1', 'comp'), link('r2', 'comp', 's1'), link('r3', 'comp', 's2')],
    );
    const out = mergeSingletonBoxes(model);
    expect(boxIdsOfClass(out, 'Skill')).toHaveLength(2);
    // Nothing to merge -> same reference returned (pure, no needless clone).
    expect(out).toBe(model);
  });

  it('returns the same reference when there is nothing to merge', () => {
    const model = userDiagram([userBox('u1', 'User'), userBox('pi', 'Personal_Information')], [link('r1', 'u1', 'pi')]);
    expect(mergeSingletonBoxes(model)).toBe(model);
  });

  it('passes non-UserDiagram models through untouched', () => {
    const model = { type: 'ClassDiagram', nodes: [], edges: [] } as any;
    expect(mergeSingletonBoxes(model)).toBe(model);
  });
});

describe('flattenUserDiagramForBackend', () => {
  const boxes = (m: any) => (m.nodes as any[]).filter((n) => n.type === 'UserModelName');
  const ofClass = (m: any, cn: string) => boxes(m).filter((b) => b.data.className === cn);

  it('gives each User a private copy of a shared box (one owner per object)', () => {
    // u1 --- culture (shared) --- u2 : Culture is a 0..1 child of User.
    const model = userDiagram(
      [
        userBox('u1', 'User', [crit('u1n', 'name = Alice')]),
        userBox('u2', 'User', [crit('u2n', 'name = Bob')]),
        userBox('culture', 'Culture'),
      ],
      [link('r1', 'u1', 'culture'), link('r2', 'u2', 'culture')],
    );

    const out = flattenUserDiagramForBackend(model);

    // Two Users + one private Culture each = 2 User boxes + 2 Culture boxes.
    expect(ofClass(out, 'User')).toHaveLength(2);
    expect(ofClass(out, 'Culture')).toHaveLength(2);

    // Every box id and row id is unique, and every object name is diagram-wide-unique.
    const boxIds = boxes(out).map((b) => b.id);
    expect(new Set(boxIds).size).toBe(boxIds.length);
    const rowIds = boxes(out).flatMap((b) => b.data.attributes.map((r: any) => r.id));
    expect(new Set(rowIds).size).toBe(rowIds.length);
    const names = boxes(out).map((b) => b.data.name);
    expect(new Set(names).size).toBe(names.length);

    // Each Culture is linked from exactly one User (cardinality satisfied).
    const cultureIds = new Set(ofClass(out, 'Culture').map((b) => b.id));
    (out.edges as any[]).forEach((edge) => {
      expect([edge.source, edge.target].filter((e) => cultureIds.has(e))).toHaveLength(1);
    });
  });

  it('fuses single-cardinality chips within each profile', () => {
    // One User with age + nationality chips -> one Personal_Information object.
    const model = userDiagram(
      [
        userBox('u1', 'User'),
        userBox('piAge', 'Personal_Information', [crit('age', 'age >= 18')]),
        userBox('piNat', 'Personal_Information', [crit('nat', 'nationality_iso3166 = FR')]),
      ],
      [link('r1', 'u1', 'piAge'), link('r2', 'u1', 'piNat')],
    );
    expect(ofClass(flattenUserDiagramForBackend(model), 'Personal_Information')).toHaveLength(1);
  });

  it('keeps nodes reachable from no User under their own ids', () => {
    const model = userDiagram([userBox('u1', 'User'), userBox('loose', 'Skill')]);
    expect(ids(flattenUserDiagramForBackend(model))).toEqual(['loose', 'p0_u1']);
  });

  it('passes non-UserDiagram models through untouched', () => {
    const model = { type: 'ClassDiagram', nodes: [], edges: [] } as any;
    expect(flattenUserDiagramForBackend(model)).toBe(model);
  });
});

describe('reinjectHiddenContainers', () => {
  // Helpers to read the re-nested topology by class name.
  const boxesOfClass = (m: any, className: string) =>
    (m.nodes as any[]).filter((n) => n.type === 'UserModelName' && n.data.className === className);
  const edges = (m: any) => m.edges as any[];
  const classOf = (m: any, id: string) => nodeById(m, id)?.data.className;

  it('re-nests flat User→Disability through a single Accessibility container', () => {
    const model = userDiagram(
      [userBox('u1', 'User'), userBox('d1', 'Disability'), userBox('d2', 'Disability')],
      [link('r1', 'u1', 'd1'), link('r2', 'u1', 'd2')],
    );

    const out = reinjectHiddenContainers(model);

    // Exactly one Accessibility box is created and shared by both Disabilities.
    const acc = boxesOfClass(out, 'Accessibility');
    expect(acc).toHaveLength(1);
    const accId = acc[0].id;
    expect(acc[0].data.classId).toBeTruthy();
    expect(acc[0].data.attributes).toEqual([]);

    // User → Accessibility (once); Accessibility → each Disability.
    expect(edges(out).filter((e) => e.source === 'u1' && e.target === accId)).toHaveLength(1);
    const accToDis = edges(out).filter((e) => e.source === accId && classOf(out, e.target) === 'Disability');
    expect(accToDis.map((e) => e.target).sort()).toEqual(['d1', 'd2']);

    // No direct User→Disability link survives.
    expect(edges(out).some((e) => e.source === 'u1' && classOf(out, e.target) === 'Disability')).toBe(false);

    // Input model is untouched (pure).
    expect(boxesOfClass(model, 'Accessibility')).toHaveLength(0);
  });

  it('re-nests Skill/Language/Education under a single Competence and leaves Personal_Information direct', () => {
    const model = userDiagram(
      [
        userBox('u1', 'User'),
        userBox('s1', 'Skill'),
        userBox('l1', 'Language'),
        userBox('e1', 'Education'),
        userBox('pi', 'Personal_Information', [crit('age', 'age >= 18')]),
      ],
      [link('r1', 'u1', 's1'), link('r2', 'u1', 'l1'), link('r3', 'u1', 'e1'), link('r4', 'u1', 'pi')],
    );

    const out = reinjectHiddenContainers(model);

    // One Competence groups all three competence children.
    const comp = boxesOfClass(out, 'Competence');
    expect(comp).toHaveLength(1);
    const compChildren = edges(out)
      .filter((e) => e.source === comp[0].id)
      .map((e) => classOf(out, e.target))
      .sort();
    expect(compChildren).toEqual(['Education', 'Language', 'Skill']);

    // Personal_Information stays a direct child of User (no route matches it).
    expect(edges(out).some((e) => e.source === 'u1' && e.target === 'pi')).toBe(true);
    expect(boxesOfClass(out, 'Accessibility')).toHaveLength(0);
  });

  it('handles a direction-reversed link (child→User) the same way', () => {
    // Link drawn Disability → User (reverse of the parent→child convention).
    const out = reinjectHiddenContainers(
      userDiagram([userBox('u1', 'User'), userBox('d1', 'Disability')], [link('r1', 'd1', 'u1')]),
    );
    const acc = boxesOfClass(out, 'Accessibility');
    expect(acc).toHaveLength(1);
    const accId = acc[0].id;
    // User → Accessibility and Accessibility → Disability both exist.
    expect(edges(out).some((e) => e.source === 'u1' && e.target === accId)).toBe(true);
    expect(edges(out).some((e) => e.source === accId && e.target === 'd1')).toBe(true);
  });

  it('re-nests a link migrated from a v3 canvas (ObjectLink edge) too', () => {
    const objectLink = { ...link('r1', 'u1', 'd1'), type: 'ObjectLink' } as any;
    const out = reinjectHiddenContainers(
      userDiagram([userBox('u1', 'User'), userBox('d1', 'Disability')], [objectLink]),
    );
    expect(boxesOfClass(out, 'Accessibility')).toHaveLength(1);
  });

  it('returns the same reference when there is nothing to re-nest', () => {
    const model = userDiagram([userBox('u1', 'User'), userBox('pi', 'Personal_Information')], [link('r1', 'u1', 'pi')]);
    expect(reinjectHiddenContainers(model)).toBe(model);
  });

  it('passes non-UserDiagram models through untouched', () => {
    const model = { type: 'ClassDiagram', nodes: [], edges: [] } as any;
    expect(reinjectHiddenContainers(model)).toBe(model);
    expect(reinjectHiddenContainers(null)).toBe(null);
  });
});

describe('flattenUserDiagramForBackend (hidden-container re-injection)', () => {
  const boxes = (m: any) => (m.nodes as any[]).filter((n) => n.type === 'UserModelName');
  const boxesOfClass = (m: any, className: string) => boxes(m).filter((b) => b.data.className === className);
  const classOf = (m: any, id: string) => nodeById(m, id)?.data.className;

  it('re-nests a flat User→Disability + User→Skill + User→Language profile end-to-end', () => {
    const model = userDiagram(
      [
        userBox('u1', 'User', [crit('u1n', 'name = Alice')]),
        userBox('d1', 'Disability'),
        userBox('s1', 'Skill'),
        userBox('lang1', 'Language'),
      ],
      [link('r1', 'u1', 'd1'), link('r2', 'u1', 's1'), link('r3', 'u1', 'lang1')],
    );

    const out = flattenUserDiagramForBackend(model);

    // One Accessibility and one Competence container injected for the profile.
    expect(boxesOfClass(out, 'Accessibility')).toHaveLength(1);
    expect(boxesOfClass(out, 'Competence')).toHaveLength(1);

    // Container names are diagram-wide-unique (uniquifyUserModelNames ran).
    const names = boxes(out).map((b) => b.data.name);
    expect(new Set(names).size).toBe(names.length);

    // The chain User→Competence→{Skill,Language} holds.
    const compId = boxesOfClass(out, 'Competence')[0].id;
    const compChildren = (out.edges as any[])
      .filter((e) => e.source === compId)
      .map((e) => classOf(out, e.target))
      .sort();
    expect(compChildren).toEqual(['Language', 'Skill']);

    // No direct User→{Disability,Skill,Language} link leaks to the backend.
    const userId = boxesOfClass(out, 'User')[0].id;
    const leaks = (out.edges as any[]).filter(
      (e) => e.source === userId && ['Disability', 'Skill', 'Language'].includes(classOf(out, e.target)),
    );
    expect(leaks).toHaveLength(0);
  });
});

describe('uniquifyNames', () => {
  it('fills empty names with user_<n> and de-duplicates collisions', () => {
    const out = uniquifyNames([{ name: 'french' }, { name: '' }, { name: 'french' }, { name: '   ' }]);
    expect(out.map((e) => e.name)).toEqual(['french', 'user_2', 'french (2)', 'user_4']);
  });
});

describe('applyGoalDefaults', () => {
  const build = (): UMLModel =>
    userDiagram([
      userBox('u', 'User'),
      userBox('g1', 'Goal', [crit('g1d', 'description = Learn')]),
      userBox('g2', 'Goal', [crit('g2n', 'name = custom')]),
    ]);

  it('adds incremental name and a 2100 deadline, keeps user-set values', () => {
    const out = applyGoalDefaults(build());
    expect(criteria(nodeById(out, 'g1'))).toEqual([
      'description = Learn',
      'name = goal_1',
      'deadline = 2100-01-01T00:00',
    ]);
    expect(criteria(nodeById(out, 'g2'))).toEqual(['name = custom', 'deadline = 2100-01-01T00:00']);
  });

  it('fills an empty legacy row in place', () => {
    const out = applyGoalDefaults(userDiagram([userBox('g', 'Goal', [row('gn', 'name = ')])]));
    expect(criteria(nodeById(out, 'g'))).toEqual(['name = goal_1', 'deadline = 2100-01-01T00:00']);
  });

  it('returns the same reference when there is no Goal', () => {
    const m = userDiagram([userBox('u', 'User')]);
    expect(applyGoalDefaults(m)).toBe(m);
  });
});
