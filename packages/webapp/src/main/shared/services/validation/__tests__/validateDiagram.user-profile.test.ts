import { describe, expect, it, vi } from 'vitest';
vi.mock('../../../api/validation', () => ({ postValidateDiagram: vi.fn() }));
import { postValidateDiagram } from '../../../api/validation';
import { validateDiagram } from '../validateDiagram';
import { setProfileRepairHost } from '../profileRepairHost';

describe('legacy User profile repair', () => {
  it('sends the original diagram and adds the missing field while returning the backend error', async () => {
    vi.mocked(postValidateDiagram).mockResolvedValueOnce({
      isValid: false,
      errors: ['Enter a name'],
      missing_user_name_fields: ['u'],
    } as any);
    setProfileRepairHost({ currentDiagramKey: () => 'diagram', saveModel: vi.fn().mockResolvedValue(undefined) });
    const model = {
      version: '4.0.0',
      id: 'users',
      title: 'Users',
      type: 'UserDiagram',
      nodes: [
        {
          id: 'u',
          type: 'UserModelName',
          position: { x: 1, y: 2 },
          width: 200,
          height: 50,
          data: { name: 'user_1', className: 'User', attributes: [] },
        },
      ],
      edges: [],
      assessments: {},
    };
    const editor = { model } as any;
    const result = await validateDiagram(editor, 'Users');
    expect(result.isValid).toBe(false);
    expect(postValidateDiagram).toHaveBeenCalledWith({ title: 'Users', model });
    const user = editor.model.nodes.find((n: { id: string }) => n.id === 'u');
    expect(user.data.attributes).toEqual([
      expect.objectContaining({ name: 'name', attributeOperator: '==', value: '' }),
    ]);
    expect(user.height).toBe(80);
    setProfileRepairHost(undefined);
  });
});
