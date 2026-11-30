import React from 'react';
import { useTranslation } from 'react-i18next';

export function GovernanceEditor({ visible }: { visible: boolean }) {
  const { t } = useTranslation();

  return (
    <iframe
      src="https://besser-pearl.github.io/GovernanceDSL/"
      title={t('nav.route.governance')}
      className={`absolute inset-0 h-full w-full border-0 ${visible ? '' : 'invisible'}`}
      sandbox="allow-scripts allow-same-origin allow-downloads"
      allow="clipboard-write"
    />
  );
}
