import { describe, expect, it, vi } from 'vitest';
vi.mock('../../../api/validation', () => ({ postValidateDiagram: vi.fn() }));
import { postValidateDiagram } from '../../../api/validation';
import { validateDiagram } from '../validateDiagram';
import { setProfileRepairHost } from '../profileRepairHost';

describe('legacy User profile repair', () => {
  it('sends the original diagram and adds the missing field while returning the backend error', async () => {
    vi.mocked(postValidateDiagram).mockResolvedValueOnce({ isValid: false, errors: ['Enter a name'], missing_user_name_fields: ['u'] } as any);
    setProfileRepairHost({ currentDiagramKey: () => 'diagram', saveModel: vi.fn().mockResolvedValue(undefined) });
    const model = { type: 'UserDiagram', elements: { u: { id: 'u', type: 'UserModelName', className: 'User', name: 'user_1', attributes: [], bounds: { x: 1, y: 2, width: 200, height: 50 } } }, relationships: {} };
    const editor = { model } as any;
    const result = await validateDiagram(editor, 'Users');
    expect(result.isValid).toBe(false);
    expect(postValidateDiagram).toHaveBeenCalledWith({ title: 'Users', model });
    const row = editor.model.elements[editor.model.elements.u.attributes[0]];
    expect(row).toMatchObject({ type: 'UserModelAttribute', name: 'name = ', owner: 'u' });
    setProfileRepairHost(undefined);
  });
});
