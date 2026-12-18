import userMetaModel from '../../../../../editor/src/main/packages/user-modeling/usermetamodel_buml_short.json';
import type { UMLModel } from '@besser/wme';

/** Extend the same reference model used by User Profiles, keeping its IDs and
 * relationships so the shared palette and connection logic work unchanged. */
export function createTeamMetamodel(): UMLModel {
  const model: any = structuredClone(userMetaModel);
  const elements: Record<string, any> = model.elements;
  const user = Object.values(elements).find((e: any) => e.type === 'Class' && e.name === 'User') as any;
  // The team perspective has a Group root in place of User. Preserve the
  // existing IDs and associations to reuse the User Profile dimensions.
  const personIcon: string = user.icon;
  user.name = 'Group';
  // Reuse the User glyph three times, with unique gradient IDs for each copy.
  const inner = personIcon.replace(/^\s*<svg\b[^>]*>/, '').replace(/<\/svg>\s*$/, '');
  const people = [0, 1, 2].map((index) => {
    const copy = inner.replace(/fluentColorPerson20([0-2])/g, `teamPerson${index}-$1`);
    return `<g transform="translate(${index * 20}, 0)">${copy}</g>`;
  }).join('');
  user.icon = `<svg xmlns="http://www.w3.org/2000/svg" width="288" height="96" viewBox="0 0 60 20">${people}</svg>`;
  const addClass = (name: string, attrs: string[]) => {
    const id = `team-card-${name}`;
    const attributeIds = attrs.map(a => `team-card-${name}-${a}`);
    elements[id] = { ...user, id, name, attributes: attributeIds, icon: personIcon };
    attrs.forEach((a, i) => { elements[attributeIds[i]] = { id: attributeIds[i], name: a, type: 'ClassAttribute', owner: id, bounds: { x: 0, y: 0, width: 160, height: 30 }, attributeType: 'str', visibility: 'public' }; });
    return id;
  };
  // A group can have multiple instances of a characteristic (for example,
  // several gender chips). The cloned User model's 0..1 personal-information
  // and culture limits describe individuals and are not suitable here.
  for (const relationship of Object.values(model.relationships) as any[]) {
    const source = relationship.source?.element;
    const target = relationship.target?.element;
    const other = source === user.id ? target : target === user.id ? source : undefined;
    if (other && ['Personal_Information', 'Culture'].includes(elements[other]?.name)) {
      const end = source === user.id ? relationship.target : relationship.source;
      end.multiplicity = '0..*';
    }
  }
  // Team cultures have a name for the summary; retain the inherited fields too.
  const culture = Object.values(elements).find((element: any) => element.type === 'Class' && element.name === 'Culture') as any;
  if (culture) {
    const id = 'team-card-Culture-name';
    elements[id] = { id, name: 'name', type: 'ClassAttribute', owner: culture.id,
      bounds: { x: 0, y: 0, width: 160, height: 30 }, attributeType: 'str', visibility: 'public' };
    culture.attributes = [id, ...culture.attributes];
  }
  // New team concepts are first-class UserModelName nodes, not another renderer.
  const participant = addClass('Participant', ['label', 'roles', 'startDate', 'endDate']);
  // Retained to read existing cards. New models can use the typed dimension
  // elements below and the existing User Profile elements instead.
  const characteristic = addClass('Group_Characteristic', ['dimension', 'aggregation', 'values', 'populationNote']);
  const originalName = elements[user.attributes[0]];
  if (originalName) originalName.name = 'name';
  const groupFields = ['description', 'kind', 'size', 'startDate', 'endDate'];
  for (const attr of groupFields) {
    const id = `team-card-Group-${attr}`;
    elements[id] = { id, name: attr, type: 'ClassAttribute', owner: user.id, bounds: { x: 0, y: 0, width: 160, height: 30 }, attributeType: 'str', visibility: 'public' };
    user.attributes.push(id);
  }
  const genderDistribution = addClass('Gender_Distribution', ['gender', 'count', 'populationNote']);
  elements[genderDistribution].icon = `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="#1587d1" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21h18M6 21v-8h3v8M11 21V8h3v13M16 21V3h3v18"/></svg>`;
  const organization = addClass('Organization', ['name', 'description']);
  elements[organization].icon = user.icon;
  // One node represents one characteristic or range; several nodes may be
  // connected to the same group, organization or participant.
  const dimensionClasses: Array<[string, string[]]> = [
    ['Location', ['value']],
    ['Workplace_Type', ['value']],
    ['Ethnicity', ['value']],
    ['Sexual_Orientation', ['value']],
    ['Socioeconomic_Status', ['value']],
    ['Tenure', ['years']],
    ['Age_Range', ['minimum', 'maximum']],
  ];
  const dimensionIcons: Record<string, string> = {
    Location: '<path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
    Workplace_Type: '<rect x="3" y="7" width="18" height="14" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 13h18"/>',
    Ethnicity: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18"/>',
    Sexual_Orientation: '<circle cx="12" cy="8" r="4"/><path d="M5 21a7 7 0 0 1 14 0"/>',
    Socioeconomic_Status: '<path d="M3 21h18M6 21v-6h3v6M11 21V9h3v12M16 21V3h3v18"/>',
    Tenure: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    Age_Range: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 10h18M8 15h8"/>',
  };
  const dimensions = dimensionClasses.map(([name, attributes]) => {
    const id = addClass(name, attributes);
    elements[id].icon = `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="#1587d1" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${dimensionIcons[name]}</svg>`;
    return { name, id };
  });
  // Use the shared User Profile enum editor. Values follow the SDC DSL;
  // Group kind may also be left blank, or set to a general team or organization.
  const enumerations: Array<[string, string[]]> = [
    ['WorkplaceType', ['remote', 'hybrid', 'presential']],
    ['SocioeconomicStatus', ['upperClass', 'upperMiddleClass', 'middleClass', 'lowerMiddleClass', 'lowerClass']],
    ['ProjectRole', ['reporter', 'documentor', 'translator', 'developer', 'commenter', 'reactor', 'reviewer', 'merger', 'developerRelations']],
    ['TeamType', ['team', 'organization', 'development', 'nonCodingContributor', 'tester', 'publicReporter', 'other']],
  ];
  for (const [name, values] of enumerations) {
    const enumId = `team-card-enum-${name}`;
    const literalIds = values.map(value => `${enumId}-${value}`);
    elements[enumId] = { id: enumId, type: 'Enumeration', name, owner: null, attributes: literalIds, methods: [], bounds: { x: 0, y: 0, width: 160, height: 40 } };
    values.forEach((value, index) => {
      elements[literalIds[index]] = { id: literalIds[index], type: 'ClassAttribute', name: value, owner: enumId, bounds: { x: 0, y: 0, width: 160, height: 30 }, attributeType: 'str', visibility: 'public' };
    });
  }
  for (const owner of ['Group', 'Participant']) {
    for (const field of ['startDate', 'endDate']) elements[`team-card-${owner}-${field}`].attributeType = 'date';
  }
  elements['team-card-Group-kind'].attributeType = 'TeamType';
  elements['team-card-Participant-roles'].attributeType = 'ProjectRole';
  elements['team-card-Workplace_Type-value'].attributeType = 'WorkplaceType';
  elements['team-card-Socioeconomic_Status-value'].attributeType = 'SocioeconomicStatus';
  const association = (source: string, target: string, name: string) => {
    const id = `team-card-association-${name}`;
    model.relationships[id] = { id, name, type: 'ClassBidirectional', source: { element: source, multiplicity: '0..*', role: elements[source].name, navigable: true }, target: { element: target, multiplicity: '0..*', role: elements[target].name, navigable: true } };
  };
  association(user.id, participant, 'Group_Participant');
  association(user.id, genderDistribution, 'Group_Gender_Distribution');
  association(organization, genderDistribution, 'Organization_Gender_Distribution');
  association(user.id, characteristic, 'Group_Characteristic');
  association(organization, participant, 'Organization_Participant');
  association(organization, characteristic, 'Organization_Characteristic');
  association(organization, user.id, 'Organization_Group');
  association(user.id, user.id, 'Group_Group');
  for (const dimension of dimensions) {
    for (const [source, prefix] of [[user.id, 'Group'], [participant, 'Participant'], [organization, 'Organization']] as Array<[string, string]>) {
      association(source, dimension.id, `${prefix}_${dimension.name}`);
    }
  }
  // The same user-profile dimensions can describe either a team, an
  // organization, or a participant. Associations are added rather than
  // duplicating those dimensions in a separate rendering system.
  for (const related of ['Personal_Information', 'Competence', 'Accessibility', 'Culture', 'Goal']) {
    const target = Object.values(elements).find((element: any) => element.type === 'Class' && element.name === related) as any;
    if (target) {
      association(participant, target.id, `Participant_${related}`);
      association(organization, target.id, `Organization_${related}`);
    }
  }
  return model as UMLModel;
}


