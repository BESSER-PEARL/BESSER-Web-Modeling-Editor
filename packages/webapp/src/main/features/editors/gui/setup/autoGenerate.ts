import type { Editor } from 'grapesjs';
import i18n from '@/main/shared/i18n';
import {
  getClassOptions,
  getDisplayAttribute,
  getEndsByClassId,
  getClassMetadata,
  getMethodsByClassId,
} from '../diagram-helpers';
import { ProjectStorageRepository } from '../../../../shared/services/storage/ProjectStorageRepository';
import { getActiveDiagram, getReferencedDiagram } from '../../../../shared/types/project';
import { validateDiagram } from '../../../../shared/services/validation/validateDiagram';
import { track, trackFailure } from '../../../../shared/services/analytics/events';
import { guiTraceRecorderOf } from '../guiTraceRecording';

// ============================================
// PAGE ROUTING
// ============================================

/**
 * Add Auto-Generate GUI button to the devices panel
 */
export function addAutoGenerateGUIButton(editor: Editor) {
  editor.on('load', () => {
    const panelManager = editor.Panels;

    // Remove preview button (eye icon) - moved here from removed addPagesButton
    try {
      const previewBtn = document.querySelector('[title="Preview"]');
      if (previewBtn) {
        previewBtn.remove();
      }
    } catch (error) {
      console.warn('[Toolbar] Could not remove preview button:', error);
    }

    // Add button to devices panel (where monitor, tablet, cellphone icons are)
    if (!panelManager.getButton('devices-c', 'auto-generate-gui')) {
      panelManager.addButton('devices-c', {
        id: 'auto-generate-gui',
        command: 'auto-generate-gui',
        attributes: { title: i18n.t('editors.gui.autoGenerateTitle') },
        label:
          '<svg viewBox="0 0 24 24" style="width: 18px; height: 18px; fill: currentColor;"><path d="M7.5,5.6L5,7L6.4,4.5L5,2L7.5,3.4L10,2L8.6,4.5L10,7L7.5,5.6M19.5,15.4L22,14L20.6,16.5L22,19L19.5,17.6L17,19L18.4,16.5L17,14L19.5,15.4M22,2L20.6,4.5L22,7L19.5,5.6L17,7L18.4,4.5L17,2L19.5,3.4L22,2M13.34,12.78L15.78,10.34L13.66,8.22L11.22,10.66L13.34,12.78M14.37,7.29L16.71,9.63C17.1,10 17.1,10.65 16.71,11.04L5.04,22.71C4.65,23.1 4,23.1 3.63,22.71L1.29,20.37C0.9,20 0.9,19.35 1.29,18.96L12.96,7.29C13.35,6.9 14,6.9 14.37,7.29Z" /></svg>',
      });
    }
  });

  // Define the command for auto-generating GUI
  editor.Commands.add('auto-generate-gui', {
    run(editor: Editor) {
      // Show custom confirmation modal
      const modal = editor.Modal;
      modal.setTitle(i18n.t('editors.gui.autoGenerateTitle'));

      const modalContent = `
        <div style="font-family: var(--font-ui); font-size: 0.8125rem;">
          <p style="margin: 0 0 1rem 0; color: inherit; font-size: 0.8125rem; line-height: 1.5;">
            ${i18n.t('editors.gui.autoGenerateIntro')}
          </p>

          <div style="background-color: var(--muted); border: 1px solid var(--border); border-radius: var(--control-radius); padding: 0.75rem 1rem; margin-bottom: 0.75rem;">
            <div style="display: flex; align-items: center; margin-bottom: 0.5rem;">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" style="color: var(--brand); margin-right: 0.5rem;">
                <path d="M16 8A8 8 0 1 1 0 8a8 8 0 0 1 16 0zm-3.97-3.03a.75.75 0 0 0-1.08.022L7.477 9.417 5.384 7.323a.75.75 0 0 0-1.06 1.06L6.97 11.03a.75.75 0 0 0 1.079-.02l3.992-4.99a.75.75 0 0 0-.01-1.05z"/>
              </svg>
              <strong style="font-size: 0.8125rem; font-weight: 600;">${i18n.t('editors.gui.autoGenerateCreatedTitle')}</strong>
            </div>
            <ul style="margin: 0; padding-left: 1.5rem; color: var(--muted-foreground); font-size: 0.8125rem; line-height: 1.7;">
              <li>${i18n.t('editors.gui.autoGenerateItemNav')}</li>
              <li>${i18n.t('editors.gui.autoGenerateItemPage')}</li>
              <li>${i18n.t('editors.gui.autoGenerateItemMethods')}</li>
            </ul>
          </div>

          <div style="background-color: color-mix(in srgb, var(--warning) 10%, transparent); border: 1px solid color-mix(in srgb, var(--warning) 35%, transparent); border-radius: var(--control-radius); padding: 0.625rem 0.75rem; margin-bottom: 1rem;">
            <div style="display: flex; align-items: center; color: inherit;">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" style="color: var(--warning); margin-right: 0.5rem;">
                <path d="M8.982 1.566a1.13 1.13 0 0 0-1.96 0L.165 13.233c-.457.778.091 1.767.98 1.767h13.713c.889 0 1.438-.99.98-1.767L8.982 1.566zM8 5c.535 0 .954.462.9.995l-.35 3.507a.552.552 0 0 1-1.1 0L7.1 5.995A.905.905 0 0 1 8 5zm.002 6a1 1 0 1 1 0 2 1 1 0 0 1 0-2z"/>
              </svg>
              <strong style="font-size: 0.8125rem; font-weight: 600;">${i18n.t('editors.gui.autoGenerateCannotUndo')}</strong>
            </div>
          </div>

          <p style="margin: 0 0 1rem 0; color: inherit; font-size: 0.8125rem; font-weight: 500;">
            ${i18n.t('editors.gui.autoGenerateConfirmQuestion')}
          </p>

          <div style="display: flex; gap: 0.5rem; justify-content: flex-end; padding-top: 1rem; border-top: 1px solid var(--border);">
            <button id="modal-cancel-btn" style="height: 2rem; padding: 0 0.75rem; background-color: transparent; color: var(--foreground); border: 1px solid var(--input); border-radius: var(--control-radius); font-size: 0.8125rem; font-weight: 500; cursor: pointer; transition: background-color 0.15s ease-out, border-color 0.15s ease-out;">
              ${i18n.t('common.cancel')}
            </button>
            <button id="modal-confirm-btn" style="height: 2rem; padding: 0 0.75rem; background-color: var(--brand); color: var(--brand-foreground); border: 1px solid var(--brand); border-radius: var(--control-radius); font-size: 0.8125rem; font-weight: 500; cursor: pointer; transition: background-color 0.15s ease-out, border-color 0.15s ease-out;">
              ${i18n.t('editors.gui.generateGui')}
            </button>
          </div>
        </div>
      `;

      modal.setContent(modalContent);
      modal.open();

      // Add hover effects matching Bootstrap buttons
      const confirmBtn = document.getElementById('modal-confirm-btn');
      const cancelBtn = document.getElementById('modal-cancel-btn');

      if (confirmBtn) {
        confirmBtn.onmouseover = () => {
          confirmBtn.style.backgroundColor = 'var(--brand-dark)';
          confirmBtn.style.borderColor = 'var(--brand-dark)';
        };
        confirmBtn.onmouseout = () => {
          confirmBtn.style.backgroundColor = 'var(--brand)';
          confirmBtn.style.borderColor = 'var(--brand)';
        };
        confirmBtn.onclick = async () => {
          modal.close();
          try {
            const pagesCount = await autoGenerateGUIFromClassDiagram(editor);
            track('editor_action', {
              editor: 'gui',
              action: 'generate_from_classes',
              pages_count: pagesCount,
              kind: 'manual',
            });
            // Show success notification using GrapesJS notification system
            editor.runCommand('notifications:add', {
              type: 'success',
              message: `✓ ${i18n.t('editors.gui.guiGeneratedSuccess')}`,
              group: 'Auto-Generate',
            });
          } catch (error) {
            console.error('[Auto-Generate] Error:', error);
            trackFailure('editor_action_failed', error, {
              editor: 'gui',
              action: 'generate_from_classes',
              reason: generationFailureReason(error),
            });
            editor.runCommand('notifications:add', {
              type: 'error',
              message: `✗ ${i18n.t('editors.gui.errorGeneratingGui', { message: (error as Error).message })}`,
              group: 'Auto-Generate',
            });
          }
        };
      }

      if (cancelBtn) {
        cancelBtn.onmouseover = () => {
          cancelBtn.style.backgroundColor = 'var(--accent)';
        };
        cancelBtn.onmouseout = () => {
          cancelBtn.style.backgroundColor = 'transparent';
        };
        cancelBtn.onclick = () => {
          modal.close();
        };
      }
    },
  });
}

