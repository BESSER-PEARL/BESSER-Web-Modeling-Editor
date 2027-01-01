import React from 'react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import i18n from '../../../../shared/i18n';
import { GeneratorConfigDialogs } from '../GeneratorConfigDialogs';
import { DEFAULT_FORECASTER_CONFIG } from '../../hooks/useGenerateCode';
import { createDefaultProject } from '../../../../shared/types/project';

vi.stubGlobal('ResizeObserver', class {
  observe() {}
  unobserve() {}
  disconnect() {}
});

const projectState = vi.hoisted(() => ({ currentProject: null as any }));
vi.mock('../../../../app/hooks/useProject', () => ({ useProject: () => projectState }));

afterEach(() => { cleanup(); projectState.currentProject = null; });

const CurrentPath = () => <span data-testid="current-path">{useLocation().pathname}</span>;

const handlerNames = [
  'setConfigDialog', 'onOptionChange', 'onOptionsGenerate',
  'onQiskitProviderChange', 'onQiskitBackendChange', 'onQiskitShotsChange', 'onAgentModeChange', 'onStoredAgentConfigToggle',
  'onSelectedAgentVariantIdChange', 'onAgentGenerationModeChange', 'onWebAppVersionModeChange',
  'onWebAppSelectedProfileIdChange', 'onDjangoDeploy', 'onAgentGenerate', 'onQiskitGenerate',
  'onWebAppGenerate', 'onForecasterConfigChange', 'onForecasterGenerate',
] as const;

/** An option as the backend declares it. */
const option = (name: string, declared: Record<string, unknown> = {}) => ({
  name, label: `${name} label`, description: `${name} description`, type: 'string', choices: [], suggestions: [],
  default: '', names: null, optional: false, needs: null, ...declared,
});

const renderDialogs = (overrides: Record<string, unknown> = {}) => {
  const handlers = Object.fromEntries(handlerNames.map((name) => [name, vi.fn()]));
  const props = {
    ...handlers,
    configDialog: 'options',
    isLocalEnvironment: true,
    isGenerating: false,
    isDeploying: false,
    optionsGenerator: 'django',
    generatorOptions: [
      option('project_name', { default: 'my_project' }), option('app_name', { default: 'core_app' }),
      option('containerization', { type: 'boolean', default: false }),
    ],
    optionValues: { project_name: 'my_project', app_name: 'my_app', containerization: false },
    optionClassNames: [],
    agentMode: 'original', storedAgentConfigurations: [], storedAgentMappings: [],
    selectedStoredAgentConfigIds: [], agentVariantOptions: [], selectedAgentVariantId: '', agentGenerationMode: 'none',
    qiskitProvider: 'ibm', qiskitBackend: 'aer_simulator', qiskitShots: 1024,
    forecasterConfig: { ...DEFAULT_FORECASTER_CONFIG },
    webAppChecklist: null, webAppVersionMode: 'base', webAppSelectedProfileId: '', webAppAddPages: false,
    ...overrides,
  };
  render(
    <MemoryRouter>
      <GeneratorConfigDialogs {...(props as any)} />
      <CurrentPath />
    </MemoryRouter>,
  );
  return handlers as Record<(typeof handlerNames)[number], ReturnType<typeof vi.fn>>;
};

