import { describe, it, expect } from 'vitest';
import { getConfigDialogForGenerator } from '../generator-dialog-config';

describe('getConfigDialogForGenerator', () => {
  it('maps the generators with a dialog of their own', () => {
    expect(getConfigDialogForGenerator('agent')).toBe('agent');
    expect(getConfigDialogForGenerator('qiskit')).toBe('qiskit');
    expect(getConfigDialogForGenerator('forecaster')).toBe('forecaster');
    expect(getConfigDialogForGenerator('web_app')).toBe('web_app_checklist');
  });

  it('returns none for the others: their options are the declared ones', () => {
    expect(getConfigDialogForGenerator('python')).toBe('none');
    expect(getConfigDialogForGenerator('java')).toBe('none');
    expect(getConfigDialogForGenerator('pydantic')).toBe('none');
    expect(getConfigDialogForGenerator('smartdata')).toBe('none');
  });
});
