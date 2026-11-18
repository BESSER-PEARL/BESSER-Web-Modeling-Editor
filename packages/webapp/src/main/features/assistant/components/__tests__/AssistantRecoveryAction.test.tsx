import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AssistantRecoveryAction } from '../AssistantRecoveryAction';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }));

afterEach(() => {
  delete (window as unknown as { besserDesktop?: unknown }).besserDesktop;
});

describe('AssistantRecoveryAction', () => {
  it('offers the user’s own key after an auth or limit error', () => {
    const onAddKey = vi.fn();
    render(<AssistantRecoveryAction meta={{ needsApiKey: true }} onAddKey={onAddKey} />);
    fireEvent.click(screen.getByRole('button', { name: 'assistant.chat.addApiKey' }));
    expect(onAddKey).toHaveBeenCalled();
  });

  it('opens the engine’s Settings, not "Add your API key", for an engine that needs the user', () => {
    const openSettings = vi.fn();
    (window as unknown as { besserDesktop?: unknown }).besserDesktop = { isDesktop: true, runtime: {}, openSettings };
    render(
      <AssistantRecoveryAction meta={{ engineAction: 'needs-sign-in', engine: 'claude-code' }} onAddKey={vi.fn()} />,
    );
    expect(screen.queryByRole('button', { name: 'assistant.chat.addApiKey' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'desktop.assistant.openEngineSettings' }));
    expect(openSettings).toHaveBeenCalled();
  });

  it('shows nothing for an engine at its usage limit', () => {
    (window as unknown as { besserDesktop?: unknown }).besserDesktop = {
      isDesktop: true,
      runtime: {},
      openSettings: vi.fn(),
    };
    const { container } = render(
      <AssistantRecoveryAction meta={{ engineAction: 'rate-limited' }} onAddKey={vi.fn()} />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
