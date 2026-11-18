import type { Editor } from 'grapesjs';
import i18n from '@/main/shared/i18n';
import { downloadFile } from '../../../../shared/utils/download';
import { globalConfirm } from '../../../../shared/services/confirm/globalConfirm';

// ============================================
// COMMANDS
// ============================================

/**
 * Setup custom commands for export, JSON, etc.
 */
/**
 * Setup custom commands for export, JSON, etc.
 */
export function setupCommands(editor: Editor) {
  // Export template command
  editor.Commands.add('export-template', {
    run(editor: Editor) {
      const html = editor.getHtml() || '';
      const css = editor.getCss() || '';
      const fullCode = generateHTMLTemplate(html, css);

      const downloadBtn = createDownloadButton('download-html-btn', `📥 ${i18n.t('editors.gui.downloadHtml')}`);

      editor.Modal.setTitle(i18n.t('editors.gui.exportTemplate'))
        .setContent(createModalContent(downloadBtn, fullCode, 'export-code-textarea'))
        .open();

      setTimeout(() => {
        attachDownloadHandler('download-html-btn', fullCode, 'index.html', 'text/html');
      }, 100);
    },
  });

  // Show JSON command
  editor.Commands.add('show-json', {
    run(editor: Editor) {
      const projectData = JSON.stringify(editor.getProjectData(), null, 2);
      const downloadBtn = createDownloadButton('download-json-btn', `📥 ${i18n.t('editors.gui.downloadJson')}`);

      editor.Modal.setTitle(i18n.t('editors.gui.projectJson'))
        .setContent(createModalContent(downloadBtn, projectData, 'json-data-textarea'))
        .open();

      setTimeout(() => {
        attachDownloadHandler('download-json-btn', projectData, 'project.json', 'application/json');
      }, 100);
    },
  });

  // Clear canvas command
  editor.Commands.add('clear-canvas', {
    async run(editor: Editor) {
      const confirmed = await globalConfirm({
        title: i18n.t('editors.gui.clearCanvasTitle'),
        description: i18n.t('editors.gui.clearCanvasDescription'),
        confirmLabel: i18n.t('editors.gui.clearCanvasConfirm'),
        variant: 'danger',
      });
      if (confirmed) {
        editor.DomComponents.clear();
        editor.CssComposer.clear();
      }
    },
  });
}

/**
 * Generate HTML template with CSS
 */
function generateHTMLTemplate(html: string, css: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <style>
${css}
  </style>
</head>
<body>
${html}
  <script>
    console.log('Page loaded successfully');
  </script>
</body>
</html>`;
}

/**
 * Create download button HTML
 */
function createDownloadButton(id: string, label: string): string {
  return `
    <button id="${id}" style="margin-bottom: 12px; background: var(--brand); color: var(--brand-foreground); border: none; height: 2rem; padding: 0 0.75rem; border-radius: var(--control-radius); cursor: pointer; font-weight: 500; font-size: 0.8125rem;">
      ${label}
    </button>
  `;
}

/**
 * Create modal content with textarea
 */
function createModalContent(downloadBtn: string, content: string, textareaId: string): string {
  return `
    <div>
      ${downloadBtn}
      <textarea id="${textareaId}" style="width:100%; height: 450px; font-family: var(--font-code); font-size: 12px; padding: 12px; border: 1px solid var(--border); border-radius: var(--control-radius); background: var(--muted); color: var(--foreground);">${content}</textarea>
    </div>
  `;
}

/**
 * Attach download handler to button
 */
function attachDownloadHandler(buttonId: string, content: string, filename: string, mimeType: string) {
  const btn = document.getElementById(buttonId);
  if (btn) {
    btn.addEventListener('click', () => {
      downloadFile(content, filename, mimeType);
    });
  }
}
