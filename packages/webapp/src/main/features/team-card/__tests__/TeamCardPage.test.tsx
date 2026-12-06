import { describe, expect, it } from 'vitest';
import type { UMLModel } from '@besser/wme';
import { DiagramBridgeService } from '../../../../../../editor/src/main/services/diagram-bridge/diagram-bridge-service';
import { isHiddenUserModelAttribute } from '../../../../../../editor/src/main/packages/user-modeling/hidden-attributes';
import { createTeamMetamodel, updateGroupIcons } from '../team-metamodel';
import { teamCardFromModel } from '../team-card-serialization';
import userMetaModel from '../../../../../../editor/src/main/packages/user-modeling/usermetamodel_buml_short.json';

describe('Team Card shared user modeling', () => {
  it('extends the user metamodel without modifying the original', () => {
    const meta = createTeamMetamodel() as any;
    const classes = Object.values(meta.elements).filter((x: any) => x.type === 'Class') as any[];
    expect(classes.map(x => x.name)).toEqual(expect.arrayContaining(['Group', 'Participant', 'Group_Characteristic', 'Language', 'Skill']));
    const group = classes.find(x => x.name === 'Group');
    const participant = classes.find(x => x.name === 'Participant');
    expect(Object.values(meta.relationships).some((r: any) => r.source.element === group.id && r.target.element === participant.id)).toBe(true);
    expect(Object.values(userMetaModel.elements).some((x: any) => x.type === 'Class' && x.name === 'User')).toBe(true);
  });
  it('uses three user glyphs for groups and refreshes the old default icon', () => {
    const meta = createTeamMetamodel() as any;
    const group = Object.values(meta.elements).find((x: any) => x.type === 'Class' && x.name === 'Group') as any;
    const participant = Object.values(meta.elements).find((x: any) => x.type === 'Class' && x.name === 'Participant') as any;
    expect(group.icon).toContain('viewBox="0 0 60 20"');
    expect(group.icon).toContain('teamPerson0-0');
    expect(group.icon).toContain('teamPerson1-0');
    expect(group.icon).toContain('teamPerson2-0');
    const original: any = { elements: {
      group: { type: 'UserModelName', className: 'Group', icon: 'icon' },
      icon: { type: 'UserModelIcon', icon: participant.icon },
    } };
    const updated = updateGroupIcons(original, meta) as any;
    expect(updated.elements.icon.icon).toBe(group.icon);
    expect(original.elements.icon.icon).toBe(participant.icon);
  });
  it('adds newly supported fields to older nodes without overwriting existing values', () => {
    const model: any = { elements: {
      g: { id: 'g', type: 'UserModelName', className: 'Group', attributes: ['a'] },
      a: { id: 'a', type: 'UserModelAttribute', name: 'name = Original', owner: 'g' },
    }, relationships: {} };
    const updated: any = updateGroupIcons(model, createTeamMetamodel());
    expect(updated.elements.a.name).toBe('name = Original');
    expect(updated.elements.g.attributes.map((id: string) => updated.elements[id].name)).toContain('description = ');
    expect(model.elements.g.attributes).toEqual(['a']);
  });
  it('models characteristics as connectable elements rather than group lists', () => {
    const meta = createTeamMetamodel() as any;
    const classes = Object.values(meta.elements).filter((x: any) => x.type === 'Class') as any[];
    const group = classes.find(x => x.name === 'Group');
    const fields = group.attributes.map((id: string) => meta.elements[id].name);
    expect(fields).not.toEqual(expect.arrayContaining(['genders', 'disabilities', 'languages', 'skillLevels']));
    for (const name of ['Location', 'Workplace_Type', 'Ethnicity', 'Sexual_Orientation', 'Socioeconomic_Status', 'Tenure', 'Age_Range', 'Language', 'Skill', 'Disability']) {
      const dimension = classes.find(x => x.name === name);
      expect(dimension).toBeDefined();
      // Some User Profile dimensions are connected through hidden containers.
      if (!['Language', 'Skill', 'Disability'].includes(name)) {
        expect(Object.values(meta.relationships).some((r: any) => r.source.element === group.id && r.target.element === dimension.id)).toBe(true);
      }
    }
  });
  it('defines SDC enumerations on the four team attributes', () => {
    const meta = createTeamMetamodel() as any;
    const values = (name: string) => {
      const enumeration = Object.values(meta.elements).find((element: any) => element.type === 'Enumeration' && element.name === name) as any;
      return enumeration.attributes.map((id: string) => meta.elements[id].name);
    };
    expect(values('WorkplaceType')).toEqual(['remote', 'hybrid', 'presential']);
    expect(values('SocioeconomicStatus')).toEqual(['upperClass', 'upperMiddleClass', 'middleClass', 'lowerMiddleClass', 'lowerClass']);
    expect(values('ProjectRole')).toEqual(['reporter', 'documentor', 'translator', 'developer', 'commenter', 'reactor', 'reviewer', 'merger', 'developerRelations']);
    expect(values('TeamType')).toEqual(['team', 'organization', 'development', 'nonCodingContributor', 'tester', 'publicReporter', 'other']);
    expect(meta.elements['team-card-Group-kind'].attributeType).toBe('TeamType');
    expect(meta.elements['team-card-Participant-roles'].attributeType).toBe('ProjectRole');
    expect(meta.elements['team-card-Workplace_Type-value'].attributeType).toBe('WorkplaceType');
    expect(meta.elements['team-card-Socioeconomic_Status-value'].attributeType).toBe('SocioeconomicStatus');
  });
  it('rebinds existing values to enumeration definitions without changing them', () => {
    const original: any = { elements: {
      g: { id: 'g', type: 'UserModelName', className: 'Group', attributes: ['kind'] },
      kind: { id: 'kind', type: 'UserModelAttribute', name: 'kind = legacy name', owner: 'g' },
      w: { id: 'w', type: 'UserModelName', className: 'Workplace_Type', attributes: ['work'] },
      work: { id: 'work', type: 'UserModelAttribute', name: 'value = Hybrid', owner: 'w' },
    }, relationships: {} };
    const updated: any = updateGroupIcons(original, createTeamMetamodel());
    expect(updated.elements.kind).toMatchObject({ name: 'kind = legacy name', attributeId: 'team-card-Group-kind' });
    expect(updated.elements.work).toMatchObject({ name: 'value = Hybrid', attributeId: 'team-card-Workplace_Type-value' });
    expect(original.elements.kind.attributeId).toBeUndefined();
  });
  it('allows the group to connect to the existing language, skill and disability elements', () => {
    const meta = createTeamMetamodel() as any;
    const bridge = new DiagramBridgeService();
    bridge.setClassDiagramData(meta);
    const id = (name: string) => (Object.values(meta.elements).find((x: any) => x.type === 'Class' && x.name === name) as any).id;
    for (const name of ['Language', 'Skill', 'Disability', 'Personal_Information']) {
      expect(bridge.getAvailableAssociations(id('Group'), id(name), true).length).toBeGreaterThan(0);
    }
  });
  it('hides old list fields while preserving their values in existing cards', () => {
    expect(isHiddenUserModelAttribute('Group', 'genders')).toBe(true);
    expect(isHiddenUserModelAttribute('Group', 'disabilities')).toBe(true);
    const original: any = { elements: {
      group: { id: 'group', type: 'UserModelName', className: 'Group', attributes: ['gender'] },
      gender: { id: 'gender', type: 'UserModelAttribute', name: 'genders = Example', owner: 'group' },
    }, relationships: {} };
    const updated: any = updateGroupIcons(original, createTeamMetamodel());
    expect(updated.elements.gender.name).toBe('genders = Example');
    expect(teamCardFromModel(updated).groups[0].details?.genders).toBe('Example');
  });
  it('preserves organization links and distinguishes a participant profile from group traits', () => {
    const elements: any = {
      g: { id: 'g', type: 'UserModelName', className: 'Group', attributes: ['g1'] },
      g1: { id: 'g1', name: 'locations = Luxembourg' },
      o: { id: 'o', type: 'UserModelName', className: 'Organization', name: 'Lab', attributes: [] },
      p: { id: 'p', type: 'UserModelName', className: 'Participant', attributes: ['p1'] },
      p1: { id: 'p1', name: 'age = 35' },
      l: { id: 'l', type: 'UserModelName', className: 'Language', attributes: ['l1'] },
      l1: { id: 'l1', name: 'level = B2' },
    };
    const link = (a: string, b: string) => ({ source: { element: a }, target: { element: b } });
    const result = teamCardFromModel({ elements, relationships: { a: link('g', 'p'), b: link('p', 'l'), c: link('g', 'o') } } as unknown as UMLModel);
    const group = result.groups.find(g => g.id === 'g')!;
    expect(group.organizationIds).toEqual(['o']);
    expect(group.details?.locations).toBe('Luxembourg');
    expect(group.participants[0].details).toMatchObject({ age: '35', 'Language.level': 'B2' });
    expect(group.characteristics).toEqual([]);
    expect(result.groups.find(g => g.id === 'o')?.kind).toBe('organization');
  });
  it('supports optional group types and links a team to an organization group', () => {
    const meta = createTeamMetamodel() as any;
    const bridge = new DiagramBridgeService();
    bridge.setClassDiagramData(meta);
    const groupClass = (Object.values(meta.elements).find((x: any) => x.type === 'Class' && x.name === 'Group') as any).id;
    expect(bridge.getAvailableAssociations(groupClass, groupClass, true).length).toBeGreaterThan(0);
    const elements: any = {
      team: { id: 'team', type: 'UserModelName', className: 'Group', attributes: ['teamKind'] },
      teamKind: { id: 'teamKind', name: 'kind = development' },
      org: { id: 'org', type: 'UserModelName', className: 'Group', attributes: ['orgKind'] },
      orgKind: { id: 'orgKind', name: 'kind = organization' },
      generic: { id: 'generic', type: 'UserModelName', className: 'Group', attributes: [] },
    };
    const relationships: any = { link: { source: { element: 'team' }, target: { element: 'org' } } };
    const result = teamCardFromModel({ elements, relationships } as UMLModel);
    expect(result.groups.find(g => g.id === 'team')?.organizationIds).toEqual(['org']);
    expect(result.groups.find(g => g.id === 'org')?.kind).toBe('organization');
    expect(result.groups.find(g => g.id === 'generic')?.kind).toBe('');
  });
  it('exports separate connected characteristics as distinct group observations', () => {
    const elements: any = {
      group: { id: 'group', type: 'UserModelName', className: 'Group', attributes: [] },
      lang1: { id: 'lang1', type: 'UserModelName', className: 'Language', attributes: ['en'] },
      lang2: { id: 'lang2', type: 'UserModelName', className: 'Language', attributes: ['fr'] },
      en: { id: 'en', name: 'iso693_3 = eng' }, fr: { id: 'fr', name: 'iso693_3 = fra' },
    };
    const link = (a: string, b: string) => ({ source: { element: a }, target: { element: b } });
    const model = { elements, relationships: { a: link('group', 'lang1'), b: link('group', 'lang2') } } as unknown as UMLModel;
    expect(teamCardFromModel(model).groups[0].characteristics).toEqual(expect.arrayContaining([
      expect.objectContaining({ dimension: 'Language.iso693_3', values: 'eng' }),
      expect.objectContaining({ dimension: 'Language.iso693_3', values: 'fra' }),
    ]));
  });
  it('converts linked user diagram nodes into the team generator input', () => {
    const elements: any = {
      g: { id: 'g', type: 'UserModelName', className: 'Group', name: 'team_1', attributes: ['gn', 'gk'] },
      gn: { id: 'gn', type: 'UserModelAttribute', name: 'name = Developers' },
      gk: { id: 'gk', type: 'UserModelAttribute', name: 'kind = development' },
      p: { id: 'p', type: 'UserModelName', className: 'Participant', name: 'p', attributes: ['pr'] },
      pr: { id: 'pr', type: 'UserModelAttribute', name: 'roles = reviewer' },
      c: { id: 'c', type: 'UserModelName', className: 'Language', attributes: ['cl'] },
      cl: { id: 'cl', type: 'UserModelAttribute', name: 'level = B2' },
      orphan: { id: 'orphan', type: 'UserModelName', className: 'Participant', attributes: [] },
    };
    const relationships: any = { a: { source: { element: 'g' }, target: { element: 'p' } }, b: { source: { element: 'g' }, target: { element: 'c' } } };
    const result = teamCardFromModel({ elements, relationships } as UMLModel);
    expect(result.groups).toHaveLength(1);
    expect(result.participants).toMatchObject([{ id: 'orphan' }]);
    expect(result.groups[0]).toMatchObject({ name: 'Developers', kind: 'development', participants: [{ id: 'p', roles: 'reviewer' }], characteristics: [{ dimension: 'Language.level', values: 'B2' }] });
  });
});
