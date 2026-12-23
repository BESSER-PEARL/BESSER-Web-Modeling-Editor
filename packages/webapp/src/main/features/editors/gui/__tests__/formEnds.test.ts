import { describe, expect, it, vi } from 'vitest';
import { getFormFields } from '../diagram-helpers';
import { setProjectWithClasses, type AssociationSpec } from './projectWithClasses';
// The generators' tests have a copy: tests/generators/form_ends_cases.json
import cases from './form_ends_cases.json';

vi.mock('react-toastify', () => ({ toast: { warning: vi.fn() } }));

describe('the relations a form can set', () => {
  it.each(cases)('$name', ({ ends, hidden, fields }: { ends: string[][]; hidden?: string; fields: object }) => {
    setProjectWithClasses(Object.fromEntries(Object.keys(fields).map((name) => [name, {}])), [[...ends, { hidden }] as unknown as AssociationSpec]);
    expect(Object.fromEntries(Object.keys(fields).map((name) => [name, getFormFields(name).map((field) => field.name).sort()]))).toEqual(fields);
  });
});
