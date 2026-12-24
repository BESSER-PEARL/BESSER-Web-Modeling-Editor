import type { Editor } from 'grapesjs';
import { isLink, liveContent, type PageNode } from './pageLinks';

/**
 * The button that opens the menu of a page on a phone, as the generated app has it (`menu_button.py`, which places it:
 * keep the two alike). It is only drawn on the canvas, not part of the project. Its look is in canvas-base.css.
 */

const MIN_LINKS = 3;
const BARS = 'M4 7h16M4 12h16M4 17h16';
const CROSS = 'M6 6l12 12M18 6L6 18';

const partsOf = (node: PageNode) => node.children.filter((child) => child.type !== 'textnode');

/** A link of a menu, alone or in a list item. */
const isEntry = (node: PageNode): boolean => !node.classes.some((name) => /brand|logo/i.test(name))
  && (isLink(node) || (node.tag === 'li' && partsOf(node).some(isLink)));

const entriesOf = (node: PageNode) => partsOf(node).filter(isEntry);

/** The elements from `node` to the one in it that lists the most links. */
const pathToLinks = (node: PageNode): PageNode[] => partsOf(node).filter((part) => !isLink(part))
  .map((part) => [node, ...pathToLinks(part)])
  .reduce((best, path) => (entriesOf(path.at(-1)!).length > entriesOf(best.at(-1)!).length ? path : best), [node]);

/** The parts of a box and the text that stands between them. */
const contentOf = (node: PageNode) => node.children.filter((child) => child.type !== 'textnode' || child.text.trim());

/** Whether a menu may take this along: a link, a button ("Sign in") or a box of them, no title or text. */
const folds = (node: PageNode): boolean => isLink(node) || node.tag === 'button' || node.type === 'action-button'
  || (contentOf(node).length > 0 && contentOf(node).every(folds));

/** What the button of a menu stands before. `around` are the elements from a page header to the one with the menu. */
function firstBehindButton(menu: PageNode, around: PageNode[]): PageNode | undefined {
  const links = pathToLinks(menu);
  const entries = entriesOf(links.at(-1)!);
  if (entries.length < MIN_LINKS) return undefined;
  const path = [...around, ...links, entries[0]];
  // The button folds all that follows it. It stands before the box that begins with the links, but it leaves the menu
  // only where nothing else follows that
  while (path.length > 2 && contentOf(path.at(-2)!)[0].raw === path.at(-1)!.raw) {
    const beside = contentOf(path.at(-3)!);
    const after = beside.slice(beside.findIndex(({ raw }) => raw === path.at(-2)!.raw) + 1);
    if (path.length - 2 <= around.length && !after.every(folds)) break;
    path.pop();
  }
  return path.at(-1);
}

/** The elements of a page that a menu button stands before. */
export function menusToFold(node: PageNode, header: PageNode[] = []): PageNode[] {
  return partsOf(node).flatMap((part) => {
    if (['main', 'footer', 'details', 'article'].includes(part.tag) || part.classes.some((name) => /footer/i.test(name))) return [];
    if (part.tag === 'nav' || part.classes.some((name) => name === 'ds-nav' || name === 'assistant-nav-header')) {
      return firstBehindButton(part, header) ?? [];
    }
    return menusToFold(part, header.length || part.tag === 'header' ? [...header, part] : []);
  });
}

function newButton(doc: Document): HTMLButtonElement {
  const button = doc.createElement('button');
  button.type = 'button';
  button.className = 'bsr-menu-button';
  button.setAttribute('aria-label', 'Menu');
  const show = (open: boolean) => {
    button.setAttribute('aria-expanded', String(open));
    button.innerHTML = `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="${open ? CROSS : BARS}"/></svg>`;
  };
  show(false);
  button.addEventListener('click', (event) => {
    event.stopPropagation(); // not a click on the element behind it, which would select that
    show(button.getAttribute('aria-expanded') !== 'true');
  });
  return button;
}

/** Puts the buttons where they belong on the open page, and takes away those of menus that are gone. */
function placeButtons(editor: Editor): void {
  if (!editor.Pages) return; // closed since
  const page = editor.Pages.getSelected();
  const doc = editor.Canvas.getDocument();
  if (!page || !doc) return;
  const buttons = new Set(doc.querySelectorAll<HTMLButtonElement>('.bsr-menu-button'));
  menusToFold(liveContent(page).root).forEach(({ raw: first }) => {
    const element: HTMLElement | undefined = first.getEl();
    const holder = element?.parentElement;
    if (!element || !holder) return;
    const button = [...buttons].find((one) => one.parentElement === holder) ?? newButton(doc);
    buttons.delete(button);
    // GrapesJS counts the button as a part when it adds one, which then stands one place too early
    const parts = first.parent().components().models.map((part: any) => part.getEl()).filter(Boolean) as Node[];
    const wanted = parts.flatMap((part) => (part === element ? [button, part] : [part]));
    if (wanted.some((part, index) => part !== holder.childNodes[index])) holder.append(...wanted);
    // The colour that reads on the menu is that of its links
    const links = [...holder.querySelectorAll('a:not([aria-current])')]
      .filter((link) => button.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING);
    if (links.length) button.style.color = doc.defaultView!.getComputedStyle(links[0]).color;
  });
  buttons.forEach((button) => button.remove());
}

export function setupMenuButtons(editor: Editor): void {
  let timer: ReturnType<typeof setTimeout>;
  const refresh = () => {
    clearTimeout(timer);
    timer = setTimeout(() => placeButtons(editor), 50);
  };
  editor.on('component:mount component:remove update', refresh);
  editor.on('destroy', () => clearTimeout(timer));
}
