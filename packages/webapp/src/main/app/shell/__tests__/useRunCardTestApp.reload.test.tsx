/**
 * After a page reload a finished run's card is read back from the saved
 * conversation and the store starts empty. The shell's test link (capability,
 * the project's stored app) and the card's test-app action must come back on
 * their own: "Try the app" while the project has no test app, "Open the test
 * app" once it has one (a clean run used to offer nothing then, so after a
 * reload, with the preview panel closed, the card had no way to the app), and
 * nothing once the run's files have expired.
 */
import React from 'react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const caps = vi.hoisted(() => ({ appHost: true }));
const appHost = vi.hoisted(() => ({
  createTestApp: vi.fn(),
  redeployTestApp: vi.fn(),
  createTestAppFromRun: vi.fn(),
  redeployTestAppFromRun: vi.fn(),
  getTestAppStatus: vi.fn(),
  removeTestApp: vi.fn(),
}));

vi.mock('../../../shared/services/analytics/lazy-analytics', () => ({ captureEvent: vi.fn() }));
vi.mock('../../../shared/api/appHost', () => appHost);
vi.mock('../../../shared/api/github', () => ({ isAppHostAvailable: () => Promise.resolve(caps.appHost) }));
vi.mock('../../../shared/services/specDrivenConfig', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../../../shared/services/specDrivenConfig')>();
  return {
    ...mod,
    getSpecDrivenConfig: vi.fn(() =>
      Promise.resolve({ ...mod.FALLBACK_SMART_GEN_CONFIG, download_ttl_seconds: HOURS_KEPT * 3600 }),
    ),
  };
});

import { ChatMessage, type Message } from '@/components/chatbot-kit/ui/chat-message';
import { useTestLink } from '../../../features/deploy/hooks/useTestLink';
import { reviveStoredConversation, serializeConversation } from '../../../features/assistant/hooks/assistantConversationStore';
import { specDrivenReducer, useRunTestApp } from '../../../features/spec-driven';
import { setProjectTestApp, getProjectTestApp } from '../../../shared/services/storage/testAppStorage';
import { createDefaultProject, type BesserProject } from '../../../shared/types/project';
import { useRunCardTestApp } from '../useRunCardTestApp';

const HOURS_KEPT = 24;
const HOUR = 3_600_000;
const RUN_ID = 'c'.repeat(32);
const project = createDefaultProject('Hotel', '', 'me');
const STORED_APP = { name: '8n7j23palr8n', key: 'k'.repeat(64), url: 'https://8n7j23palr8n.apps.example.org', source: 'agent_run' as const };

/** The finished card of the screenshot, saved and read back as a reload does. */
const reloadedCard = (finishedAt: number): Message => {
  const card: Message = {
    id: 'run-card',
    role: 'assistant',
    content: '',
    specDriven: {
      status: 'done',
      runId: RUN_ID,
      fileName: 'hotel.zip',
      isZip: true,
      phases: [],
      warnings: [],
      text: '',
      incomplete: false,
      blockerCount: 0,
      unresolvedBlockerCount: 0,
      generatorUsed: 'generate_fastapi_backend',
      fileCount: 35,
      finishedAt,
    },
  };
  const revived = reviveStoredConversation(serializeConversation([card], {}));
  expect(revived?.messages).toHaveLength(1);
  return revived!.messages[0];
};

const shown = vi.fn();

/** The page as it loads: the shell's test link and what it publishes, and the card the assistant renders. */
function Page({ project, card }: { project: BesserProject; card: Message }) {
  const testLink = useTestLink(project);
  useRunCardTestApp(testLink, shown);
  const testApp = useRunTestApp();
  return <ChatMessage {...card} testApp={testApp} />;
}

const load = async (card: Message) => {
  const store = configureStore({ reducer: { specDriven: specDrivenReducer } });
  render(
    <Provider store={store}>
      <Page project={project} card={card} />
    </Provider>,
  );
  // The capability and the run lifetimes arrive after the first render.
  await act(async () => {});
  return store;
};

const button = (name: string) => screen.queryByRole('button', { name });

beforeEach(() => {
  localStorage.clear();
  caps.appHost = true;
  shown.mockReset();
  Object.values(appHost).forEach((fn) => fn.mockReset());
});
afterEach(cleanup);

describe('Run card test app after a reload', () => {
  it('offers "Try the app" while the run is kept and the project has no test app', async () => {
    const store = await load(reloadedCard(Date.now() - HOUR));
    fireEvent.click(button('Try the app')!);
    expect(store.getState().specDriven.testAppRequest).toEqual({ runId: RUN_ID, automatic: false, clean: true });
  });

  it('offers "Open the test app" for a clean run once the project has one, and shows it on a click', async () => {
    setProjectTestApp(project.id, STORED_APP);
    appHost.getTestAppStatus.mockResolvedValue({ name: STORED_APP.name, status: 'ready', url: STORED_APP.url });
    await load(reloadedCard(Date.now() - HOUR));
    expect(button('Try the app')).toBeNull();
    await act(async () => fireEvent.click(button('Open the test app')!));
    expect(shown).toHaveBeenCalledTimes(1);
    expect(appHost.getTestAppStatus).toHaveBeenCalledWith(STORED_APP.name, STORED_APP.key);
  });

  it('falls back to "Try the app" when the stored test app has expired on the app host', async () => {
    setProjectTestApp(project.id, STORED_APP);
    appHost.getTestAppStatus.mockResolvedValue({ name: STORED_APP.name, status: 'not_found' });
    await load(reloadedCard(Date.now() - HOUR));
    await act(async () => fireEvent.click(button('Open the test app')!));
    expect(getProjectTestApp(project.id)).toBeNull();
    expect(button('Try the app')).not.toBeNull();
  });

  it('offers no test app once the run files have expired, and says so', async () => {
    setProjectTestApp(project.id, STORED_APP);
    await load(reloadedCard(Date.now() - (HOURS_KEPT + 1) * HOUR));
    expect(button('Try the app')).toBeNull();
    expect(button('Open the test app')).toBeNull();
    expect(screen.getByText(/no longer available/)).toBeInTheDocument();
  });

  it('offers nothing while the server has test links off', async () => {
    caps.appHost = false;
    await load(reloadedCard(Date.now() - HOUR));
    expect(button('Try the app')).toBeNull();
    expect(button('Open the test app')).toBeNull();
  });
});