/** Thrown once the class diagram failed validation; its errors are already shown in a modal. */
class ClassDiagramInvalidError extends Error {
  constructor() {
    super(i18n.t('editors.gui.qualityCheckFailed'));
    this.name = 'ClassDiagramInvalidError';
  }
}

export const generationFailureReason = (error: unknown): string =>
  error instanceof ClassDiagramInvalidError ? 'validation' : 'exception';

/**
 * Auto-generate GUI pages and components from the class diagram.
 * Resolves to the number of pages created.
 */
export async function autoGenerateGUIFromClassDiagram(editor: Editor): Promise<number> {
  // Get class diagram model for validation
  const project = ProjectStorageRepository.getCurrentProject();
  if (!project) {
    throw new Error(i18n.t('editors.gui.noActiveProject'));
  }
  const activeGUI = getActiveDiagram(project, 'GUINoCodeDiagram');
  const classDiagramData = getReferencedDiagram(project, activeGUI, 'ClassDiagram');
  const classDiagramModel = classDiagramData?.model;
  if (!classDiagramModel) {
    throw new Error(i18n.t('editors.gui.noClassDiagramFound'));
  }

  // Run backend validation before generating GUI
  // Suppress toasts for GUI generation validation
  const result: any = await validateDiagram(null, 'ClassDiagram', { ...classDiagramModel, _suppressToasts: true });
  if (!result.isValid) {
    // Show errors in a custom modal
    const modal = editor.Modal;
    const errorList =
      result.errors && result.errors.length > 0
        ? result.errors.map((e: string) => `<li style='margin-bottom:8px;'>${e}</li>`).join('')
        : `<li>${i18n.t('editors.gui.unknownError')}</li>`;
    const modalContent = `
      <div style="font-family: var(--font-ui); font-size: 0.8125rem;">
        <h2 style="color:var(--destructive); margin:0 0 0.75rem; font-size:0.9375rem; font-weight:600;">${i18n.t('editors.gui.qualityCheckFailed')}</h2>
        <p style="font-size:0.8125rem; color:inherit; margin:0 0 0.75rem;">
          ${i18n.t('editors.gui.qualityCheckFailedMessage')}
        </p>
        <ul style="background:color-mix(in srgb, var(--destructive) 8%, transparent); border:1px solid color-mix(in srgb, var(--destructive) 50%, transparent); border-radius:var(--control-radius); padding:0.75rem 0.75rem 0.75rem 1.75rem; margin:0; color:var(--destructive); font-size:0.8125rem;">
          ${errorList}
        </ul>
        <div style="display:flex; justify-content:flex-end; margin-top:1.5rem;">
          <button id="modal-close-errors-btn" style="height:2rem; padding:0 0.75rem; background-color:var(--destructive); color:var(--destructive-foreground); border:none; border-radius:var(--control-radius); font-size:0.8125rem; font-weight:500; cursor:pointer;">${i18n.t('common.close')}</button>
        </div>
      </div>
    `;
    modal.setTitle(i18n.t('editors.gui.classDiagramErrors'));
    modal.setContent(modalContent);
    modal.open();
    setTimeout(() => {
      const closeBtn = document.getElementById('modal-close-errors-btn');
      if (closeBtn) {
        closeBtn.onclick = () => modal.close();
      }
    }, 100);
    throw new ClassDiagramInvalidError();
  }

  // Get all classes from the class diagram
  const classes = getClassOptions();

  if (classes.length === 0) {
    throw new Error(i18n.t('editors.gui.noClassesFound'));
  }

  // From clearing the pages to the last save, the GUI generator's saves are one run in the project trace.
  const traceRecorder = guiTraceRecorderOf(editor);
  traceRecorder.beginDerivation();
  try {
    // Clear all existing pages
    const pages = editor.Pages;
    if (pages) {
      const existingPages = pages.getAll();
      existingPages.forEach((page: any) => {
        pages.remove(page);
      });
    }

    // Create all pages and force render each one to ensure proper styling
    const createdPages: any[] = [];

    classes.forEach((classOption: any, index: number) => {
      const className = classOption.label;
      const classId = classOption.value;
      const pageName = className.toLowerCase().replace(/\s+/g, '-');
      const pageRoute = `/${pageName}`;

      // Get class metadata (attributes and methods)
      const classMetadata = getClassMetadata(classId);
      const methods = getMethodsByClassId(classId);

      // Create the page with route_path
      const page = pages.add({
        id: `page-${pageName}-${index}`,
        name: className,
      });

      // Set the route_path on the page
      if (page) {
        page.set('route_path', pageRoute);
      }

      // Store created page
      createdPages.push({ page, className, classId, classMetadata, methods, index });
    });

    // Process each page sequentially with delays to ensure GrapesJS renders each one
    // This ensures all pages get proper IDs and normalized styles
    const processPages = async () => {
      const initializations: Promise<void>[] = [];
      for (let i = 0; i < createdPages.length; i++) {
        const { page, className, classId, classMetadata, methods, index } = createdPages[i];

        // Select the page to force GrapesJS to render it
        pages.select(page);

        // Build the page components
        initializations.push(
          buildPageComponents(editor, page, className, classId, classMetadata, methods, classes, index),
        );

        // Wait for GrapesJS to process the page (render and assign IDs)
        await new Promise((resolve) => setTimeout(resolve, 150));

        // Trigger a canvas refresh to ensure components are processed
        editor.refresh();
      }

      // Every page's components are initialized before the GUI is saved and recorded.
      await Promise.all(initializations);

      // Return to the first page after all pages are processed
      if (createdPages.length > 0) {
        pages.select(createdPages[0].page);
      }

      await new Promise((resolve) => setTimeout(resolve, 120));
      await editor.store();

      // Auto-generate replaced every page: the undo history behind it mixes
      // the old and new documents. Reset it so Ctrl+Z can't corrupt the result.
      editor.UndoManager?.clear?.();
    };

    await processPages();
    return createdPages.length;
  } finally {
    traceRecorder.endDerivation();
  }
}

