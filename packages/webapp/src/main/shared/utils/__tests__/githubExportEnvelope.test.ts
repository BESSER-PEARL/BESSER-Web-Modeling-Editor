/**
 * The project file a GitHub push writes as buml/diagrams.json (gaps G14, G40, G41, G45). Evidence:
 * quizapplication@caedc43, rectracker@62f5cba, pockindle@a87ed4f, TeachUsingAIVideo@101545f have no besserVersion
 * and no trace; pockindle@944d46f is a commit whose only change is exportedAt.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const getApiInfo = vi.hoisted(() => vi.fn(async () => ({ besser_version: '8.10.1' })));
vi.mock('../../api/apiInfo', () => ({ getApiInfo }));

import { buildGitHubExportEnvelope } from '../projectExportUtils';
import { _resetBesserVersionCacheForTests } from '../../services/besserVersion';
import { recordAssistantRequest, setTraceStorage } from '../../traceability/traceStore';
import { memoryTraceStorage } from '../../traceability/traceDatabase';
import { createDefaultProject, type BesserProject } from '../../types/project';

const withChat = (project: BesserProject): BesserProject => ({
  ...project,
  assistantConversation: { turns: [{ role: 'user', content: 'A shop for my cousin, budget 300 EUR' }], updatedAt: '' },
});

beforeEach(() => {
  localStorage.clear();
  setTraceStorage(memoryTraceStorage());
  _resetBesserVersionCacheForTests();
  getApiInfo.mockClear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('buildGitHubExportEnvelope', () => {
  it('stamps the BESSER version the backend runs, loading it first (G14)', async () => {
    const envelope = await buildGitHubExportEnvelope(createDefaultProject('Shop', '', 'me'));
    expect(getApiInfo).toHaveBeenCalledTimes(1);
    expect(envelope.besserVersion).toBe('8.10.1');
  });

  it('bundles the trace when the project records one, never personalization (G40)', async () => {
    const project = createDefaultProject('Shop', '', 'me');
    project.settings.traceabilityEnabled = true;
    project.settings.publishAssistantConversation = true;
    await recordAssistantRequest(project, 'A shop');
    const envelope = await buildGitHubExportEnvelope(project);
    expect(envelope.trace?.operations.length).toBeGreaterThan(0);
    expect(envelope.agentConfigurations).toBeUndefined();

    const untraced = await buildGitHubExportEnvelope(createDefaultProject('Notes', '', 'me'));
    expect(untraced.trace).toBeUndefined();
  });

  it('keeps the assistant chat by default and leaves it, and the trace that holds it, out on request (G41)', async () => {
    const project = withChat(createDefaultProject('Shop', '', 'me'));
    project.settings.traceabilityEnabled = true;
    await recordAssistantRequest(project, 'A shop for my cousin, budget 300 EUR');
    expect((await buildGitHubExportEnvelope(project)).project.assistantConversation?.turns).toHaveLength(1);

    project.settings.publishAssistantConversation = false;
    const envelope = await buildGitHubExportEnvelope(project);
    expect(envelope.project.assistantConversation).toBeUndefined();
    expect(envelope.trace).toBeUndefined();
    expect(JSON.stringify(envelope)).not.toContain('300 EUR');
  });

  it('leaves the trace out until the user chose to publish the chat in the push dialog', async () => {
    // Save, autosave, create repo and deploy show no choice: a user who never saw the dialog and clicked
    // "New chat" would otherwise push every request of the discarded chat into a possibly public repository.
    const project = createDefaultProject('Shop', '', 'me');
    project.settings.traceabilityEnabled = true;
    await recordAssistantRequest(project, 'A shop for my cousin, budget 300 EUR');
    const unset = await buildGitHubExportEnvelope(project);
    expect(unset.trace).toBeUndefined();
    expect(JSON.stringify(unset)).not.toContain('300 EUR');

    project.settings.publishAssistantConversation = true;
    expect((await buildGitHubExportEnvelope(project)).trace?.operations.length).toBeGreaterThan(0);
  });

  it('keeps exportedAt while nothing else changed, so a re-push changes no file (G45)', async () => {
    vi.useFakeTimers();
    const project = createDefaultProject('Shop', '', 'me');
    vi.setSystemTime(new Date('2026-11-26T13:33:04.224Z'));
    const first = await buildGitHubExportEnvelope(project);
    vi.setSystemTime(new Date('2026-11-26T14:04:47.803Z'));
    const again = await buildGitHubExportEnvelope(project);
    expect(again).toEqual(first);

    const changed = await buildGitHubExportEnvelope({ ...project, description: 'A shop with products' });
    expect(changed.exportedAt).toBe('2026-11-26T14:04:47.803Z');
  });
});
