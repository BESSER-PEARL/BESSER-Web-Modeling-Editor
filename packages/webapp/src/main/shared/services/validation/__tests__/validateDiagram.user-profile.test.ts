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
    const saveModel = vi.fn().mockResolvedValue(undefined);
    setProfileRepairHost({ currentDiagramKey: () => 'diagram', saveModel });
    const model = {
      version: '4.0.0',
      id: 'm',
      title: 'Users',
      type: 'UserDiagram',
      nodes: [
        {
          id: 'u',
          type: 'UserModelName',
          position: { x: 1, y: 2 },
          width: 200,
          height: 50,
          data: { name: 'user_1', className: 'User', attributes: [], methods: [] },
        },
      ],
      edges: [],
      assessments: {},
    };
    const editor = { model } as any;
    const result = await validateDiagram(editor, 'Users');
    expect(result.isValid).toBe(false);
    // The unnamed profile goes unchanged, so the backend can name the box that needs the field.
    expect(postValidateDiagram).toHaveBeenCalledWith({ title: 'Users', model });
    const user = editor.model.nodes.find((n: any) => n.id === 'u');
    expect(user.position).toEqual({ x: 1, y: 2 });
    expect(user.data.attributes).toEqual([expect.objectContaining({ name: 'name' })]);
    expect(user.data.attributes[0].value).toBeUndefined();
    expect(saveModel).toHaveBeenCalledWith(editor.model);
    setProfileRepairHost(undefined);
  });
});
