import { getPageOptions } from '../utils/pageUtils';
import { getClassOptions, getMethodOptions, getMethodsByClassId, getTableOptions } from '../diagram-helpers';
import i18n from '@/main/shared/i18n';
import { readSettings } from '../utils/componentSettings';
import { webAddress } from '../navigation/linkSettings';
import { readableLabel } from '../../../../shared/utils/displayNames';

const BUTTON_SETTINGS = {
  'button-label': 'button-label',
  'button-style': 'data-button-style',
  'action-type': 'data-action-type',
  'target-screen': 'target-screen',
  'entity-class': 'data-entity-class',
  'method-class': 'data-method-class',
  method: 'data-method-name',
  'instance-source': 'data-instance-source',
  'confirmation-required': 'data-confirmation',
  'confirmation-message': 'data-confirmation-message',
};

/** The attributes only some actions have; another action must not keep them. */
const ACTION_ATTRIBUTES = [
  'target-screen', 'data-target-screen', 'target-url', 'data-entity-class', 'data-method-class', 'data-method-name', 'data-method',
  'data-instance-source', 'instance-method',
];

/** The method a button runs, saved by id or (older projects) by name. */
const findMethod = (methodClass: string, method: string) =>
  getMethodsByClassId(methodClass).find((m) => m.id === method || m.name === method);

/** The labels a button got from its method, not from the user: older projects show the code name, "+ decrease_stock". */
const labelsFrom = (method?: { name: string }): string[] =>
  (method ? [method.name, `+ ${method.name}`, readableLabel(method.name)] : []);

/**
 * Background and text of the "Button style" choices, in plain colours: a gradient would lie over the
 * background colour picked in the Style panel. "Primary" follows the theme.
 */
export const BUTTON_STYLES: Record<string, { 'background-color': string; color: string }> = {
  primary: { 'background-color': 'var(--ds-primary, #2563eb)', color: 'var(--ds-on-primary, #ffffff)' },
  secondary: { 'background-color': '#4b5563', color: '#ffffff' },
  success: { 'background-color': '#047857', color: '#ffffff' },
  danger: { 'background-color': '#dc2626', color: '#ffffff' },
  warning: { 'background-color': '#b45309', color: '#ffffff' },
  info: { 'background-color': '#0e7490', color: '#ffffff' },
};

/**
 * Register enhanced button component with actions (navigation, CRUD operations)
 * @param editor - GrapesJS editor instance
 */
