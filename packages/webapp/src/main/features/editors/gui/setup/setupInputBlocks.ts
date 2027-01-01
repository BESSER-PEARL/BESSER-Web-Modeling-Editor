import type { Editor } from 'grapesjs';
import i18n from '@/main/shared/i18n';
import { registerFormType, registerPlainInputTypes } from './formTypes';
import { readSettings } from '../utils/componentSettings';
import { INPUT_BLOCKS, registerInputType, setText, setupTypedLabels } from './inputTypes';

/**
 * Setup Input blocks for the GUI editor palette.
 * Registers all BESSER GUI InputFieldType variants plus Form and Alert
 * as GrapesJS blocks in the "Inputs" category.
 *
 * Each block stores a `data-gui-type` attribute that the Python backend
 * reads to map the element to the correct BESSER InputFieldType (or Alert).
 */
export function setupInputBlocks(editor: Editor): void {
  const bm = editor.BlockManager;

  INPUT_BLOCKS.forEach((block) => registerInputType(editor, block));
  setupTypedLabels(editor);
  registerFormType(editor);
  registerPlainInputTypes(editor);
  registerAlertType(editor);

  // ─── Palette blocks ─────────────────────────────────────────────────────────

  bm.add('gui-input-text', {
    label: 'Text',
    category: 'Inputs',
    content: { type: 'gui-input-text' },
    media: iconInput(`<rect x="3" y="9" width="18" height="6" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><line x1="6" y1="12" x2="9" y2="12" stroke="currentColor" stroke-width="2"/>`),
  });

  bm.add('gui-input-number', {
    label: 'Number',
    category: 'Inputs',
    content: { type: 'gui-input-number' },
    media: iconInput(`<rect x="3" y="9" width="18" height="6" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><text x="6" y="14" font-size="6" fill="currentColor">123</text>`),
  });

  bm.add('gui-input-slider', {
    label: 'Slider',
    category: 'Inputs',
    content: { type: 'gui-input-slider' },
    media: iconInput(`<line x1="3" y1="12" x2="21" y2="12" stroke="currentColor" stroke-width="2"/><circle cx="14" cy="12" r="3" fill="currentColor"/>`),
  });

  bm.add('gui-input-spinner', {
    label: 'Spinner',
    category: 'Inputs',
    content: { type: 'gui-input-spinner' },
    media: iconInput(`<rect x="3" y="9" width="14" height="6" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><polyline points="19,9 21,12 19,15" fill="none" stroke="currentColor" stroke-width="2"/>`),
  });

  bm.add('gui-input-dropdown', {
    label: 'Dropdown',
    category: 'Inputs',
    content: { type: 'gui-input-dropdown' },
    media: iconInput(`<rect x="3" y="9" width="18" height="6" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><polyline points="15,11 17,13 19,11" fill="none" stroke="currentColor" stroke-width="1.5"/>`),
  });

  bm.add('gui-input-toggle', {
    label: 'Toggle',
    category: 'Inputs',
    content: { type: 'gui-input-toggle' },
    media: iconInput(`<rect x="3" y="9" width="18" height="6" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="16" cy="12" r="2.5" fill="currentColor"/>`),
  });

  bm.add('gui-input-checkbox', {
    label: 'Checkbox',
    category: 'Inputs',
    content: { type: 'gui-input-checkbox' },
    media: iconInput(`<rect x="5" y="8" width="8" height="8" rx="1" fill="none" stroke="currentColor" stroke-width="2"/><polyline points="7,12 9,14 13,10" fill="none" stroke="currentColor" stroke-width="2"/>`),
  });

  bm.add('gui-input-radio', {
    label: 'Radio Group',
    category: 'Inputs',
    content: { type: 'gui-input-radio' },
    media: iconInput(`<circle cx="8" cy="10" r="3" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="8" cy="10" r="1" fill="currentColor"/><line x1="13" y1="10" x2="21" y2="10" stroke="currentColor" stroke-width="1.5"/><circle cx="8" cy="16" r="3" fill="none" stroke="currentColor" stroke-width="2"/><line x1="13" y1="16" x2="21" y2="16" stroke="currentColor" stroke-width="1.5"/>`),
  });

  bm.add('gui-input-checkbox-group', {
    label: 'Checkbox Group',
    category: 'Inputs',
    content: { type: 'gui-input-checkbox-group' },
    media: iconInput(`<rect x="4" y="8" width="5" height="5" rx="1" fill="none" stroke="currentColor" stroke-width="2"/><line x1="11" y1="10.5" x2="20" y2="10.5" stroke="currentColor" stroke-width="1.5"/><rect x="4" y="15" width="5" height="5" rx="1" fill="none" stroke="currentColor" stroke-width="2"/><polyline points="5,17 7,19 9,15.5" fill="none" stroke="currentColor" stroke-width="1.5"/><line x1="11" y1="17.5" x2="20" y2="17.5" stroke="currentColor" stroke-width="1.5"/>`),
  });

  bm.add('gui-input-multi-select', {
    label: 'Multi-Select',
    category: 'Inputs',
    content: { type: 'gui-input-multi-select' },
    media: iconInput(`<rect x="3" y="9" width="18" height="6" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><polyline points="15,11 17,13 19,11" fill="none" stroke="currentColor" stroke-width="1.5"/><line x1="6" y1="12" x2="13" y2="12" stroke="currentColor" stroke-width="1.5"/>`),
  });

  bm.add('gui-input-textarea', {
    label: 'Text Area',
    category: 'Inputs',
    content: { type: 'gui-input-textarea' },
    media: iconInput(`<rect x="3" y="6" width="18" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><line x1="6" y1="10" x2="18" y2="10" stroke="currentColor" stroke-width="1.5"/><line x1="6" y1="14" x2="14" y2="14" stroke="currentColor" stroke-width="1.5"/>`),
  });

  bm.add('gui-input-date', {
    label: 'Date',
    category: 'Inputs',
    content: { type: 'gui-input-date' },
    media: iconInput(`<rect x="3" y="5" width="18" height="16" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><line x1="3" y1="10" x2="21" y2="10" stroke="currentColor" stroke-width="1.5"/><line x1="8" y1="3" x2="8" y2="7" stroke="currentColor" stroke-width="2"/><line x1="16" y1="3" x2="16" y2="7" stroke="currentColor" stroke-width="2"/>`),
  });

  bm.add('gui-input-time', {
    label: 'Time',
    category: 'Inputs',
    content: { type: 'gui-input-time' },
    media: iconInput(`<circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="2"/><polyline points="12,7 12,12 15,15" fill="none" stroke="currentColor" stroke-width="2"/>`),
  });

  bm.add('gui-input-datetime', {
    label: 'Date & Time',
    category: 'Inputs',
    content: { type: 'gui-input-datetime' },
    media: iconInput(`<rect x="3" y="5" width="12" height="11" rx="1" fill="none" stroke="currentColor" stroke-width="1.5"/><line x1="3" y1="9" x2="15" y2="9" stroke="currentColor" stroke-width="1.5"/><circle cx="18" cy="16" r="4" fill="none" stroke="currentColor" stroke-width="1.5"/><polyline points="18,14 18,16 20,17" fill="none" stroke="currentColor" stroke-width="1.5"/>`),
  });

  bm.add('gui-input-rating', {
    label: 'Rating',
    category: 'Inputs',
    content: { type: 'gui-input-rating' },
    media: iconInput(`<polygon points="12,4 14.5,9 20,9.5 16,13.5 17.2,19 12,16.2 6.8,19 8,13.5 4,9.5 9.5,9" fill="none" stroke="currentColor" stroke-width="2"/>`),
  });

  bm.add('gui-input-color', {
    label: 'Color Picker',
    category: 'Inputs',
    content: { type: 'gui-input-color' },
    media: iconInput(`<circle cx="12" cy="12" r="7" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="3" fill="currentColor"/>`),
  });

  bm.add('gui-input-file', {
    label: 'File Upload',
    category: 'Inputs',
    content: { type: 'gui-input-file' },
    media: iconInput(`<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" fill="none" stroke="currentColor" stroke-width="2"/><polyline points="14,2 14,8 20,8" fill="none" stroke="currentColor" stroke-width="2"/><line x1="12" y1="18" x2="12" y2="12" stroke="currentColor" stroke-width="2"/><polyline points="9,15 12,12 15,15" fill="none" stroke="currentColor" stroke-width="2"/>`),
  });

  bm.add('gui-input-password', {
    label: 'Password',
    category: 'Inputs',
    content: { type: 'gui-input-password' },
    media: iconInput(`<rect x="5" y="11" width="14" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4" fill="none" stroke="currentColor" stroke-width="2"/>`),
  });

  bm.add('gui-form', {
    label: 'Form',
    category: 'Inputs',
    content: { type: 'gui-form' },
    media: iconInput(`<rect x="3" y="4" width="18" height="16" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><line x1="7" y1="9" x2="17" y2="9" stroke="currentColor" stroke-width="1.5"/><line x1="7" y1="13" x2="17" y2="13" stroke="currentColor" stroke-width="1.5"/><rect x="8" y="16" width="8" height="2.5" rx="1" fill="currentColor"/>`),
  });

  bm.add('gui-alert', {
    label: 'Alert',
    category: 'Inputs',
    content: { type: 'gui-alert' },
    media: iconInput(`<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><line x1="12" y1="8" x2="12" y2="12" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="16" r="1" fill="currentColor"/>`),
  });
}

