import type { Editor } from 'grapesjs';
import { getClassMetadata, getDisplayAttribute, getEndsByClassId } from './diagram-helpers';

/**
 * Build page components programmatically using GrapesJS API
 */
export function buildPageComponents(
  editor: Editor,
  page: any,
  className: string,
  classId: string,
  classMetadata: any,
  methods: any[],
  allClasses: any[],
  pageCounter: number
): Promise<void> {
  const wrapper = page.getMainComponent();

  // Generate a unique table ID for this page using counter
  const tableId = `table-${className.toLowerCase()}-${pageCounter}`;

  // Build navigation links
  const navLinksComponents = allClasses.map(c => {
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
      }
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
        'method': method.id,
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
            }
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
            }
          }
        ]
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
            }
          },
          // Page description
          {
            tagName: 'p',
            type: 'text',
            components: [{ type: 'textnode', content: `Manage ${className} data` }],
            style: {
              color: '#666',
              'margin-bottom': '30px',
            }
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
                'filter': '',
                'columns': autoColumns,  // Pre-generated columns!
              },
              // Set table traits as top-level properties (for the traits panel)
              'chart-title': `${className} List`,
              'data-source': classId,
              'show-header': true,
              'striped-rows': false,
              'show-pagination': true,
              'action-buttons': true,
              'rows-per-page': 5,
              'filter': '',
              'columns': autoColumns,  // Pre-generated columns!
            };
            return tableComponent;
          })(),
          // Method buttons container
          ...(methodButtonsComponents.length > 0 ? [{
            tagName: 'div',
            style: {
              'margin-top': '20px',
              display: 'flex',
              gap: '10px',
              'flex-wrap': 'wrap',
            },
            components: methodButtonsComponents,
          }] : [])
        ]
      }
    ]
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
    await Promise.all(buttons.map(async (buttonComp: any, btnIdx: number) => {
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
    }));
  } catch (e) {
    console.warn('[Auto-Generate] Could not trigger component initialization:', e);
  }
}
