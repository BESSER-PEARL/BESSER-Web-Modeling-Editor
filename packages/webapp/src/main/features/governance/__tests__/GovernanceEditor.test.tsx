import React from 'react';
import { configureStore, createAction } from '@reduxjs/toolkit';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { downloadFile } from '../../../shared/utils/download';
import { GovernanceEditor } from '../GovernanceEditor';
import { governanceReducer } from '../drafts';
import { createProjectThunk, updateTeamCardModel, workspaceReducer } from '../../../app/store/workspaceSlice';
import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import { teamProfileOptions } from '../teamProfiles';

vi.mock('../../../shared/utils/download', () => ({ downloadFile: vi.fn() }));

const switchProject = createAction<string>('workspace/testSwitchProject');
const setTeamModel = createAction<any>('workspace/testSetTeamModel');

function CurrentPath() {
  return <span data-testid="current-path">{useLocation().pathname}</span>;
}

function mount() {
  const workspace = (state = { project: { id: 'project-a' } }, action: { type: string }) =>
    switchProject.match(action) ? { project: { id: action.payload } } :
      setTeamModel.match(action) ? { project: { ...state.project, teamCardModel: action.payload } } : state;
  const store = configureStore({ reducer: { governance: governanceReducer, workspace } });
  const view = (open: boolean) => <Provider store={store}><MemoryRouter><CurrentPath />{open && <GovernanceEditor />}</MemoryRouter></Provider>;
  const utils = render(view(true));
  return { ...utils, store, view };
}

function choose(control: HTMLElement, value: string) {
  fireEvent.change(control, { target: { value } });
}

function applyMajorityTemplate() {
  choose(screen.getByRole('combobox', { name: 'Template' }), 'majority');
  fireEvent.click(screen.getByRole('button', { name: 'Apply template' }));
}

