import type { Editor } from 'grapesjs';
import i18n from '@/main/shared/i18n';
import { getClassMetadata, getEnumerationValues } from '../diagram-helpers';
import { dropFormerFields, recordFieldsTrait, recordHeading, registerRecordFieldsTrait, shownFields } from '../traits/recordFieldsTrait';
import { shownAttribute } from '../utils/columnEdits';
import { readableLabel } from '../../../../shared/utils/displayNames';
import { sampleText } from '../widgets/SampleValue';
import { offerClasses, renderRecordPlaceholder, renderSampleRecord } from './recordComponents';

export const RECORD_DETAILS_TYPE = 'record-details';

/** Register the component that shows the fields of the open record (`RecordDetails` in the GUI metamodel). */
export function registerRecordDetailsComponent(editor: Editor): void {
  const label = i18n.t('editors.gui.blocks.recordDetails');
  registerRecordFieldsTrait(editor);

  editor.Components.addType(RECORD_DETAILS_TYPE, {
    isComponent: (el) => Boolean(el.classList?.contains(`${RECORD_DETAILS_TYPE}-component`)),
    model: {
      defaults: {
        name: label,
        tagName: 'div',
        droppable: false,
        attributes: { class: `${RECORD_DETAILS_TYPE}-component` },
        traits: [
          { type: 'select', name: 'data-source', label: i18n.t('editors.gui.traits.dataSource'), options: [] },
          recordFieldsTrait(),
        ],
      },
      init() {
        offerClasses(this);
        this.on('change:attributes:data-source', () => {
          dropFormerFields(this);
          this.em.trigger('component:toggled'); // redraws the settings
        });
      },
    },
    view: {
      init({ model }) {
        this.listenTo(model, 'change:attributes', () => this.render());
      },
      onRender({ el, model }) {
        const classId = model.getAttributes()['data-source'];
        const classMetadata = getClassMetadata(classId);
        if (!classMetadata) return renderRecordPlaceholder(el, label, undefined);
        renderSampleRecord(el, readableLabel(recordHeading(classId) ?? classMetadata.name), shownFields(model).map((column) => {
          const type = shownAttribute(column, classId)?.type ?? 'str';
          return { label: column.label, value: sampleText({ label: column.label, type, options: getEnumerationValues(type) }, 0) };
        }));
      },
    },
  });

  editor.Blocks.add(RECORD_DETAILS_TYPE, {
    label,
    category: 'Basic',
    content: { type: RECORD_DETAILS_TYPE },
    media: '<svg viewBox="0 0 24 24" width="100%" height="100%"><rect x="3" y="4" width="18" height="16" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M6.5 9h4M6.5 12.5h4M6.5 16h4M13 9h4.5M13 12.5h4.5M13 16h4.5" stroke="currentColor" stroke-width="1.5"/></svg>',
  });
}
