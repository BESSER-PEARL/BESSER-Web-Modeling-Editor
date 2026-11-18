import type { Editor } from 'grapesjs';
import i18n from '@/main/shared/i18n';
import { getClassOptions, getClassMetadata } from '../diagram-helpers';

// ============================================
// DATA BINDING
// ============================================

/**
 * Setup data binding traits for components
 */
/**
 * Setup data binding traits for components
 */
export function setupDataBindingTraits(editor: Editor) {
  const dataBindableTypes = ['text', 'input', 'select', 'textarea', 'default', 'list', 'data-list', 'table'];

  // Bindings are picked from the class diagram, never typed by hand: the
  // class dropdown lists the referenced diagram's classes, and the two field
  // dropdowns list the chosen class's attributes. Options are rebuilt on
  // every selection so they track class-diagram changes.
  const fieldOptions = (classId: string) => {
    const meta = classId ? getClassMetadata(classId) : null;
    const attrs = (meta?.attributes || []).map((a: any) => ({ value: a.name, label: a.name }));
    return [{ value: '', label: '—' }, ...attrs];
  };

  const currentValue = (component: any, name: string) => component.get(name) ?? component.getAttributes()[name] ?? '';

  const rebuildBindingTraits = (component: any) => {
    const traits = component.get('traits');
    const classId = currentValue(component, 'data-source');
    const defs = [
      {
        type: 'select',
        label: i18n.t('editors.gui.traitDataSource'),
        name: 'data-source',
        options: [{ value: '', label: '—' }, ...getClassOptions()],
        changeProp: 1,
      },
      {
        type: 'select',
        label: i18n.t('editors.gui.traitDisplayField'),
        name: 'label-field',
        options: fieldOptions(classId),
        changeProp: 1,
      },
      {
        type: 'select',
        label: i18n.t('editors.gui.traitValueField'),
        name: 'value-field',
        options: fieldOptions(classId),
        changeProp: 1,
      },
    ];
    defs.forEach((def) => {
      const existing = traits.where({ name: def.name })[0];
      if (existing) traits.remove(existing);
      traits.add({ ...def, value: currentValue(component, def.name) });
    });
  };

  editor.on('component:selected', (component: any) => {
    if (!component) return;

    const compType = component.get('type');
    if (!dataBindableTypes.includes(compType) && component.get('tagName') !== 'input') return;

    rebuildBindingTraits(component);

    if (!component.__dsBindingWired) {
      component.__dsBindingWired = true;
      // Mirror binding values into HTML attributes (what the generator
      // reads) and refresh the field dropdowns when the class changes.
      ['data-source', 'label-field', 'value-field'].forEach((name) => {
        component.on(`change:${name}`, () => {
          const attrs = { ...component.getAttributes() };
          attrs[name] = component.get(name) || '';
          component.setAttributes(attrs);
        });
      });
      component.on('change:data-source', () => rebuildBindingTraits(component));
    }
  });

  // Visual indicator for components with data binding
  editor.on('component:update', (component: any) => {
    const attrs = component.getAttributes();
    if (attrs['data-source'] || attrs['data-bind']) {
      component.addClass('has-data-binding');
    } else {
      component.removeClass('has-data-binding');
    }
  });

  console.log('[Data Binding] System initialized');
}
