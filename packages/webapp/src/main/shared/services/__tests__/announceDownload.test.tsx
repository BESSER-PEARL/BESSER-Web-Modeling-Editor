/**
 * The message after a download, with the real toasts: which file it was and, for a web app, what to do with it.
 */
import React from 'react';
import { ToastContainer } from 'react-toastify';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { announceDownload, downloadName } from '../file-download/announceDownload';
import { hasAccounts, hasStartScript, startCommand } from '../file-download/webAppStart';

vi.mock('../file-download/webAppStart', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../file-download/webAppStart')>()),
  hasStartScript: vi.fn(async () => true),
  hasAccounts: vi.fn(async () => false),
}));

const phone = (coarse: boolean) =>
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: coarse && query === '(pointer: coarse)', addEventListener: vi.fn(), removeEventListener: vi.fn() }));

const toasts = () => [...document.querySelectorAll<HTMLElement>('.Toastify__toast')];
const announce = async (generator: string | undefined, file: string) => {
  await act(() => announceDownload(generator, file, new Blob(['zip'])));
  await screen.findByText(new RegExp(`${file.replace('.', '\\.')} was downloaded`));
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
  it('names the file of a web app and how to start it, and stays until it is closed', async () => {
    await announce('web_app', 'web_app.zip');

    expect(screen.getByText('Your web app is ready: web_app.zip was downloaded.')).toBeInTheDocument();
    const text = toasts()[0].textContent!;
    // What the computer needs comes before the command, and the way over the README stays.
    expect(text.indexOf('Python 3.11 or later')).toBeGreaterThan(0);
    expect(text.indexOf('Node.js 22 or later')).toBeLessThan(text.indexOf(startCommand('web_app.zip')));
    expect(text).toMatch(/Downloads folder.*another name.*follow the README inside/);
    expect(screen.queryByText(/phone/)).not.toBeInTheDocument();
    // No progress bar is no timer, and a click on the text does not close it.
    expect(document.querySelector('.Toastify__progress-bar--animated')).toBeNull();
    fireEvent.click(toasts()[0]);
    expect(toasts()[0].className).not.toContain('exit');
  });

  it('says who makes the first account, only for an app with sign-in', async () => {
    const sentence = 'On the page that opens, make the first account: it is the administrator.';
    await announce('web_app', 'open.zip');
    expect(screen.queryByText(sentence)).not.toBeInTheDocument();

    vi.mocked(hasAccounts).mockResolvedValueOnce(true);
    await announce('web_app', 'closed.zip');
    expect(screen.getByText(sentence)).toBeInTheDocument();
  });

  it('copies the command, or selects it where the page has no clipboard', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, platform: 'MacIntel', userAgent: '', clipboard: { writeText } });
    await announce('web_app', 'web_app.zip');
    fireEvent.click(screen.getByRole('button', { name: 'Copy command' }));
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith(startCommand('web_app.zip', 'Terminal'));

    writeText.mockRejectedValue(new Error('not allowed'));
    fireEvent.click(screen.getByRole('button', { name: 'Copied' }));
    await waitFor(() => expect(window.getSelection()?.toString()).toBe(startCommand('web_app.zip', 'Terminal')));
  });

  it('points to the README when the ZIP has no single app to start', async () => {
    vi.mocked(hasStartScript).mockResolvedValueOnce(false);
    await announce('web_app', 'web_app.zip');
    expect(screen.getByText('Unzip it, then follow the README inside to start the app.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copy command' })).not.toBeInTheDocument();
  });

  it('gives only a web app a name of its own', () => {
    expect(downloadName('web_app', 'web_app.zip')).toMatch(/^web_app-\d{4}-\d{6}\.zip$/);
    expect(downloadName('django', 'django_project.zip')).toBe('django_project.zip');
  });

  it('says on a phone that the app is started on a computer and then opens on the phone', async () => {
    phone(true);
    await announce('web_app', 'web_app.zip');
    expect(screen.queryByRole('button', { name: 'Copy command' })).not.toBeInTheDocument();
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
    await waitFor(() => expect(screen.queryByText(/first\.zip was/)).not.toBeInTheDocument());
    expect(screen.getByText(/second\.zip was/)).toBeInTheDocument();
  });

  it.each(['python', 'backend', 'agent', undefined])('only names the file of another generator (%s), also on a phone', async (generator) => {
    phone(true);
    await announce(generator, 'result.zip');
    expect(toasts()[0].textContent).toBe('result.zip was downloaded.');
  });
});