describe('GeneratorConfigDialogs — Agent', () => {
  it('shows the default notice for an untouched agent, including one with personalization variants', () => {
    const project = createDefaultProject('Project', '', 'user');
    project.diagrams.AgentDiagram[0].config = { personalizedVariants: [] };
    projectState.currentProject = project;
    renderDialogs({ configDialog: 'agent' });
    expect(screen.getByText(i18n.t('generation.agent.usingDefaultConfig'))).toBeInTheDocument();
  });

  it.each(['runtime', 'yaml'])('does not claim defaults after %s configuration is changed', (kind) => {
    const project = createDefaultProject('Project', '', 'user');
    if (kind === 'runtime') project.diagrams.AgentDiagram[0].config = { agentPlatform: 'telegram' };
    else project.diagrams.AgentDiagram[0].configYaml = 'agent:\n  check_transitions_delay: 3';
    projectState.currentProject = project;
    renderDialogs({ configDialog: 'agent' });
    expect(screen.queryByText(i18n.t('generation.agent.usingDefaultConfig'))).not.toBeInTheDocument();
  });

  it('shows one configuration action and no translation controls', () => {
    const handlers = renderDialogs({ configDialog: 'agent' });
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: i18n.t('generation.agent.title') })).toBeInTheDocument();
    expect(within(dialog).getByText(i18n.t('generation.agent.platform'))).toBeInTheDocument();
    expect(within(dialog).getByText(i18n.t('generation.agent.intentRecognition'))).toBeInTheDocument();
    expect(within(dialog).queryByLabelText(i18n.t('generation.agent.sourceLanguage'))).not.toBeInTheDocument();
    expect(within(dialog).queryByLabelText(i18n.t('generation.agent.addSpokenLanguage'))).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: i18n.t('generation.agent.configureTechnologies') })).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: i18n.t('generation.agent.editInAgentConfig') }));
    expect(handlers.setConfigDialog).toHaveBeenCalledWith('none');
    expect(screen.getByTestId('current-path')).toHaveTextContent('/agent-config');
  });

  it('keeps personalized variant selection and agent generation', () => {
    const handlers = renderDialogs({ configDialog: 'agent', agentVariantOptions: [{ id: 'v', label: 'Profile' }] });
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('radio', { name: i18n.t('generation.agent.personalizationAll') }));
    expect(handlers.onAgentGenerationModeChange).toHaveBeenCalledWith('personalization');
    fireEvent.submit(dialog.querySelector('form')!);
    expect(handlers.onAgentGenerate).toHaveBeenCalledTimes(1);
  });
});

describe('GeneratorConfigDialogs — Django', () => {
  it('orders the footer Cancel, Deploy, Generate with Generate as the submit button', () => {
    renderDialogs();
    const dialog = screen.getByRole('dialog');
    const footerButtons = within(dialog)
      .getAllByRole('button')
      .filter((b) => [i18n.t('common.cancel'), i18n.t('generation.deploy'), i18n.t('generation.generate')].includes(b.textContent ?? ''));
    expect(footerButtons.map((b) => b.textContent)).toEqual([
      i18n.t('common.cancel'),
      i18n.t('generation.deploy'),
      i18n.t('generation.generate'),
    ]);
    expect(footerButtons[2]).toHaveAttribute('type', 'submit');
    expect(footerButtons[1]).toHaveAttribute('type', 'button');
  });

  it('submits on Enter in a field, and does not deploy', () => {
    const handlers = renderDialogs();
    fireEvent.submit(screen.getByLabelText('project_name label').closest('form')!);
    expect(handlers.onOptionsGenerate).toHaveBeenCalledTimes(1);
    expect(handlers.onDjangoDeploy).not.toHaveBeenCalled();
  });

  it('offers Deploy for Django only', () => {
    renderDialogs({ optionsGenerator: 'sql' });
    expect(screen.queryByRole('button', { name: i18n.t('generation.deploy') })).not.toBeInTheDocument();
  });
});

