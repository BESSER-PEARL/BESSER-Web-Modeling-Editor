import type { Component, Editor } from 'grapesjs';
import i18n from '@/main/shared/i18n';
import { registerSignInTrait, signInTrait } from '../traits/signInTrait';
import { PROVIDER_NAMES, signInAttributes, signInWays, type SignInWay } from '../utils/signInWays';

/** The type in the project file, which the code generator and the generate dialog know it by. */
export const LOGIN_TYPE = 'login';

const LOGOS: Record<keyof typeof PROVIDER_NAMES, string> = {
  google: '<svg width="18" height="18" viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>',
  microsoft: '<svg width="18" height="18" viewBox="0 0 21 21"><path fill="#f25022" d="M0 0h10v10H0z"/><path fill="#7fba00" d="M11 0h10v10H11z"/><path fill="#00a4ef" d="M0 11h10v10H0z"/><path fill="#ffb900" d="M11 11h10v10H11z"/></svg>',
};

const BORDER = 'border:1px solid var(--ds-border,#e2e8f0);border-radius:var(--ds-radius,8px);';
const BUTTON = `${BORDER}display:flex;align-items:center;justify-content:center;gap:10px;min-height:40px;padding:6px 12px;box-sizing:border-box;font-weight:600;`;
const TITLE = '<h2 style="margin:0;font-size:24px;text-align:center;overflow-wrap:anywhere"></h2>';

/** The sign-in box as the app shows it. Nothing can be typed or clicked on the canvas, so its fields are plain boxes. */
function drawBox(ways: SignInWay[], hasTitle: boolean): string {
  const t = (key: string, values?: Record<string, string>) => i18n.t(`editors.gui.login.${key}`, values);
  const field = (label: string) =>
    `<div><div style="margin-bottom:4px;font-size:14px">${label}</div><div style="${BORDER}min-height:40px;box-sizing:border-box"></div></div>`;
  const parts = ways.map((way) => (way === 'password'
    ? `${field(t('userName'))}${field(t('password'))}<div style="${BUTTON}border-color:transparent;background:var(--ds-primary,#2563eb);color:var(--ds-on-primary,#fff)">${t('title')}</div>`
    : `<div style="${BUTTON}">${LOGOS[way]}<span>${t('withProvider', { provider: PROVIDER_NAMES[way] })}</span></div>`));
  if (ways.includes('password') && ways.length > 1) {
    parts.splice(-1, 0, `<div style="text-align:center;color:var(--ds-muted,#64748b);font-size:14px">${t('or')}</div>`);
  }
  // The app keeps this way in: its first account has a password
  if (!ways.includes('password')) parts.push(`<div style="text-align:center;text-decoration:underline">${t('withUserName')}</div>`);
  return `<div style="display:flex;flex-direction:column;gap:14px">${hasTitle ? TITLE : ''}${parts.join('')}</div>`;
}

/** Register the box where people sign in to the app: with Google, with Microsoft, or with user name and password. */
export function registerLoginComponent(editor: Editor): void {
  const label = i18n.t('editors.gui.blocks.login');
  registerSignInTrait(editor);

  editor.Components.addType(LOGIN_TYPE, {
    isComponent: (el) => Boolean(el.hasAttribute?.('data-providers')),
    model: {
      defaults: {
        name: label,
        tagName: 'div',
        droppable: false,
        attributes: signInAttributes(['password']),
        style: {
          width: '100%', 'max-width': '400px', margin: '24px auto', padding: '24px', 'box-sizing': 'border-box',
          border: '1px solid var(--ds-border, #e2e8f0)', 'border-radius': 'var(--ds-radius, 8px)',
          'background-color': 'var(--ds-surface, #ffffff)', color: 'var(--ds-text, #1f2937)',
        },
        traits: [
          signInTrait(),
          {
            type: 'text', name: 'data-title', label: i18n.t('editors.gui.traits.title'), placeholder: i18n.t('editors.gui.login.title'),
            getValue: ({ component }: { component: Component }) => component.getAttributes()['data-title'] ?? '',
            // Emptied, it is the app's own title again. One stored as empty (a model written in Python) is no title.
            setValue: ({ component, value }: { component: Component; value: unknown }) => {
              if (value) component.addAttributes({ 'data-title': String(value) });
              else component.removeAttributes('data-title');
            },
          },
        ],
      },
      init(this: Component) {
        // A file changed by hand can name no way to sign in, or one there is not
        this.addAttributes(signInAttributes(signInWays(this.getAttributes())));
        this.on('change:attributes:data-password', () => this.getTrait('data-providers')?.targetUpdated());
      },
    },
    view: {
      init({ model }) {
        this.listenTo(model, 'change:attributes', () => this.render());
      },
      onRender({ el, model }) {
        const attributes = model.getAttributes();
        const title = attributes['data-title'] ?? i18n.t('editors.gui.login.title');
        el.innerHTML = drawBox(signInWays(attributes), title !== '');
        if (title !== '') el.querySelector('h2')!.textContent = title;
      },
    },
  });

  editor.Blocks.add(LOGIN_TYPE, {
    label,
    category: 'Basic',
    content: { type: LOGIN_TYPE },
    media: '<svg viewBox="0 0 24 24" width="100%" height="100%"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4"/><path d="M10 8l4 4-4 4M14 12H4"/></g></svg>',
  });
}