/** Refresh the original default Group icon in existing team diagrams. */
export function updateGroupIcons(model: UMLModel, teamMetamodel: UMLModel): UMLModel {
  const copy = structuredClone(model);
  const elements = copy.elements as Record<string, any>;
  const source = Object.values(userMetaModel.elements).find((element: any) => element.type === 'Class' && element.name === 'User') as any;
  const group = Object.values(teamMetamodel.elements).find((element: any) => element.type === 'Class' && element.name === 'Group') as any;
  for (const element of Object.values(elements) as any[]) {
    if (element.type !== 'UserModelName' || element.className !== 'Group') continue;
    const icon = elements[element.icon];
    if (icon?.type === 'UserModelIcon' && icon.icon === source.icon) icon.icon = group.icon;
  }
  // Saved nodes predate newer fields. Add missing blank slots without changing
  // any existing values or IDs, so older cards can use the expanded palette.
  for (const element of Object.values(elements) as any[]) {
    if (element.type !== 'UserModelName' || !['Group', 'Participant', 'Organization', 'Gender_Distribution', 'Culture'].includes(element.className)) continue;
    const classInfo = Object.values(teamMetamodel.elements).find((item: any) => item.type === 'Class' && item.name === element.className) as any;
    if (!classInfo) continue;
    const attributeIds: string[] = element.attributes ?? (element.attributes = []);
    const names = new Set(attributeIds.map(id => String(elements[id]?.name ?? '').split(/<=|>=|==|=|<|>/)[0].trim()));
    for (const attrId of classInfo.attributes ?? []) {
      const attr: any = (teamMetamodel.elements as Record<string, any>)[attrId];
      if (!attr || names.has(attr.name)) continue;
      let id = `team-field-${element.id}-${attrId}`;
      while (elements[id]) id += '-new';
      elements[id] = { id, type: 'UserModelAttribute', name: `${attr.name} = `, owner: element.id, attributeId: attr.id, bounds: { x: 0, y: 0, width: 0, height: 0 } };
      attributeIds.push(id);
      names.add(attr.name);
    }
  }
  // Older instances can lack attributeId. Rebind enum and date fields
  // by class and name while leaving their stored values untouched.
  const enumFields: Record<string, Record<string, string>> = {
    Group: { kind: 'team-card-Group-kind', startDate: 'team-card-Group-startDate', endDate: 'team-card-Group-endDate' },
    Participant: { roles: 'team-card-Participant-roles', startDate: 'team-card-Participant-startDate', endDate: 'team-card-Participant-endDate' },
    Workplace_Type: { value: 'team-card-Workplace_Type-value' },
    Socioeconomic_Status: { value: 'team-card-Socioeconomic_Status-value' },
  };
  for (const element of Object.values(elements) as any[]) {
    if (element.type !== 'UserModelName' || !enumFields[element.className]) continue;
    for (const id of element.attributes ?? []) {
      const attribute = elements[id];
      if (!attribute || attribute.type !== 'UserModelAttribute') continue;
      const name = String(attribute.name ?? '').split(/<=|>=|==|=|<|>/)[0].trim();
      const target = enumFields[element.className][name];
      if (target && (!attribute.attributeId || !(teamMetamodel.elements as Record<string, any>)[attribute.attributeId])) attribute.attributeId = target;
    }
  }
  return copy;
}
