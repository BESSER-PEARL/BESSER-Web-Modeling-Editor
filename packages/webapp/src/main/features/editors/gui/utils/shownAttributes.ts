import { getDisplayAttribute, inheritedFirst } from '../diagram-helpers';
import type { AttributeMetadata, ClassMetadata } from './classBindingHelpers';

/** What names a record, best first, without "_" and capitals. A person's title ("Dr") comes after their name. */
const RECORD_NAMES = ['name', 'fullname', 'displayname', 'firstname', 'givenname', 'middlename', 'lastname', 'familyname', 'surname', 'title'];
const MEDIA_WORDS = ['url', 'uri', 'link', 'image', 'picture', 'photo', 'avatar', 'logo', 'icon', 'thumbnail'];

const keyOf = (name: string): string => name.replace(/_/g, '').toLowerCase();
const wordsOf = (name: string): string[] => (name.match(/[A-Z]+(?![a-z])|[A-Z]?[a-z]+|\d+/g) ?? []).map((word) => word.toLowerCase());

/** Whether an attribute holds a password, which the generated API never sends (`is_password_field` of the generators). */
function isPassword({ name, type }: AttributeMetadata): boolean {
  const words = wordsOf(name);
  if (words.length > 1 && /^(confirm|confirmation|digest|hash|hashed|new|old)$/.test(words[words.length - 1])) words.pop();
  return !/^(bool(ean)?|int(eger)?|float)$/i.test(type) && !['is', 'has'].includes(words[0])
    && /^(hashed|encrypted)?(password|passwd|pwd|passphrase|passcode)(hash|digest)?$/.test(words[words.length - 1] ?? '');
}

/**
 * The attributes of a record in the order someone reads them, without its passwords: what names it (a name, the
 * attribute that labels it in a choice, a declared key, the email), the others, then pictures and links, creation and
 * update time and `id`. The same order as the generators' `shown_attributes`; both are tested on `record_layout_cases.json`.
 */
export function getShownAttributes(classMetadata: ClassMetadata): AttributeMetadata[] {
  const attributes = inheritedFirst(classMetadata).filter((attribute) => !isPassword(attribute));
  const display = getDisplayAttribute({ ...classMetadata, attributes });
  const rank = (attribute: AttributeMetadata): number => {
    const key = keyOf(attribute.name);
    if (RECORD_NAMES.includes(key)) return RECORD_NAMES.indexOf(key);
    if (key === 'id') return 101;
    if (['createdat', 'updatedat'].includes(key)) return 100;
    if (attribute.id === display?.id && key !== 'email') return 20;
    if (attribute.isId) return 21;
    if (key === 'email') return 22;
    return MEDIA_WORDS.includes(wordsOf(attribute.name).pop() ?? '') ? 99 : 50;
  };
  return attributes.sort((a, b) => rank(a) - rank(b));
}

/** The attribute in the heading of a record's page: its name or title, else the one that labels it in a choice. */
export function getHeadingAttribute(classMetadata: ClassMetadata): AttributeMetadata | undefined {
  const attributes = getShownAttributes(classMetadata);
  const [first] = attributes;
  return first && ['name', 'fullname', 'displayname', 'title'].includes(keyOf(first.name))
    ? first : getDisplayAttribute({ ...classMetadata, attributes });
}
