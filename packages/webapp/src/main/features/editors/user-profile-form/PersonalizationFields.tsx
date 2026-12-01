import React, { ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { I18nProvider, PersonalizationEditor } from '@besser/wme';
import { toEditorLocale } from '../../../shared/i18n/languages';

type Props = ComponentProps<typeof PersonalizationEditor>;

/**
 * The profile form and the canvas popup render the same editor. The popup sits
 * inside the diagram editor's translation context; here we provide it, in the
 * app's current language (the locale bundle is loaded by `shared/i18n`).
 */
export const PersonalizationFields: React.FC<Props> = (props) => {
  const { i18n } = useTranslation();
  return (
    <I18nProvider locale={toEditorLocale(i18n.resolvedLanguage ?? i18n.language)}>
      <PersonalizationEditor {...props} />
    </I18nProvider>
  );
};
