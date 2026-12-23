import { describe, expect, it, vi } from 'vitest';
import { getClassMetadata, getDisplayAttribute, getEndsByClassId } from '../diagram-helpers';
import { getHeadingAttribute, getShownAttributes } from '../utils/shownAttributes';
import { defaultTableColumns, recordColumns } from '../utils/tableColumns';
import { setProjectWithClasses } from './projectWithClasses';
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

  it('stop at six attributes, the names first, and leave the rest to the settings', () => {
    // The table of contacts opened with "Updated at" and had 16 columns: the first name was the eighth
    setProjectWithClasses({
      Contact: { attributes: ['updated_at', 'phone', 'email', 'last_name', 'profile_picture_url', 'first_name', 'created_at', 'id', 'notes', 'city', 'job']
        .map((name) => [name, /_at$/.test(name) ? 'datetime' : 'str']) },
      Company: { attributes: [['id', 'int'], ['name', 'str']] },
      Counter: { attributes: [['id', 'int']] },
    }, [[['Contact', 'contacts', '0..*'], ['Company', 'company', '1']]]);
    expect(labels('Contact')).toEqual(['First name', 'Last name', 'Email', 'Phone', 'Notes', 'City', 'Company']);
    expect(recordColumns('Contact')).toHaveLength(12);
    // The number of a record says nothing beside its name
    expect(labels('Company')).toEqual(['Name']);
    expect(labels('Counter')).toEqual(['Id']);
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