function openConstruct(name: string) {
  const trigger = screen.getByRole('button', { name });
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(trigger);
  expect(trigger).toHaveAttribute('aria-expanded', 'true');
  return trigger;
}

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe('Governance editor', () => {
  it('restores participant options from the project saved in local storage', async () => {
    localStorage.clear();
    const store = configureStore({ reducer: { workspace: workspaceReducer } });
    await store.dispatch(createProjectThunk({ name: 'Team', description: '', owner: 'Ada' })).unwrap();
    const projectId = store.getState().workspace.project!.id;
    const model = { elements: {
      person: { id: 'person', type: 'UserModelName', className: 'Participant', name: 'Grace', attributes: [] },
    }, relationships: {} };
    store.dispatch(updateTeamCardModel({ projectId, model: model as never }));
    const restored = ProjectStorageRepository.loadProject(projectId);
    expect(teamProfileOptions(restored?.teamCardModel)).toEqual([{ id: 'person', label: 'Grace', value: 'Grace' }]);
    localStorage.clear();
  });
  it('uses the current team model for individual profiles and keeps the policy reference', () => {
    const { store } = mount();
    act(() => store.dispatch(setTeamModel({ elements: {
      person: { id: 'person', type: 'UserModelName', className: 'Participant', name: 'Participant', attributes: ['label'] },
      label: { name: 'label = Ada Lovelace' },
      group: { id: 'group', type: 'UserModelName', className: 'Group', name: 'Team' },
    }, relationships: {} })));
    fireEvent.click(screen.getByRole('button', { name: 'Participants' }));
    expect(screen.queryByRole('button', { name: 'Profiles' })).not.toBeInTheDocument();
    openConstruct('Individuals');
    const individuals = within(screen.getByRole('region', { name: 'Individuals' }));
    const profile = individuals.getByRole('combobox', { name: 'Profile' });
    expect(within(profile).getByRole('option', { name: 'Ada Lovelace' })).toHaveValue('Ada_Lovelace');
    expect(within(profile).queryByRole('option', { name: 'Team' })).not.toBeInTheDocument();
    expect(individuals.queryByRole('textbox', { name: /^Name/ })).not.toBeInTheDocument();
    expect(individuals.queryByRole('combobox', { name: 'Role' })).not.toBeInTheDocument();
    expect(individuals.getByRole('spinbutton', { name: 'Vote value' })).toBeInTheDocument();
    expect(individuals.getByRole('link', { name: 'Team Card' })).toHaveAttribute('href', '/team-card');
    fireEvent.click(individuals.getByRole('button', { name: 'Add individual' }));
    expect(individuals.getByRole('alert')).toBeInTheDocument();
    choose(profile, 'Ada_Lovelace');
    fireEvent.click(individuals.getByRole('button', { name: 'Add individual' }));
    const document = store.getState().governance['project:project-a'].document;
    expect(document.individuals).toContainEqual(expect.objectContaining({ name: 'Ada_Lovelace', profile: 'Ada_Lovelace' }));
    expect(document.profiles).toContainEqual({ name: 'Ada_Lovelace' });
    expect(individuals.getByText('Ada Lovelace', { selector: 'span' })).toBeInTheDocument();
    act(() => store.dispatch(setTeamModel({ elements: {
      person: { id: 'person', type: 'UserModelName', className: 'Participant', name: 'Participant', attributes: ['label'] },
      label: { name: 'label = Grace Hopper' },
    }, relationships: {} })));
    expect(individuals.getByText('Grace Hopper', { selector: 'span' })).toBeInTheDocument();
    expect(store.getState().governance['project:project-a'].document.individuals).toContainEqual(
      expect.objectContaining({ name: 'Grace_Hopper', profile: 'Grace_Hopper', teamParticipantId: 'person' }),
    );
    act(() => store.dispatch(setTeamModel({ elements: {}, relationships: {} })));
    expect(store.getState().governance['project:project-a'].document.individuals).toEqual([]);
    expect(within(profile).queryByRole('option', { name: 'Ada Lovelace' })).not.toBeInTheDocument();
    fireEvent.click(individuals.getByRole('link', { name: 'Team Card' }));
    expect(screen.getByTestId('current-path')).toHaveTextContent('/team-card');
  });
  it('applies a template and copies or downloads its local DSL', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', Object.create(navigator, { clipboard: { value: { writeText } } }));
    const { container } = mount();
    expect(container.querySelector('iframe')).toBeNull();
    expect(screen.getByText('How it works')).toBeVisible();
    expect(screen.getByText(/Select a pre-built governance template/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Download policy' })).toBeDisabled();
    applyMajorityTemplate();
    expect(screen.getByText(/Best for: Pull request approvals/)).toBeVisible();
    const dsl = within(screen.getByRole('region', { name: 'Live DSL preview' })).getByText(
      /MajorityPolicy majority_policy/,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Copy DSL' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(dsl.textContent));
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Download policy' }));
    expect(downloadFile).toHaveBeenCalledWith(
      dsl.textContent,
      expect.stringMatching(/^governance_policy_\d{8}_\d{6}\.txt$/),
    );
  });

  it('shows only the construct headers when entering each authoring tab', () => {
    mount();
    const constructs = [
      { tab: 'Scopes', sections: ['Projects', 'Activities', 'Tasks'], add: 'Add project' },
      { tab: 'Participants', sections: ['Roles', 'Individuals', 'Agents'], add: 'Add role' },
      { tab: 'Policies', sections: ['Single policies', 'Composed policies'], add: 'Add composed policy' },
    ];
    for (const { tab, sections, add } of constructs) {
      fireEvent.click(screen.getByRole('button', { name: tab }));
      for (const name of sections) {
        expect(screen.getByRole('button', { name })).toHaveAttribute('aria-expanded', 'false');
      }
      expect(screen.queryByRole('button', { name: add })).not.toBeInTheDocument();
    }
    openConstruct('Composed policies');
    expect(screen.getByRole('button', { name: 'Phases' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('button', { name: 'Add phase' })).not.toBeInTheDocument();
  });

  it('keeps unsaved fields and preview across navigation and isolates project drafts', () => {
    const { rerender, view, store } = mount();
    applyMajorityTemplate();
    fireEvent.click(screen.getByRole('button', { name: 'Scopes' }));
    const projectName = () =>
      within(screen.getByRole('region', { name: 'Projects' })).getByRole('textbox', { name: /^Name/ });
    const projects = openConstruct('Projects');
    choose(projectName(), 'UnsubmittedProject');
    fireEvent.click(projects);
    expect(screen.queryByRole('button', { name: 'Add project' })).not.toBeInTheDocument();
    openConstruct('Projects');
    expect(projectName()).toHaveValue('UnsubmittedProject');
    rerender(view(false));
    rerender(view(true));
    openConstruct('Projects');
    expect(projectName()).toHaveValue('UnsubmittedProject');
    expect(screen.getByText('How scope inheritance works:')).toBeVisible();
    openConstruct('Tasks');
    expect(screen.getByRole('combobox', { name: /^parent activity$/i })).toHaveAccessibleDescription(
      "Assign this task to an activity — it inherits the activity's policy unless it has its own",
    );
    expect(screen.getByText(/MajorityPolicy majority_policy/)).toBeInTheDocument();
    actSwitch('project-b');
    expect(screen.getByRole('button', { name: 'Quick start' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByText(/MajorityPolicy majority_policy/)).toBeNull();
    actSwitch('project-a');
    openConstruct('Projects');
    expect(projectName()).toHaveValue('UnsubmittedProject');

    function actSwitch(projectId: string) {
      act(() => {
        store.dispatch(switchProject(projectId));
      });
    }
  });

  it('blocks invalid participants and adds a composed policy with validated phase conditions', () => {
    mount();
    applyMajorityTemplate();
    fireEvent.click(screen.getByRole('button', { name: 'Participants' }));
    openConstruct('Roles');
    const roles = within(screen.getByRole('region', { name: 'Roles' }));
    choose(roles.getByRole('textbox', { name: /^Name/ }), 'Voter');
    fireEvent.click(roles.getByRole('button', { name: 'Add role' }));
    expect(roles.getByRole('alert')).toHaveTextContent('This name is already in use.');

    fireEvent.click(screen.getByRole('button', { name: 'Policies' }));
    openConstruct('Composed policies');
    const composed = within(screen.getByRole('region', { name: 'Composed policies' }));
    choose(composed.getByRole('textbox', { name: /^Name/ }), 'ReleaseDecision');
    choose(composed.getByRole('combobox', { name: 'Scope' }), 'MyProject');
    fireEvent.click(composed.getByRole('button', { name: 'Add composed policy' }));
    expect(composed.getByRole('alert')).toHaveTextContent('Add at least one phase.');
    expect(composed.queryByText('governance.help.entries.phases.empty')).toBeNull();

    openConstruct('Phases');
    const phase = within(composed.getByRole('region', { name: 'Phases' }));
    choose(phase.getByRole('textbox', { name: /^Name/ }), 'ReviewPhase');
    fireEvent.click(phase.getByRole('checkbox', { name: 'Voter' }));
    fireEvent.click(phase.getByText('Conditions', { exact: true }));
    choose(phase.getByRole('combobox', { name: 'Condition type' }), 'Deadline');
    expect(phase.getByRole('textbox', { name: 'Date' })).toHaveAccessibleDescription(
      'Specific deadline date (optional, can be used with or without offset)',
    );
    choose(phase.getByRole('textbox', { name: 'Date' }), '31/02/2028');
    fireEvent.click(phase.getByRole('button', { name: 'Add condition' }));
    expect(phase.getByRole('alert')).toHaveTextContent('Enter a valid date');
    choose(phase.getByRole('textbox', { name: 'Date' }), '29/02/2028');
    fireEvent.click(phase.getByRole('button', { name: 'Add condition' }));
    fireEvent.click(phase.getByRole('button', { name: 'Add phase' }));
    fireEvent.click(composed.getByRole('button', { name: 'Add composed policy' }));
    const preview = screen.getByRole('region', { name: 'Live DSL preview' });
    expect(preview).toHaveTextContent('ComposedPolicy ReleaseDecision');
    expect(preview).toHaveTextContent('MajorityPolicy ReviewPhase');
    expect(preview).toHaveTextContent('Deadline: 29/02/2028');
  }, 10_000);
});