export const registerButtonComponent = (editor: any) => {
  // Enhanced Action Button
  editor.Components.addType('action-button', {
    model: {
      defaults: {
        name: i18n.t('editors.gui.blocks.action-button'),
        tagName: 'button',
        draggable: true,
        droppable: false,
        attributes: { 
          class: 'action-button-component',
          type: 'button',
        },
        style: {
          display: 'inline-flex',
          'align-items': 'center',
          padding: '6px 14px',
          ...BUTTON_STYLES.primary,
          'text-decoration': 'none',
          'border-radius': 'var(--ds-radius, 4px)',
          'font-size': '13px',
          'font-weight': '600',
          'letter-spacing': '0.01em',
          cursor: 'pointer',
          border: 'none',
          'box-shadow': '0 1px 4px rgba(15,23,42,0.10)',
          transition: 'background 0.2s',
        },
        content: 'Button',
        'button-label': 'Button',
        'action-type': 'navigate',
        'button-style': 'primary',
        'target-screen': '',
        'target-form': '',
        'crud-entity': '',
        'confirmation-required': false,
        'confirmation-message': 'Are you sure?',
        'on-success-action': 'none',
        'success-message': 'Action completed successfully',
      },
      init(this: any) {
        // Default screens stored the confirmation under a second name, which the generator reads first
        const { 'data-confirmation-required': asksFirst, ...stored } = this.getAttributes();
        if (asksFirst !== undefined) this.setAttributes({ 'data-confirmation': asksFirst, ...stored });
        readSettings(this, BUTTON_SETTINGS);

        // Initialize components array with textnode for label extraction
        const label = this.get('button-label') || 'Button';
        const components = this.get('components');
        if (!components || components.length === 0) {
          this.components([{
            type: 'textnode',
            content: label
          }]);
        }
        
        // Calculate instance-method attribute if method-class and method are already set
        // (This handles loading from saved JSON)
        const methodClass = this.get('method-class');
        const methodName = this.get('method') || this.get('data-method');
        if (methodClass && methodName) {
          const methodMetadata = findMethod(methodClass, methodName);
          if (methodMetadata) {
            const attrs = this.getAttributes();
            attrs['instance-method'] = methodMetadata.isInstanceMethod ? 'true' : 'false';
            this.setAttributes(attrs);
            this.set('method', methodMetadata.id, { silent: true }); // as the choices of the setting have it
          }
        }
        
        // A button that comes from a B-UML model has its web address only as an attribute
        const targetUrl = this.getAttributes()['target-url'];
        if (targetUrl && !this.get('target-url')) {
          this.set({ 'target-screen': 'custom', 'target-url': targetUrl }, { silent: true });
        }

        // Dynamic trait visibility
        this.on('change:action-type change:target-screen', this.updateTraitVisibility);
        this.on('change:confirmation-required', this.updateTraitVisibility);
        this.on('change:method-class', this.updateMethodOptions);
        this.on('change:button-label change:action-type change:method change:method-class change:instance-source change:entity-class change:target-screen change:target-url change:confirmation-required change:confirmation-message', this.updateButton);
        this.on('change:button-style', this.applyButtonStyle);
        
        this.on('change:method', () => this.labelFromMethod(true));
        this.labelFromMethod();

        // Set up traits with proper visibility from the start
        this.updateTraitVisibility();

        // Another class or method acts on other records
        this.on('change:method-class change:method change:entity-class', () => {
          const actsOn = this.instanceClass();
          const [, ...tables] = actsOn ? getTableOptions(editor, actsOn) : [];
          if (!tables.some(({ value }) => value === this.get('instance-source'))) {
            this.set('instance-source', tables.length === 1 ? tables[0].value : '');
          }
          this.updateTraitVisibility();
        });
        
        // Refresh the options when components or pages change: once, however many a new page brings
        this.__refreshOptions = () => {
          clearTimeout(this.__refreshTimer);
          this.__refreshTimer = setTimeout(() => this.updateTraitVisibility(), 100);
        };
        editor.on('component:add component:remove page', this.__refreshOptions);
      },
      removed(this: any) {
        clearTimeout(this.__refreshTimer);
        editor.off('component:add component:remove page', this.__refreshOptions);
      },
      /** Names the button after the method it runs, unless the user gave it a label. */
      labelFromMethod(this: any, chosen = false) {
        const method = findMethod(this.get('method-class') || '', this.get('method') || '');
        if (!method) return;
        const untouched = [...labelsFrom(method), ...(chosen ? ['Button', ...(this.__methodLabels ?? [])] : [])];
        if (untouched.includes(this.get('button-label') || 'Button')) this.set('button-label', readableLabel(method.name));
        this.__methodLabels = labelsFrom(method);
      },
      /** The class of the record the button acts on; undefined for a method that needs none. */
      instanceClass(this: any): string | undefined {
        if (this.get('action-type') !== 'run-method') return this.get('entity-class') || undefined;
        const methodClass = this.get('method-class');
        const method = methodClass && findMethod(methodClass, this.get('method'));
        return method?.isClassLevel ? undefined : methodClass || undefined;
      },
      updateTraitVisibility(this: any) {
        const actionType = this.get('action-type');
        const confirmRequired = this.get('confirmation-required');
        const traits = this.get('traits');
        const pageOptions = getPageOptions(editor, this, { chosen: this.get('target-screen') });
        const classOptions = getClassOptions();
        const actsOn = this.instanceClass();
        // Without a table the app takes the record its page shows, or asks for one
        const [, ...tables] = getTableOptions(editor, actsOn);
        const sourceOptions = [{ value: '', label: i18n.t('editors.gui.utils.askForRecord') }, ...tables];
        
        // console.log('[Button] Updating trait visibility for action type:', actionType);
        
        // Base traits that are always visible
        const baseTraits = [
          {
            type: 'text',
            label: i18n.t('editors.gui.traits.buttonLabel'),
            name: 'button-label',
            changeProp: 1,
          },
          {
            type: 'select',
            label: i18n.t('editors.gui.traits.buttonStyle'),
            name: 'button-style',
            changeProp: 1,
            options: [
              { value: 'primary', label: i18n.t('editors.gui.traits.buttonStyleOptions.primary') },
              { value: 'secondary', label: i18n.t('editors.gui.traits.buttonStyleOptions.secondary') },
              { value: 'success', label: i18n.t('editors.gui.traits.buttonStyleOptions.success') },
              { value: 'danger', label: i18n.t('editors.gui.traits.buttonStyleOptions.danger') },
              { value: 'warning', label: i18n.t('editors.gui.traits.buttonStyleOptions.warning') },
              { value: 'info', label: i18n.t('editors.gui.traits.buttonStyleOptions.info') },
            ],
          },
          {
            type: 'select',
            label: i18n.t('editors.gui.traits.actionType'),
            name: 'action-type',
            changeProp: 1,
            options: [
              { value: 'navigate', label: i18n.t('editors.gui.traits.actionTypeOptions.navigate') },
              { value: 'run-method', label: i18n.t('editors.gui.traits.actionTypeOptions.runMethod') },
              { value: 'create', label: i18n.t('editors.gui.traits.actionTypeOptions.create') },
              { value: 'update', label: i18n.t('editors.gui.traits.actionTypeOptions.update') },
              { value: 'delete', label: i18n.t('editors.gui.traits.actionTypeOptions.delete') },
            ],
          },
        ];
        
        // Action-specific traits
        const actionSpecificTraits: any[] = [];
        
        if (actionType === 'navigate') {
          actionSpecificTraits.push(
            {
              type: 'select',
              label: i18n.t('editors.gui.traits.targetScreen'),
              name: 'target-screen',
              changeProp: 1,
              options: pageOptions,
            },
            ...(this.get('target-screen') === 'custom' ? [{
              type: 'text',
              label: i18n.t('editors.gui.traits.targetUrl'),
              name: 'target-url',
              placeholder: 'https://',
              changeProp: 1,
            }] : []),
            {
              type: 'checkbox',
              label: i18n.t('editors.gui.traits.requireConfirm'),
              name: 'confirmation-required',
              changeProp: 1,
            }
          );
          
          // Add Confirmation Message only if confirmation is required
          if (confirmRequired) {
            actionSpecificTraits.push({
              type: 'text',
              label: i18n.t('editors.gui.traits.confirmMessage'),
              name: 'confirmation-message',
              changeProp: 1,
            });
          }
        } else if (actionType === 'run-method') {
          actionSpecificTraits.push(
            {
              type: 'select',
              label: i18n.t('editors.gui.traits.methodClass'),
              name: 'method-class',
              changeProp: 1,
              options: classOptions,
            },
            {
              type: 'select',
              label: i18n.t('editors.gui.traits.method'),
              name: 'method',
              changeProp: 1,
              options: [],
            },
            ...(actsOn ? [{
              type: 'select',
              label: i18n.t('editors.gui.traits.instanceSource'),
              name: 'instance-source',
              changeProp: 1,
              options: sourceOptions,
            }] : []),
            {
              type: 'checkbox',
              label: i18n.t('editors.gui.traits.requireConfirm'),
              name: 'confirmation-required',
              changeProp: 1,
            }
          );
          
          // Add Confirmation Message only if confirmation is required
          if (confirmRequired) {
            actionSpecificTraits.push({
              type: 'text',
              label: i18n.t('editors.gui.traits.confirmMessage'),
              name: 'confirmation-message',
              changeProp: 1,
            });
          }
        } else if (['create', 'update', 'delete'].includes(actionType)) {
          actionSpecificTraits.push(
            {
              type: 'select',
              label: i18n.t('editors.gui.traits.entityClass'),
              name: 'entity-class',
              changeProp: 1,
              options: classOptions,
            },
            {
              type: 'select',
              label: i18n.t('editors.gui.traits.instanceSource'),
              name: 'instance-source',
              changeProp: 1,
              options: getTableOptions(editor, actsOn),
            }
          );
        }
        
        // Rebuild traits with current values preserved
        const allTraits = [...baseTraits, ...actionSpecificTraits];
        allTraits.forEach(traitDef => {
          const currentValue = this.get(traitDef.name);
          if (currentValue !== undefined) {
            traitDef.value = currentValue;
          }
        });
        
        traits.reset(allTraits);
        
        // If we're in run-method mode and have a method class selected, populate method options
        if (actionType === 'run-method') {
          const methodClass = this.get('method-class');
          if (methodClass) {
            const methodTrait = traits.where({ name: 'method' })[0];
            if (methodTrait) {
              const methodOptions = getMethodOptions(methodClass);
              methodTrait.set('options', methodOptions);
            }
          }
        }
        
        // Force trait panel to re-render
        setTimeout(() => {
          if (this.em.destroyed) return; // the user left the editor in the meantime
          this.trigger('change:traits');
          this.em.trigger('component:toggled');
        }, 0);
      },
      updateMethodOptions(this: any) {
        const methodClass = this.get('method-class');
        const traits = this.get('traits');
        const methodTrait = traits.where({ name: 'method' })[0];
        
        if (methodTrait && methodClass) {
          const methodOptions = getMethodOptions(methodClass);
          methodTrait.set('options', methodOptions);
          
          // Clear method if it's not in the new options
          const currentMethod = this.get('method');
          const isValid = methodOptions.some(opt => opt.value === currentMethod);
          if (!isValid) {
            this.set('method', '');
          }
        }
      },
      updateButton(this: any) {
        const label = this.get('button-label') || 'Button';
        const actionType = this.get('action-type') || 'navigate';
        const targetScreen = this.get('target-screen') || '';
        const targetUrl = targetScreen === 'custom' ? webAddress(this.get('target-url') || '') : '';
        if (targetUrl) this.set('target-url', targetUrl);
        const entityClass = this.get('entity-class') || '';
        const methodClass = this.get('method-class') || '';
        const methodName = this.get('method') || '';
        const instanceSource = this.get('instance-source') || '';
        const confirmRequired = this.get('confirmation-required') || false;
        const confirmMessage = this.get('confirmation-message') || 'Are you sure?';
        
        // Update content with the label
        this.set('content', label);
        
        // Set components array with textnode for parser extraction
        const components = this.get('components');
        if (!components || components.length === 0) {
          this.components([{
            type: 'textnode',
            content: label
          }]);
        } else {
          // Update existing textnode if present
          const firstComp = components.at(0);
          if (firstComp && firstComp.get('type') === 'textnode') {
            firstComp.set('content', label);
          }
        }
        
        // Update attributes
        const attrs: any = {
          ...(targetUrl && { 'target-url': targetUrl }),
          'data-action-type': actionType,
          'data-confirmation': confirmRequired ? 'true' : 'false',
          'data-confirmation-message': confirmMessage,
          'button-label': label, // Store label in attributes
        };
        
        if (actionType === 'navigate' && targetScreen) {
          const pageId = targetScreen.startsWith('page:') ? targetScreen.replace('page:', '') : targetScreen;
          attrs['data-target-screen'] = pageId;
          attrs['target-screen'] = targetScreen; // Keep original format too
        } else if (['create', 'update', 'delete'].includes(actionType) && entityClass) {
          attrs['data-entity-class'] = entityClass;
          if (instanceSource) {
            attrs['data-instance-source'] = instanceSource;
          }
        } else if (actionType === 'run-method' && methodClass && methodName) {
          attrs['data-method-class'] = methodClass;
          attrs['data-method-name'] = methodName;
          if (instanceSource) {
            attrs['data-instance-source'] = instanceSource;
          }
          
          // Get method metadata to determine if it's an instance method
          const methodMetadata = findMethod(methodClass, methodName);
          if (methodMetadata) {
            attrs['instance-method'] = methodMetadata.isInstanceMethod ? 'true' : 'false';
          }
        }
        
        const kept = this.getAttributes();
        ACTION_ATTRIBUTES.forEach((name) => delete kept[name]);
        this.setAttributes({ ...kept, ...attrs });
      },
      // Only when another style is chosen: a colour set by hand outlives a new label or target.
      applyButtonStyle(this: any) {
        this.addAttributes({ 'data-button-style': this.get('button-style') });
        const { background: _gradient, 'background-image': _image, ...style } = this.getStyle();
        this.setStyle({ ...style, ...(BUTTON_STYLES[this.get('button-style')] ?? BUTTON_STYLES.primary) });
      },
    },
    view: {
      init(this: any) {
        // Listen for button label changes and update the view
        this.listenTo(this.model, 'change:button-label', this.updateText);
      },
      updateText(this: any) {
        // Update the button's text content in the canvas
        const label = this.model.get('button-label') || 'Button';
        if (this.el) {
          this.el.textContent = label;
        }
      },
      onRender({ model, el }: any) {
        // Store editor globally
        (window as any).editor = editor;
        // Set the initial button label text
        const label = model.get('button-label') || 'Button';
        if (el) {
          el.textContent = label;
        }
      },
    },
    isComponent: (el: any) => {
      if (el.classList && el.classList.contains('action-button-component')) {
        return { type: 'action-button' };
      }
    },
  });


  // Add blocks to Block Manager
  editor.BlockManager.add('action-button', {
    label: `Button`,
    category: `Basic`,
    content: { type: 'action-button' },
    media: '<svg viewBox="0 0 24 24" width="24" height="24"><rect x="3" y="8" width="18" height="8" rx="2" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
  });
  
};