/**
 * Build page components programmatically using GrapesJS API
 */
function buildPageComponents(
  editor: Editor,
  page: any,
  className: string,
  classId: string,
  classMetadata: any,
  methods: any[],
  allClasses: any[],
  pageCounter: number,
): Promise<void> {
  const wrapper = page.getMainComponent();

  // Generate a unique table ID for this page using counter
  const tableId = `table-${className.toLowerCase()}-${pageCounter}`;

  // Build navigation links
  const navLinksComponents = allClasses.map((c) => {
    const isActive = c.label === className;
    return {
      tagName: 'a',
      type: 'link',
      attributes: { href: `/${c.label.toLowerCase()}` },
      components: [{ type: 'textnode', content: c.label }],
      style: {
        color: 'white',
        'text-decoration': 'none',
        padding: '10px 15px',
        display: 'block',
        background: isActive ? 'rgba(255,255,255,0.2)' : 'transparent',
        'border-radius': '4px',
        'margin-bottom': '5px',
      },
    };
  });

  // Create method buttons components
  const methodButtonsComponents: any[] = [];
  if (methods && methods.length > 0) {
    methods.forEach((method, idx) => {
      // Create action-button component with proper traits
      const buttonComponent = {
        type: 'action-button',
        attributes: {
          class: 'action-button-component',
          type: 'button',
          'data-button-label': method.name,
          'data-action-type': 'run-method',
          'data-method-class': classId,
          'data-method': method.id,
          'data-instance-source': tableId,
        },
        // Set the traits as top-level properties (these will be read by the component's init)
        'button-label': method.name,
        'action-type': 'run-method',
        'method-class': classId,
        method: method.id,
        'instance-source': tableId,
        'confirmation-required': false,
        components: [{ type: 'textnode', content: method.name }],
      };

      methodButtonsComponents.push(buttonComponent);
    });
  }

  // Build the page structure
  const pageStructure = {
    tagName: 'div',
    style: {
      display: 'flex',
      height: '100vh',
      'font-family': 'Arial, sans-serif',
    },
    components: [
      // Left Navigation Panel
      {
        tagName: 'nav',
        style: {
          width: '250px',
          background: 'linear-gradient(135deg, #4b3c82 0%, #5a3d91 100%)',
          color: 'white',
          padding: '20px',
          'overflow-y': 'auto',
          display: 'flex',
          'flex-direction': 'column',
        },
        components: [
          // BESSER Title
          {
            tagName: 'h2',
            type: 'text',
            components: [{ type: 'textnode', content: 'BESSER' }],
            style: {
              'margin-top': '0',
              'font-size': '24px',
              'margin-bottom': '30px',
              'font-weight': 'bold',
            },
          },
          // Navigation links container
          {
            tagName: 'div',
            style: {
              display: 'flex',
              'flex-direction': 'column',
              flex: '1',
            },
            components: navLinksComponents,
          },
          // Copyright footer
          {
            tagName: 'div',
            type: 'text',
            components: [{ type: 'textnode', content: '© 2026 BESSER. All rights reserved.' }],
            style: {
              'margin-top': 'auto',
              'padding-top': '20px',
              'border-top': '1px solid rgba(255,255,255,0.2)',
              'font-size': '11px',
              opacity: '0.8',
              'text-align': 'center',
            },
          },
        ],
      },
      // Main Content Area
      {
        tagName: 'main',
        style: {
          flex: '1',
          padding: '40px',
          'overflow-y': 'auto',
          background: '#f5f5f5',
        },
        components: [
          // Page title
          {
            tagName: 'h1',
            type: 'text',
            components: [{ type: 'textnode', content: className }],
            style: {
              'margin-top': '0',
              color: '#333',
              'font-size': '32px',
              'margin-bottom': '10px',
            },
          },
          // Page description
          {
            tagName: 'p',
            type: 'text',
            components: [{ type: 'textnode', content: `Manage ${className} data` }],
            style: {
              color: '#666',
              'margin-bottom': '30px',
            },
          },
          // Table component with proper traits and PRE-GENERATED columns
          (() => {
            // Pre-generate columns from class metadata (same logic as in registerTableComponent)
            const autoColumns: any[] = [];

            // Add Field columns from class attributes
            if (classMetadata?.attributes?.length) {
              classMetadata.attributes.forEach((attr: any) => {
                autoColumns.push({
                  field: attr.name,
                  label: attr.name.replace(/_/g, ' ').replace(/\b\w/g, (l: string) => l.toUpperCase()),
                  columnType: 'field',
                  _expanded: false,
                });
              });
            }

            // Add Lookup columns from class relationship ends
            const classEnds = getEndsByClassId(classId);
            if (classEnds?.length) {
              classEnds.forEach((end: any) => {
                const targetClassMetadata = getClassMetadata(end.value);
                const firstAttribute = getDisplayAttribute(targetClassMetadata);
                autoColumns.push({
                  field: end.label || end.value,
                  label: (end.label || end.value).replace(/_/g, ' ').replace(/\b\w/g, (l: string) => l.toUpperCase()),
                  columnType: 'lookup',
                  lookupEntity: end.value,
                  lookupField: firstAttribute?.name || '',
                  _expanded: false,
                });
              });
            }

            const tableComponent = {
              type: 'table',
              attributes: {
                class: 'table-component',
                id: tableId,
                'chart-title': `${className} List`,
                'data-source': classId,
                'show-header': 'true',
                'striped-rows': 'false',
                'show-pagination': 'true',
                'action-buttons': 'true',
                'rows-per-page': '5',
                filter: '',
                columns: autoColumns, // Pre-generated columns!
              },
              // Set table traits as top-level properties (for the traits panel)
              'chart-title': `${className} List`,
              'data-source': classId,
              'show-header': true,
              'striped-rows': false,
              'show-pagination': true,
              'action-buttons': true,
              'rows-per-page': 5,
              filter: '',
              columns: autoColumns, // Pre-generated columns!
            };
            return tableComponent;
          })(),
          // Method buttons container
          ...(methodButtonsComponents.length > 0
            ? [
                {
                  tagName: 'div',
                  style: {
                    'margin-top': '20px',
                    display: 'flex',
                    gap: '10px',
                    'flex-wrap': 'wrap',
                  },
                  components: methodButtonsComponents,
                },
              ]
            : []),
        ],
      },
    ],
  };

  // Clear existing components and add the new structure
  wrapper.components().reset();
  wrapper.append(pageStructure);

  // Force the page to be selected to ensure components are properly initialized
  editor.Pages?.select(page);

  return initializePageComponents(editor, page, classId, tableId);
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Initialize a generated page's table and method buttons once GrapesJS has rendered them, by setting their traits
 * again. Resolves when they are all set.
 */
async function initializePageComponents(editor: Editor, page: any, classId: string, tableId: string): Promise<void> {
  await wait(300);
  try {
    // Re-select the page to ensure we're working with the right context
    editor.Pages?.select(page);
    const pageWrapper = page.getMainComponent();

    // Find the table component by ID within this page
    const tableComp = (pageWrapper?.find(`#${tableId}`) || [])[0];
    if (!tableComp) {
      console.warn(`[Auto-Generate] Table not found with id: ${tableId}`);
      return;
    }

    // Force re-initialization by clearing and setting the data source again
    const currentDataSource = tableComp.get('data-source') || classId;
    tableComp.set('data-source', '');
    await wait(100);
    tableComp.set('data-source', currentDataSource);
    await wait(100);

    // After the table is initialized, initialize the buttons
    const buttons: any[] = pageWrapper?.find('.action-button-component') || [];
    await Promise.all(
      buttons.map(async (buttonComp: any, btnIdx: number) => {
        const methodClass = buttonComp.get('method-class');
        const methodId = buttonComp.get('method');
        const instanceSource = buttonComp.get('instance-source');

        // Force the button to re-initialize its traits
        buttonComp.set('method-class', '');
        await wait(50);
        buttonComp.set('method-class', methodClass);
        await wait(50);
        if (methodId) buttonComp.set('method', methodId);
        await wait(50);
        if (instanceSource) {
          buttonComp.set('instance-source', instanceSource);
          console.log(`[Auto-Generate] Button ${btnIdx + 1} instance-source set to: ${instanceSource}`);
        }
      }),
    );
  } catch (e) {
    console.warn('[Auto-Generate] Could not trigger component initialization:', e);
  }
}
