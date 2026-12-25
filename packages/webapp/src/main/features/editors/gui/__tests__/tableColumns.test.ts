import { describe, expect, it, vi } from 'vitest';
import { getClassMetadata, getDisplayAttribute, getEndsByClassId } from '../diagram-helpers';
import { getHeadingAttribute, getShownAttributes } from '../utils/shownAttributes';
import { defaultTableColumns, recordColumns } from '../utils/tableColumns';
import { setProjectWithClasses, type AssociationSpec } from './projectWithClasses';
// The generators' tests have copies: tests/generators/*.json
import cases from './display_attribute_cases.json';
import layoutCases from './record_layout_cases.json';

vi.mock('react-toastify', () => ({ toast: { warning: vi.fn() } }));

const labels = (classId: string) => defaultTableColumns(classId).map(({ label }) => label);

const setCase = ({ attributes, inherited = [] }: any) => {
  const rows = (list: any[]) => list.map(({ name, type, ...extra }) => [name, type, extra] as [string, string, Record<string, unknown>]);
  setProjectWithClasses({
    Child: { attributes: rows(attributes), extends: 'Parent' }, Parent: { attributes: rows(inherited) },
  });
  return getClassMetadata('Child')!;
};

describe('the attribute that labels a record', () => {
  it.each(cases)('$name', (example: any) => {
    expect(getDisplayAttribute(setCase(example))?.name).toBe(example.display);
  });
});

describe('the heading and the attributes of a record', () => {
  it.each(layoutCases)('$name', (example: any) => {
    const classMetadata = setCase(example);
    expect(getHeadingAttribute(classMetadata)?.name).toBe(example.heading);
    expect(getShownAttributes(classMetadata).map(({ name }) => name)).toEqual(example.shown);
  });
});

