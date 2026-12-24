import React, { ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { PersonalizationEditor } from '@besser/wme';
import { toEditorLocale } from '../../../shared/i18n/languages';

type Props = Omit<ComponentProps<typeof PersonalizationEditor>, 'locale'>;

/**
 * The profile form and the canvas popup render the same editor. The popup uses
 * the diagram editor's locale; here we pass the app's current language (the
 * locale bundle is loaded by `shared/i18n`).
 */
export const PersonalizationFields: React.FC<Props> = (props) => {
  const { i18n } = useTranslation();
  return <PersonalizationEditor {...props} locale={toEditorLocale(i18n.resolvedLanguage ?? i18n.language)} />;
};
