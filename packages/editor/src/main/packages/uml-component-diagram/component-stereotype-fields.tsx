import React from 'react';
import { Divider } from '../../components/controls/divider/divider';
import { Dropdown } from '../../components/controls/dropdown/dropdown';
import { Textfield } from '../../components/controls/textfield/textfield';
import { Body } from '../../components/controls/typography/typography';
import type { I18nContext } from '../../components/i18n/i18n-context';
import { styled } from '../../components/theme/styles';
import { PresetField } from '../common/agentic/preset-field';

const Row = styled.div`
  display: flex;
  align-items: baseline;
  justify-content: space-between;
`;

const FieldLabel = styled(Body)`
  width: 6em;
  flex-shrink: 0;
  margin-right: 0.5em;
`;

type Props = I18nContext & {
  value: string;
  presets: readonly string[];
  placeholderKey: string;
  onChange: (value: string) => void;
};

export function ComponentStereotypeFields({ value, presets, placeholderKey, onChange, translate }: Props) {
  return (
    <section>
      <Divider />
      <Row>
        <FieldLabel>{translate('popup.stereotype')}</FieldLabel>
        <Textfield
          value={value}
          placeholder={translate(placeholderKey)}
          onSubmit={(draft) => {
            if (draft !== value) onChange(draft);
          }}
          // The shared text field submits nonempty values on blur. Clearing a
          // Component stereotype is an edit as well.
          onBlurCapture={({ currentTarget }) => {
            if (value && !currentTarget.value) onChange('');
          }}
        />
      </Row>
      <Row>
        <FieldLabel>{translate('popup.preset')}</FieldLabel>
        <PresetField>
          <Dropdown value={value} onChange={onChange} placeholder={translate('popup.presetPlaceholder')}>
            {presets.map((token) => (
              <Dropdown.Item key={token} value={token}>
                {token}
              </Dropdown.Item>
            ))}
          </Dropdown>
        </PresetField>
      </Row>
    </section>
  );
}
