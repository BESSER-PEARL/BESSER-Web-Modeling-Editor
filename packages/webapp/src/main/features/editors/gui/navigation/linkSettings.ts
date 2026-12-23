import type { Component, Editor } from 'grapesjs';
import { toast } from 'react-toastify';
import i18n from '@/main/shared/i18n';
import { getPageOptions, isRecordPage } from '../utils/pageUtils';
import { CURRENT_LINK_CLASS, descendants, isInShell, isLink, linkResolver, liveContent, nodeOf, pointLinkAt } from './pageLinks';
import { isPageBand, useOnAllPages } from './pageOperations';

/** The choice of "Goes to" for an address outside the app. */
const WEB_ADDRESS = 'custom';

/** Links set to a web address in this session: the choice shows its field before an address is typed. */
const typesAddress = new WeakSet<Component>();

/** What a person types as an address, as a link that works: "example.com" -> "https://example.com". */
export const webAddress = (typed: string): string => {
  const address = typed.trim();
  if (!address || /^(https?:|mailto:|tel:|[/#])/i.test(address)) return address;
  return /^[^\s/@]+@[^\s/@]+$/.test(address) ? `mailto:${address}` : `https://${address}`;
};

/** The choice of "Goes to" that a link has now. */
function linkTarget(editor: Editor, link: Component): string {
  const attributes = link.getAttributes();
  const page = linkResolver(editor.Pages.getAll())(attributes);
  if (page && !typesAddress.has(link)) return `page:${page.getId()}`;
  return typesAddress.has(link) || !['', '#', undefined].includes(attributes.href) ? WEB_ADDRESS : '';
}

function setLinkTarget(editor: Editor, link: Component, target: string): void {
  const page = editor.Pages.getAll().find((candidate) => `page:${candidate.getId()}` === target);
  typesAddress.delete(link);
  if (page) pointLinkAt(nodeOf(link), page);
  else {
    const { 'data-navigate-to': _page, ...attributes } = link.getAttributes({ noClass: true, noStyle: true });
    link.setAttributes({ ...attributes, href: '#' });
    if (target === WEB_ADDRESS) typesAddress.add(link);
  }
  showLinkSettings(editor, link);
}

/** The settings of a link: the page it opens, chosen from the list, or a web address. They are no change to undo. */
function showLinkSettings(editor: Editor, link: Component): void {
  const t = (key: string) => i18n.t(`editors.gui.traits.${key}`);
  const target = linkTarget(editor, link);
  const settings = [
    {
      type: 'select', name: 'goes-to', label: t('goesTo'),
      options: [...getPageOptions(editor).filter((option) => option.value !== WEB_ADDRESS), { value: WEB_ADDRESS, label: t('webAddress') }],
      getValue: () => linkTarget(editor, link),
      setValue: ({ value }: { value: string }) => setLinkTarget(editor, link, value),
    },
    ...(target === WEB_ADDRESS ? [{
      type: 'text', name: 'href', label: t('address'),
      getValue: () => (link.getAttributes().href === '#' ? '' : link.getAttributes().href),
      setValue: ({ value }: { value: string }) => { link.addAttributes({ href: webAddress(value) || '#' }); },
    }] : []),
    {
      // Not named "target": GrapesJS has option texts of its own for that name.
      type: 'select', name: 'opens-in', label: t('opensIn'),
      options: [{ value: '', label: t('opensInOptions.same') }, { value: '_blank', label: t('opensInOptions.new') }],
      getValue: () => link.getAttributes().target ?? '',
      setValue: ({ value }: { value: string }) => (value ? link.addAttributes({ target: value }) : link.removeAttributes('target')),
    },
    { type: 'text', name: 'title', label: t('linkHint') },
  ];
  editor.UndoManager.skip(() => link.set('traits', settings as any));
}

/** Marks the links to the open page in the menus of the canvas, as the generated app does. The model is not touched. */
export function markCurrentLinks(editor: Editor): void {
  const page = editor.Pages.getSelected();
  // The menu of a page that shows a record keeps its own mark: the list the record is in
  if (!page || isRecordPage(page)) return;
  const pageOfLink = linkResolver(editor.Pages.getAll());
  descendants(liveContent(page).root).filter((node) => isLink(node) && isInShell(node)).forEach((node) => {
    const el: HTMLElement | undefined = node.raw.getEl();
    if (!el) return;
    const isCurrent = pageOfLink(node.attributes) === page;
    if (isCurrent) el.setAttribute('aria-current', 'page');
    else el.removeAttribute('aria-current');
    if (node.classes.includes('screen-link')) el.classList.toggle(CURRENT_LINK_CLASS, isCurrent);
  });
}

const USE_ON_ALL_PAGES = 'use-on-all-pages';

/** Offers "Use on all pages" in the settings of a menu, header or footer. This is no change to undo either. */
function offerUseOnAllPages(editor: Editor, component: Component): void {
  editor.UndoManager.skip(() => {
    component.removeTrait(USE_ON_ALL_PAGES);
    if (editor.Pages.getAll().length < 2) return;
    component.addTrait({
      type: 'button', name: USE_ON_ALL_PAGES, label: false, full: true, command: USE_ON_ALL_PAGES,
      text: i18n.t('editors.gui.pages.useOnAllPages'),
    } as any);
  });
}

export function setupLinkSettings(editor: Editor): void {
  const offerSettings = () => {
    const component = editor.getSelected();
    if (!component) return;
    if (isLink(nodeOf(component))) showLinkSettings(editor, component);
    if (isPageBand(component)) offerUseOnAllPages(editor, component);
  };
  editor.on('component:selected page undo redo', offerSettings);

  editor.Commands.add(USE_ON_ALL_PAGES, () => {
    const selected = editor.getSelected();
    if (!selected) return;
    useOnAllPages(editor, selected);
    toast.success(i18n.t('editors.gui.pages.usedOnAllPages'));
  });

  // Rendering a link writes its own classes and attributes again, so the mark follows every change.
  let frame = 0;
  const markSoon = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => markCurrentLinks(editor));
  };
  editor.on('page component:mount component:update canvas:frame:load:body', markSoon);
  editor.on('destroy', () => cancelAnimationFrame(frame));
}