// ─── Helper: build an SVG icon string ─────────────────────────────────────────

function iconInput(innerSvg: string): string {
  return `<svg viewBox="0 0 24 24" width="24" height="24">${innerSvg}</svg>`;
}

// ─── Alert ────────────────────────────────────────────────────────────────────

const t = (key: string): string => i18n.t(`editors.gui.forms.${key}`);

const ALERT_SETTINGS = {
  'alert-severity': 'data-severity',
  'alert-title': 'data-title',
  'alert-content': 'data-content',
  'alert-dismissible': 'data-dismissible',
};

const ALERT_SEVERITY_STYLES: Record<string, { bg: string; border: string; color: string; icon: string }> = {
  Info: { bg: '#eff6ff', border: '#93c5fd', color: '#1d4ed8', icon: 'ℹ️' },
  Success: { bg: '#f0fdf4', border: '#86efac', color: '#15803d', icon: '✅' },
  Warning: { bg: '#fffbeb', border: '#fcd34d', color: '#b45309', icon: '⚠️' },
  Error: { bg: '#fef2f2', border: '#fca5a5', color: '#dc2626', icon: '❌' },
};

function buildAlertHtml(severity: string, title: string): string {
  const s = ALERT_SEVERITY_STYLES[severity] || ALERT_SEVERITY_STYLES['Info'];
  return `
    <div style="display:flex;align-items:flex-start;gap:10px;padding:12px 16px;background:${s.bg};border:1px solid ${s.border};border-radius:8px;">
      <span style="font-size:18px;flex-shrink:0;margin-top:1px;">${s.icon}</span>
      <div>
        ${title ? `<div style="font-weight:700;font-size:14px;color:${s.color};margin-bottom:2px;"></div>` : ''}
        <div style="font-size:13px;color:${s.color};"></div>
      </div>
    </div>
  `;
}