describe('GeneratorConfigDialogs — options the backend declares', () => {
  // Radix renders a hidden native <select> per Select inside a form; changing it is how a test picks a value.
  const pick = (value: string) => fireEvent.change(screen.getByRole('dialog').querySelector('select')!, { target: { value } });
  const picks = () => Array.from(screen.getByRole('dialog').querySelectorAll('option')).map((o) => o.textContent);

  it('names the generator as the menu does, and describes each option', () => {
    renderDialogs();
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Django Project' })).toBeInTheDocument();
    expect(within(dialog).getByLabelText('app_name label')).toHaveAccessibleDescription('app_name description');
  });

  it('reports a text, a number and a yes or no', () => {
    const handlers = renderDialogs({
      generatorOptions: [option('name'), option('size', { type: 'integer', default: 1 }), option('docker', { type: 'boolean', default: false })],
      optionValues: { name: 'a', size: 1, docker: false },
    });
    fireEvent.change(screen.getByLabelText('name label'), { target: { value: 'b' } });
    fireEvent.change(screen.getByLabelText('size label'), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'docker label' }));
    expect(handlers.onOptionChange.mock.calls).toEqual([['name', 'b'], ['size', 3], ['docker', true]]);
  });

  it('offers the declared choices by their names', () => {
    const handlers = renderDialogs({
      optionsGenerator: 'sql', optionValues: { db: 'sqlite' },
      generatorOptions: [option('db', { default: 'sqlite', choices: [{ value: 'sqlite', label: 'SQLite' }, { value: 'mssql', label: 'SQL Server' }] })],
    });
    expect(picks()).toEqual(['SQLite', 'SQL Server']);
    pick('mssql');
    expect(handlers.onOptionChange).toHaveBeenCalledWith('db', 'mssql');
  });

  it('keeps one of several choices, in the declared order', () => {
    const methods = option('methods', { type: 'array', default: ['GET', 'POST'], choices: [{ value: 'GET', label: 'GET' }, { value: 'POST', label: 'POST' }] });
    const handlers = renderDialogs({ generatorOptions: [methods], optionValues: { methods: ['POST'] } });
    expect(screen.getByRole('checkbox', { name: 'POST' })).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: 'GET' }));
    expect(handlers.onOptionChange).toHaveBeenCalledWith('methods', ['GET', 'POST']);
  });

  it('offers the classes of the model where an option names one, and none', () => {
    const handlers = renderDialogs({
      optionsGenerator: 'supabase', optionClassNames: ['Note', 'Member'], optionValues: { root: 'User' },
      generatorOptions: [option('root', { default: 'User', names: 'class', optional: true })],
    });
    // The default names a class this model does not have
    expect(screen.getByRole('combobox', { name: 'root label' })).toHaveTextContent('None');
    expect(picks()).toEqual(['None', 'Note', 'Member']);
    pick('Member');
    expect(handlers.onOptionChange).toHaveBeenCalledWith('root', 'Member');
  });

  const renderWebApp = (overrides: Record<string, unknown>) => {
    const diagram = { label: 'Class Diagram', title: 'Shop', exists: true, hasContent: true, required: true };
    return renderDialogs({
      webAppChecklist: {
        classDiagram: diagram, guiDiagram: diagram, agentDiagram: { ...diagram, required: false }, canGenerate: true,
        createsScreens: false, needsClasses: false, classesWithoutPages: [], expectsPages: false, variantProfiles: [], hasAnyVariant: false,
      },
      configDialog: 'web_app_checklist', optionsGenerator: 'web_app',
      ...overrides,
    });
  };

  it('shows the options of the web app in its checklist', () => {
    renderWebApp({ optionValues: { more: false }, generatorOptions: [option('more', { type: 'boolean', default: false })] });
    expect(screen.getByRole('checkbox', { name: 'more label' })).not.toBeChecked();
  });

  describe('with a sign-in box on a page', () => {
    const LOGIN = { type: 'div', components: [{ type: 'login' }] };
    const TEXT = { type: 'text' };
    const openWith = (pages: unknown[], overrides: Record<string, unknown> = {}) => {
      const project = createDefaultProject('Project', '', 'user');
      project.diagrams.GUINoCodeDiagram[0].model = { pages, styles: [] } as never;
      projectState.currentProject = project;
      renderWebApp({
        optionValues: { accounts: false, tests: false },
        generatorOptions: ['accounts', 'tests'].map((name) => option(name, { type: 'boolean', default: false })),
        ...overrides,
      });
      return screen.getByRole('checkbox', { name: 'accounts label' });
    };
    const page = (id: string, components: unknown[], more = {}) => ({ id, frames: [{ component: { type: 'wrapper', components } }], ...more });

    it('shows that people sign in, and why, and leaves the other options alone', () => {
      const accounts = openWith([page('home', [TEXT]), page('start', [LOGIN]), page('other', [LOGIN, LOGIN])]);
      expect(accounts).toBeChecked();
      expect(accounts).toBeDisabled();
      expect(accounts).toHaveAccessibleDescription(`accounts description ${i18n.t('generation.options.accountsOn')}`);
      expect(screen.getByRole('checkbox', { name: 'tests label' })).toBeEnabled();
    });

    it('leaves the choice to the user when no page has one, or a page is broken', () => {
      const accounts = openWith([page('home', [TEXT]), null, { id: 'x' }]);
      expect(accounts).not.toBeChecked();
      expect(accounts).toBeEnabled();
    });

    it.each([['base', false], ['profile', true], ['all', false]])('looks at the versions of the app that are generated: %s', (webAppVersionMode, isOn) => {
      const variants = JSON.stringify([{ id: 'v', profileId: 'u', profileName: 'Nurse', snapshot: { components: [LOGIN], css: [] } }]);
      const accounts = openWith([page('home', [TEXT], { besserPageVariants: variants })], { webAppVersionMode, webAppSelectedProfileId: 'u' });
      expect((accounts as HTMLButtonElement).disabled).toBe(isOn);
    });
  });
});

