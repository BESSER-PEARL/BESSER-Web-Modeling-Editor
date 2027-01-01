/** The sign-in box: which ways to sign in it stores, for the code generator, and what its settings let a user choose. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Component, Editor } from 'grapesjs';
import { registerLoginComponent } from '../component-registrars/registerLoginComponent';
import { addBlockToPage, arrangePalette } from '../setup/setupPalette';
import { headlessEditor } from './screens';

let editor: Editor;

beforeEach(() => {
  editor = headlessEditor();
  registerLoginComponent(editor);
});
afterEach(() => editor.destroy());

const pause = () => new Promise((resolve) => setTimeout(resolve, 5));
const load = (...components: object[]): Component[] => {
  editor.loadProjectData({ pages: [{ id: 'p', frames: [{ component: { type: 'wrapper', components } }] }] } as never);
  return editor.getWrapper()!.components().models;
};
/** The components as the project file has them. */
const saved = () => JSON.parse(JSON.stringify(editor.getWrapper()!.components()));
const stored = (login: Component) => {
  const { 'data-providers': providers, 'data-password': password, 'data-title': title } = login.getAttributes();
  return { providers, password, ...(title !== undefined && { title }) };
};

/** The boxes of the settings, by their text. */
const settingsOf = (component: Component) => {
  const type = (editor.TraitManager.getType('sign-in-ways') as any).prototype;
  const elInput: HTMLElement = type.createInput();
  document.body.replaceChildren(elInput);
  const draw = () => type.onUpdate({ elInput, component });
  // As the settings panel does
  component.getTrait('data-providers')!.on('change:value', draw);
  draw();
  const box = (text: string) => [...elInput.querySelectorAll('label')].find((row) => row.textContent === text)!.querySelector('input')!;
  return {
    elInput,
    click: (text: string) => box(text).click(),
    ticked: () => [...elInput.querySelectorAll('label')].filter((row) => row.querySelector('input')!.checked).map((row) => row.textContent),
    isLocked: (text: string) => box(text).disabled,
  };
};

it('is a block of the first group that opens its settings, and starts with user name and password', () => {
  arrangePalette(editor);
  const block = editor.Blocks.get('login')!;
  expect([(block.get('category') as any).id, block.getLabel(), block.get('select')]).toEqual(['basic', 'Sign-in box', true]);
  addBlockToPage(block, editor);
  expect(saved()).toEqual([expect.objectContaining({ type: 'login', attributes: expect.objectContaining({ 'data-providers': '', 'data-password': 'true' }) })]);
});

describe('its settings', () => {
  it('store the chosen ways in the agreed order and keep the last one', () => {
    const [login] = load({ type: 'login' });
    const settings = settingsOf(login);
    expect(settings.ticked()).toEqual(['User name and password']);
    expect(settings.isLocked('User name and password')).toBe(true);

    settings.click('Microsoft');
    settings.click('Google');
    expect(stored(login)).toEqual({ providers: 'google,microsoft', password: 'true' });
    settings.click('User name and password');
    settings.click('Google');
    expect(stored(login)).toEqual({ providers: 'microsoft', password: 'false' });
    expect(settings.ticked()).toEqual(['Microsoft']);
    expect(settings.isLocked('Microsoft')).toBe(true);
  });

  it('follow undo and redo', async () => {
    const [login] = load({ type: 'login', attributes: { 'data-providers': 'google', 'data-password': 'true' } });
    await pause();
    editor.UndoManager.clear();
    const settings = settingsOf(login);
    settings.click('User name and password');
    await pause();
    editor.UndoManager.undo();
    expect(stored(login)).toEqual({ providers: 'google', password: 'true' });
    expect(settings.ticked()).toEqual(['Google', 'User name and password']);
    editor.UndoManager.redo();
    expect(settings.ticked()).toEqual(['Google']);
  });

  it('have a title, and the one of the app again once it is emptied', () => {
    const [login] = load({ type: 'login' });
    const title = login.getTrait('data-title')!;
    title.setValue('Members only');
    expect(stored(login).title).toBe('Members only');
    expect(title.getValue()).toBe('Members only');
    title.setValue('');
    expect(login.getAttributes()).not.toHaveProperty('data-title');
  });

  it('say that the app then asks for a sign-in and where the keys go', () => {
    const settings = settingsOf(load({ type: 'login' })[0]);
    const hint = () => settings.elInput.querySelector('p')!.textContent;
    expect(hint()).toBe('The app then asks people to sign in.');
    settings.click('Google');
    expect(hint()).toContain('never in the project');
    expect(hint()).toContain('adds each person by e-mail');
    expect(hint()).not.toContain('small link');
    settings.click('User name and password');
    expect(hint()).toContain('A small link to user name and password stays');
  });
});

it('keeps its settings when the project is saved, opened again and the box copied', () => {
  const attributes = { 'data-providers': 'google,microsoft', 'data-password': 'false', 'data-title': 'Welcome <b>back</b> & "hi"' };
  load({ type: 'login', attributes }, { type: 'login' });
  const [first, second] = load(...saved());
  expect(stored(first)).toEqual({ providers: 'google,microsoft', password: 'false', title: attributes['data-title'] });
  expect(stored(second)).toEqual({ providers: '', password: 'true' });
  const [copy] = editor.getWrapper()!.append(first.clone());
  settingsOf(copy).click('Google');
  expect([first, copy].map((login) => stored(login).providers)).toEqual(['google,microsoft', 'microsoft']);
});

it.each([
  ['nothing at all', {}, '', 'true'],
  ['no way to sign in', { 'data-providers': '', 'data-password': 'false' }, '', 'true'],
  ['a service there is not', { 'data-providers': 'github', 'data-password': 'false' }, '', 'true'],
  ['spaces, capitals and one twice', { 'data-providers': ' Microsoft , GOOGLE,google', 'data-password': false }, 'google,microsoft', 'false'],
])('opens a file with %s', (_what, attributes, providers, password) => {
  expect(stored(load({ type: 'login', attributes })[0])).toEqual({ providers, password });
});

it('looks like the sign-in of an app, with the title as text', () => {
  const draw = (attributes: object) => {
    const el = document.createElement('div');
    (editor.Components.getType('login') as any).view.prototype.onRender({ el, model: load({ type: 'login', attributes })[0] });
    return el;
  };
  expect(draw({}).textContent).toBe('Sign inUser namePasswordSign in');
  const both = draw({ 'data-providers': 'google', 'data-title': '<img src=x>' });
  expect(both.querySelector('h2')!.textContent).toBe('<img src=x>');
  expect(both.querySelector('img')).toBeNull();
  expect(both.textContent).toBe('<img src=x>Sign in with GoogleorUser namePasswordSign in');
  // Switched off, the user name stays behind a link, as in the app
  expect(draw({ 'data-providers': 'google,microsoft', 'data-password': 'false' }).textContent)
    .toBe('Sign inSign in with GoogleSign in with MicrosoftSign in with a user name');
  expect(draw({ 'data-title': '' }).textContent).toBe('User namePasswordSign in');
});
