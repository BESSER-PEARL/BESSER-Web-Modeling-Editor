/** What the user sees when the backend refuses to personalize an agent with the server's AI key. */
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { toast } from 'react-toastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PersonalizeAgentDialog } from '../PersonalizeAgentDialog';
import { selectActiveDiagram } from '../../../../app/store/workspaceSlice';
import { resetGitHubAuthForTests } from '../../../../shared/services/github/githubAuth';

const agentDiagram = {
  id: 'agent',
  title: 'Agent',
  lastUpdate: '',
  model: { version: '4.0.0', id: 'agent', title: 'Agent', type: 'AgentDiagram', nodes: [], edges: [], assessments: {} },
};
const userDiagram = {
  id: 'users',
  title: 'Users',
  model: {
    version: '4.0.0',
    id: 'users',
    title: 'Users',
    type: 'UserDiagram',
    nodes: [
      {
        id: 'user',
        type: 'UserModelName',
        position: { x: 0, y: 0 },
        width: 200,
        height: 80,
        data: { name: 'user_1', className: 'User', attributes: [{ id: 'n', name: 'name', attributeOperator: '==', value: 'Alice' }] },
      },
    ],
    edges: [],
    assessments: {},
  },
};
const project = { id: 'p', diagrams: { AgentDiagram: [agentDiagram], UserDiagram: [userDiagram] }, currentDiagramIndices: {} };

vi.mock('react-toastify', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('../../../../app/store/hooks', () => ({
  useAppDispatch: () => vi.fn(),
  useAppSelector: (selector: unknown) => (selector === selectActiveDiagram ? agentDiagram : false),
}));
vi.mock('../../../../app/hooks/useProject', () => ({ useProject: () => ({ currentProject: project }) }));
// Radix Select needs pointer APIs jsdom lacks; a native select offers the same choice.
vi.mock('@/components/ui/select', () => ({
  Select: ({ value, onValueChange, children }: { value: string; onValueChange: (v: string) => void; children: React.ReactNode }) => (
    <select value={value} onChange={(event) => onValueChange(event.target.value)}>
      <option value="" />
      {children}
    </select>
  ),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  SelectItem: ({ value, children }: { value: string; children: React.ReactNode }) => <option value={value}>{children}</option>,
}));

const personalize = async () => {
  render(<PersonalizeAgentDialog open onOpenChange={vi.fn()} />);
  const select = screen.getByRole('combobox') as HTMLSelectElement;
  fireEvent.change(select, { target: { value: select.options[1].value } });
  fireEvent.click(screen.getByRole('button', { name: 'Apply Personalization' }));
  await waitFor(() => expect(toast.error).toHaveBeenCalled());
  return vi.mocked(toast.error).mock.calls[0][0];
};

describe('PersonalizeAgentDialog when the request is refused', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => {
    resetGitHubAuthForTests();
    vi.unstubAllGlobals();
  });

  it.each([
    [401, /^Personalization failed: .*Sign in to GitHub/],
    [413, /^Personalization failed: .*too large/],
    [429, /^Personalization failed: .*limit for AI requests/],
    [400, /^Personalization failed: server text$/],
  ])('explains a %i', async (status, message) => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"detail":"server text"}', { status })));
    expect(await personalize()).toMatch(message);
  });
});