describe('GeneratorConfigDialogs — while a generation runs', () => {
  it.each([
    ['options'], ['agent'], ['qiskit'], ['forecaster'],
    ['web_app_checklist'],
  ])('%s shows a busy button that takes no click', (configDialog) => {
    renderDialogs({ configDialog, isGenerating: true });
    const dialog = screen.getByRole('dialog');
    const button = within(dialog).getByRole('button', { name: i18n.t('menu.generate.generating') });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');
    // Closing the dialog does not stop the run, so nothing says "Cancel".
    expect(within(dialog).queryByRole('button', { name: i18n.t('common.cancel') })).not.toBeInTheDocument();
  });
});

describe('GeneratorConfigDialogs — while the app is deployed', () => {
  it('shows it on Deploy, not on Generate, which still works', () => {
    const handlers = renderDialogs({ isDeploying: true });
    const dialog = screen.getByRole('dialog');
    const deploy = within(dialog).getByRole('button', { name: i18n.t('generation.deploy') });
    expect(deploy).toBeDisabled();
    expect(deploy).toHaveAttribute('aria-busy', 'true');
    expect(within(dialog).queryByRole('button', { name: i18n.t('menu.generate.generating') })).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: i18n.t('generation.generate') }));
    expect(handlers.onOptionsGenerate).toHaveBeenCalledTimes(1);
    // Closing the dialog does not stop the deployment, so nothing says "Cancel".
    expect(within(dialog).queryByRole('button', { name: i18n.t('common.cancel') })).not.toBeInTheDocument();
  });
});