/** The elements of an alert that hold its texts: the message, and the title above it if it has one. */
function alertTexts(alert: any): any[] {
  return alert.components().at(0)?.components().at(1)?.components().models ?? [];
}

function drawAlert(alert: any): void {
  const title = alert.get('alert-title') || '';
  alert.components(buildAlertHtml(alert.get('alert-severity') || 'Info', title));
  const texts = alertTexts(alert);
  if (title) setText(texts[0], title);
  setText(texts.at(-1), alert.get('alert-content') || '');
}

function typedText(part: any): string {
  if (part.get('tagName') === 'br') return ' ';
  return part.components().map(typedText).join('') || part.get('content') || '';
}

/** The title and message shown on the canvas, where both can be typed over. */
function readAlertTexts(alert: any): Record<string, string> {
  const texts = alertTexts(alert).map((part) => typedText(part).trim());
  // Drawn in another way, by hand: its icon cannot be told from its text
  if (!texts.length) return { 'alert-content': alert.getAttributes()['data-content'] || typedText(alert).trim() };
  return { 'alert-title': texts.slice(0, -1).join(' '), 'alert-content': texts.at(-1) ?? '' };
}

function registerAlertType(editor: any): void {
  editor.on('rte:disable', ({ model }: { model: any }) => {
    const alert = model.parents().find((parent: any) => parent.get('type') === 'gui-alert');
    // After the text editor has written what was typed
    if (alert) setTimeout(() => alert.set(readAlertTexts(alert), { typed: true }));
  });
  editor.Components.addType('gui-alert', {
    model: {
      defaults: {
        tagName: 'div',
        draggable: true,
        droppable: false,
        attributes: {
          class: 'gui-alert ds-field',
          'data-gui-type': 'Alert',
          'data-severity': 'Info',
        },
        'alert-severity': 'Info',
        'alert-title': '',
        'alert-content': 'This is an informational message.',
        'alert-dismissible': false,
        traits: [
          {
            type: 'select',
            label: t('severity'),
            name: 'alert-severity',
            options: [
              { value: 'Info', label: t('severityInfo') },
              { value: 'Success', label: t('severitySuccess') },
              { value: 'Warning', label: t('severityWarning') },
              { value: 'Error', label: t('severityError') },
            ],
            value: 'Info',
            changeProp: 1,
          },
          { type: 'text', label: t('alertTitle'), name: 'alert-title', changeProp: 1 },
          { type: 'text', label: t('alertText'), name: 'alert-content', changeProp: 1 },
          { type: 'checkbox', label: t('alertClose'), name: 'alert-dismissible', changeProp: 1 },
        ],
        components: buildAlertHtml('Info', ''),
      },
      init(this: any) {
        const store = () => this.addAttributes({
          'data-severity': this.get('alert-severity') || 'Info',
          'data-title': this.get('alert-title') || '',
          'data-content': this.get('alert-content') || '',
          'data-dismissible': this.get('alert-dismissible') ? 'true' : 'false',
        });
        readSettings(this, ALERT_SETTINGS);
        // A text on the canvas is newer than the settings; a new alert, or one imported from Python, has none
        const shown = readAlertTexts(this);
        if (shown['alert-content'] || shown['alert-title']) this.set(shown, { silent: true });
        else drawAlert(this);
        store();
        this.on('change:alert-severity change:alert-title change:alert-content change:alert-dismissible', (_alert: unknown, _value: unknown, options: any) => {
          if (!options?.typed) drawAlert(this);
          store();
        });
      },
    },
  });
}