describe('the default columns of a table', () => {
  it('start with what identifies the record, then inherited and own attributes, then the related record', () => {
    setProjectWithClasses({
      Person: { attributes: [['birth_date', 'date'], ['name', 'str']], abstract: true },
      Teacher: { attributes: [['salary', 'float'], ['password', 'str']], extends: 'Person' },
      Department: { attributes: [['title', 'str']] },
      Course: { attributes: [['code', 'str']] },
    }, [
      [['Teacher', 'staff', '0..*'], ['Department', 'department', '0..1']],
      [['Teacher', 'teacher', '1'], ['Course', 'courses', '0..*']],
    ]);
    expect(labels('Teacher')).toEqual(['Name', 'Birth date', 'Salary', 'Department']);
    // Ids survive a rename in the class diagram
    expect(defaultTableColumns('Teacher')).toMatchObject([
      { fieldId: 'Person.name' }, { fieldId: 'Person.birth_date' }, { fieldId: 'Teacher.salary' },
      { field: 'department', lookupEntity: 'Department', lookupField: 'title', lookupFieldId: 'Department.title' },
    ]);
  });

  it('keep the name of a person before the email that labels them in a list of choices', () => {
    setProjectWithClasses({ Customer: { attributes: [['first_name', 'str'], ['last_name', 'str'], ['email', 'str']] } });
    expect(labels('Customer')).toEqual(['First name', 'Last name', 'Email']);
  });

  it('stop at six columns, the names first, and leave the rest to the settings', () => {
    // The table of contacts opened with "Updated at" and had 16 columns: the first name was the eighth
    setProjectWithClasses({
      Contact: { attributes: ['updated_at', 'phone', 'email', 'last_name', 'profile_picture_url', 'first_name', 'created_at', 'id', 'notes', 'city', 'job']
        .map((name) => [name, /_at$/.test(name) ? 'datetime' : 'str']) },
      Company: { attributes: [['id', 'int'], ['name', 'str']] },
      Counter: { attributes: [['id', 'int']] },
    }, [[['Contact', 'contacts', '0..*'], ['Company', 'company', '1']]]);
    expect(labels('Contact')).toEqual(['First name', 'Last name', 'Email', 'Phone', 'Notes', 'Company']);
    expect(recordColumns('Contact')).toHaveLength(12);
    // The number of a record says nothing beside its name
    expect(labels('Company')).toEqual(['Name']);
    expect(labels('Counter')).toEqual(['Id']);
  });

  it('prefer what every record has: its name, a value of an enumeration, a required related record, required attributes', () => {
    // The table of a class with many attributes showed the first six, whether a record has them or not, and every
    // related record: eight and more columns, which had to be scrolled sideways
    const numbers = ['a', 'b', 'c', 'd', 'e'].map((name): [string, string] => [name, 'int']);
    setProjectWithClasses({
      Specimen: { attributes: [['code', 'str'], ['remark', 'str', { isOptional: true }], ...numbers, ['state', 'State'], ['weight', 'float', { isOptional: true }]] },
      Lab: { attributes: [['name', 'str']] },
      Shelf: { attributes: [['name', 'str']] },
    }, [
      [['Specimen', 'kept', '0..*'], ['Shelf', 'shelf', '0..1']],
      [['Specimen', 'specimens', '0..*'], ['Lab', 'lab', '1']],
    ], { State: ['solid', 'liquid'] });
    expect(labels('Specimen')).toEqual(['Code', 'A', 'B', 'C', 'State', 'Lab']);
    expect(recordColumns('Specimen')).toHaveLength(11);
  });

  it('fill the places that are free with what may be missing: related records and enumerations before other attributes', () => {
    const optional = (name: string): [string, string, Record<string, unknown>] => [name, 'str', { isOptional: true }];
    setProjectWithClasses({
      Profile: { attributes: ['bio', 'motto', 'city', 'street', 'zip'].map(optional) },
      Employee: { attributes: [['name', 'str'], ['email', 'str'], ['salary', 'float'], ['hired', 'date'], ['nickname', 'str', { isOptional: true }]] },
      Team: { attributes: [['name', 'str']] }, Desk: { attributes: [['name', 'str']] }, Car: { attributes: [['name', 'str']] }, Phone: { attributes: [['name', 'str']] },
    }, ['Team', 'Desk', 'Car', 'Phone'].map((name): AssociationSpec => [['Employee', 'employees', '0..*'], [name, name.toLowerCase(), '0..1']]));
    expect(labels('Profile')).toEqual(['Bio', 'Motto', 'City', 'Street', 'Zip']);
    expect(labels('Employee')).toEqual(['Name', 'Email', 'Salary', 'Hired', 'Team', 'Desk']);
  });

  it('show an optional attribute beside four required ones, and an optional enumeration first', () => {
    // A ticket with four required attributes showed neither its status nor its phone, with two places free
    const required = ['title', 'place', 'day', 'price'].map((name): [string, string] => [name, 'str']);
    const isOptional = { isOptional: true };
    setProjectWithClasses({
      Ticket: { attributes: [...required, ['phone', 'str', isOptional], ['status', 'State', isOptional]] },
      Visit: { attributes: [...required, ['seat', 'str'], ['phone', 'str', isOptional], ['status', 'State', isOptional]] },
    }, [], { State: ['open', 'closed'] });
    expect(labels('Ticket')).toEqual(['Title', 'Place', 'Day', 'Price', 'Phone', 'Status']);
    expect(labels('Visit')).toEqual(['Title', 'Place', 'Day', 'Price', 'Seat', 'Status']);
  });

  it('keep the declared key of a record before its enumerations and related records', () => {
    setProjectWithClasses({
      Product: { attributes: [['name', 'str'], ['sku', 'str', { isId: true }], ['a', 'State'], ['b', 'State'], ['c', 'State']] },
      Brand: { attributes: [['name', 'str']] }, Supplier: { attributes: [['name', 'str']] },
    }, ['Brand', 'Supplier'].map((name): AssociationSpec => [['Product', 'products', '0..*'], [name, name.toLowerCase(), '1']]), { State: ['x', 'y'] });
    expect(labels('Product')).toEqual(['Name', 'Sku', 'A', 'B', 'C', 'Brand']);
  });

  it('of an association class start with the two records it links', () => {
    setProjectWithClasses(
      { Student: { attributes: [['name', 'str']] }, Course: { attributes: [['title', 'str']] }, Enrollment: { attributes: [['grade', 'float']] } },
      [[['Student', 'students', '0..*'], ['Course', 'courses', '0..*'], { linkClass: 'Enrollment' }]]);
    expect(labels('Enrollment')).toEqual(['Student', 'Course', 'Grade']);
    expect(defaultTableColumns('Enrollment').map(({ field }) => field)).toEqual(['students', 'courses', 'grade']);
    expect(getEndsByClassId('Enrollment').map(({ role, isMany }) => [role, isMany])).toEqual([['students', false], ['courses', false]]);
  });

  it('of a link between two records of one class are called by their roles', () => {
    setProjectWithClasses({ Person: { attributes: [['name', 'str']] }, Friendship: {} },
      [[['Person', 'friend', '0..*'], ['Person', 'friend_of', '0..*'], { linkClass: 'Friendship' }]]);
    expect(labels('Friendship')).toEqual(['Friend', 'Friend of']);
  });
});
