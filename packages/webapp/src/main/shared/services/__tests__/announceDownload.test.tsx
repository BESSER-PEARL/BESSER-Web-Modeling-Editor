/**
 * The message after a download, with the real toasts: which file it was and, for a web app, what to do with it.
 */
import React from 'react';
import { ToastContainer } from 'react-toastify';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { announceDownload } from '../file-download/announceDownload';

const phone = (coarse: boolean) =>
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: coarse && query === '(pointer: coarse)', addEventListener: vi.fn(), removeEventListener: vi.fn() }));

const toasts = () => [...document.querySelectorAll<HTMLElement>('.Toastify__toast')];
const announce = async (generator: string | undefined, file: string) => {
  act(() => announceDownload(generator, file));
  await screen.findByText(new RegExp(file.replace('.', '\\.')));
};

beforeEach(() => {
  window.localStorage.clear();
  phone(false);
  render(<ToastContainer />);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('announceDownload', () => {
  it('names the file of a web app and the next step, and stays until it is closed', async () => {
    await announce('web_app', 'web_app.zip');

    expect(screen.getByText('Your web app is ready: web_app.zip was downloaded.')).toBeInTheDocument();
    expect(screen.getByText(/Unzip it, then follow the README inside/)).toBeInTheDocument();
    expect(screen.queryByText(/phone/)).not.toBeInTheDocument();
    // No progress bar is no timer, and a click on the text does not close it.
    expect(document.querySelector('.Toastify__progress-bar--animated')).toBeNull();
    fireEvent.click(toasts()[0]);
    expect(toasts()[0].className).not.toContain('exit');
  });

  it('says on a phone that the app is started on a computer and then opens on the phone', async () => {
    phone(true);
    await announce('web_app', 'web_app.zip');
    expect(screen.getByText(/has to be started on a computer.*Your phone can then open the app in the same network/)).toBeInTheDocument();
  });

  it('asks for a star only once the message about the web app is closed', async () => {
    await announce('web_app', 'web_app.zip');
    expect(screen.queryByRole('link', { name: 'Star on GitHub' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'close' }));
    fireEvent.animationEnd(toasts()[0]);
    expect(await screen.findByRole('link', { name: 'Star on GitHub' })).toBeInTheDocument();
  });

  it('shows one message about a web app at a time', async () => {
    await announce('web_app', 'first.zip');
    await announce('web_app', 'second.zip');
    fireEvent.animationEnd(toasts().find((element) => element.textContent?.includes('first.zip'))!);
    await waitFor(() => expect(screen.queryByText(/first\.zip/)).not.toBeInTheDocument());
    expect(screen.getByText(/second\.zip/)).toBeInTheDocument();
  });

  it.each(['python', 'backend', 'agent', undefined])('only names the file of another generator (%s), also on a phone', async (generator) => {
    phone(true);
    await announce(generator, 'result.zip');
    expect(toasts()[0].textContent).toBe('result.zip was downloaded.');
  });
});