describe('GeneratorConfigDialogs — Forecaster', () => {
  const field = (key: string) => screen.getByLabelText(new RegExp(`^${i18n.t(`generation.forecaster.${key}`)}`));

  it('opens pre-filled with the defaults and generates on submit', () => {
    const handlers = renderDialogs({ configDialog: 'forecaster' });
    expect(screen.getByRole('dialog')).toHaveTextContent(i18n.t('generation.forecaster.title'));
    expect(field('window')).toHaveValue(24);
    expect(field('horizon')).toHaveValue(12);
    expect(field('season')).toHaveValue(12);
    expect(screen.getByRole('combobox', { name: new RegExp(`^${i18n.t('generation.forecaster.difference')}`) }))
      .toHaveTextContent(i18n.t('generation.forecaster.differenceSeasonal'));
    expect(screen.getByRole('checkbox', { name: i18n.t('generation.forecaster.log') })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: i18n.t('generation.forecaster.channelLast') })).not.toBeChecked();
    fireEvent.submit(screen.getByRole('dialog').querySelector('form')!);
    expect(handlers.onForecasterGenerate).toHaveBeenCalledTimes(1);
  });

  it('sends each change as a partial update', () => {
    const handlers = renderDialogs({ configDialog: 'forecaster' });
    fireEvent.change(field('window'), { target: { value: '36' } });
    expect(handlers.onForecasterConfigChange).toHaveBeenCalledWith({ window: 36 });
    fireEvent.click(screen.getByRole('checkbox', { name: i18n.t('generation.forecaster.calendar') }));
    expect(handlers.onForecasterConfigChange).toHaveBeenCalledWith({ calendar: false });
  });

  it('does not generate while a setting is out of range', () => {
    const handlers = renderDialogs({ configDialog: 'forecaster', forecasterConfig: { ...DEFAULT_FORECASTER_CONFIG, window: 0 } });
    expect(screen.getByRole('button', { name: i18n.t('generation.generate') })).toBeDisabled();
    fireEvent.submit(screen.getByRole('dialog').querySelector('form')!);
    expect(handlers.onForecasterGenerate).not.toHaveBeenCalled();
  });

  it('accepts the large values the backend accepts', () => {
    renderDialogs({ configDialog: 'forecaster', forecasterConfig: { ...DEFAULT_FORECASTER_CONFIG, window: 5000, season: 52 } });
    expect(screen.getByRole('button', { name: i18n.t('generation.generate') })).toBeEnabled();
  });

  it('clears the shown errors on Cancel', () => {
    const handlers = renderDialogs({ configDialog: 'forecaster', forecasterConfig: { ...DEFAULT_FORECASTER_CONFIG, window: 0 } });
    fireEvent.blur(field('window'));
    expect(screen.getByRole('alert')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: i18n.t('common.cancel') }));
    expect(handlers.setConfigDialog).toHaveBeenCalledWith('none');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('GeneratorConfigDialogs — Qiskit', () => {
  // Radix renders a hidden native <select> per Select inside a form; changing it is how a test picks a value.
  const nativeSelect = (dialog: HTMLElement, value: string) =>
    Array.from(dialog.querySelectorAll('select')).find((s) => Array.from(s.options).some((o) => o.value === value))!;
  const backendTrigger = () => screen.getByRole('combobox', { name: i18n.t('generation.qiskit.executionBackend') });

  it('keeps the Aer and IBM Quantum backends for IBM', () => {
    renderDialogs({ configDialog: 'qiskit', qiskitProvider: 'ibm' });
    expect(backendTrigger()).toHaveTextContent(i18n.t('generation.qiskit.backendAerSimulator'));
    expect(nativeSelect(screen.getByRole('dialog'), 'ibm_quantum')).toBeTruthy();
  });

  it('offers only the Quobly emulators for Quobly', () => {
    renderDialogs({ configDialog: 'qiskit', qiskitProvider: 'quobly' });
    expect(backendTrigger()).toHaveTextContent(i18n.t('generation.qiskit.backendQuoblySimulator'));
    const values = Array.from(screen.getByRole('dialog').querySelectorAll('option')).map((o) => o.value);
    expect(values).not.toContain('ibm_quantum');
  });

  it('moves real IBM hardware to the noiseless emulator when Quobly is chosen', () => {
    const handlers = renderDialogs({ configDialog: 'qiskit', qiskitProvider: 'ibm', qiskitBackend: 'ibm_quantum' });
    fireEvent.change(nativeSelect(screen.getByRole('dialog'), 'quobly'), { target: { value: 'quobly' } });
    expect(handlers.onQiskitProviderChange).toHaveBeenCalledWith('quobly');
    expect(handlers.onQiskitBackendChange).toHaveBeenCalledWith('aer_simulator');
  });

  it('generates with the settings held by the generation state', () => {
    const handlers = renderDialogs({ configDialog: 'qiskit', qiskitProvider: 'quobly' });
    fireEvent.submit(screen.getByRole('dialog').querySelector('form')!);
    expect(handlers.onQiskitGenerate).toHaveBeenCalledTimes(1);
  });
});
