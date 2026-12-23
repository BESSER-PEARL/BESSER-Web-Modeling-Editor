import { SoftwarePatternType } from './create-diagram-from-template-modal/software-pattern/software-pattern-types';

/** The id of a template in a `?template=<id>` link: its name in lower case, e.g. `library-full-stack`. */
export const templateId = (type: SoftwarePatternType): string =>
  type.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export const findTemplateType = (id: string): SoftwarePatternType | undefined =>
  Object.values(SoftwarePatternType).find((type) => templateId(type) === id.trim().toLowerCase());
