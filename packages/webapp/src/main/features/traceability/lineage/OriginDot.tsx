import React from 'react';
import { useTranslation } from 'react-i18next';
import type { ElementOrigin } from '../../../shared/traceability/elementOrigins';

/** The two colours of an element's origin: the source (blue) or the user (violet). Also used by the legend. */
export const ORIGIN_COLOURS: Record<ElementOrigin, string> = {
  source: 'bg-sky-500',
  manual: 'bg-violet-500',
};

export const OriginDot: React.FC<{ origin: ElementOrigin }> = ({ origin }) => {
  const { t } = useTranslation();
  const label = t(`traceability.lineage.origin.${origin}`);
  return <span className={`size-2 shrink-0 rounded-full ${ORIGIN_COLOURS[origin]}`} role="img" aria-label={label} title={label} />;
};
