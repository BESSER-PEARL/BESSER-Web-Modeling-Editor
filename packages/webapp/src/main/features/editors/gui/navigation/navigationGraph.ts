import type { Component, Page } from 'grapesjs';
import { isRecordPage, pageRoute, startPage } from '../utils/pageUtils';
import { isLink, isShell, linkResolver, liveContent, routeKey, type PageNode } from './pageLinks';

/**
 * Reads the links between the pages of a GUI (no-code) diagram, the way the
 * generated app follows them:
 *   - a button whose action is `navigate` targets a page by id
 *     (`target-screen`, optionally `page:`-prefixed), or else by page name;
 *   - a link targets the page its `data-navigate-to` names, or else the page of
 *     its href; `/` is the start page;
 *   - a link without an address (`#` in the ready-made blocks) opens the page its text names;
 *   - a table, a card list or a form opens the page set in its settings.
 * A link or "go to a page" button that leads nowhere is listed without a target.
 * Links inside a nav, header or footer band are the app shell, repeated on
 * every page, so they are reported apart from in-page links.
 */

export interface NavPage {
  id: string;
  name: string;
  route: string;
  isStart: boolean;
  /** Shows one record: it is opened from a list, not by a link. */
  showsRecord: boolean;
  /** Fewest clicks from the start page; null when no link reaches it. */
  depth: number | null;
}

export interface NavLink {
  fromPageId: string;
  /** Target page id; null when the target does not exist. */
  toPageId: string | null;
  /** What the link points at as written (route, page id or page name); empty when it names nothing. */
  target: string;
  label: string;
  kind: 'link' | 'button';
  /** Inside the app's nav bar, header or footer. */
  inShell: boolean;
  componentId: string;
}

export interface NavigationGraph {
  pages: NavPage[];
  links: NavLink[];
}

/** Component types and tag the GUI processor parses as buttons (processor.py button parser). */
const BUTTON_TYPES = ['button', 'action-button'];

const labelOf = (node: PageNode): string =>
  String(node.raw.get('button-label') || node.text || node.attributes.title || node.attributes['aria-label'] || '').trim();

/** The first value set among the component's own props, then its attributes. */
const propOrAttr = (comp: Component, keys: string[]): string | undefined => {
  const attrs = comp.getAttributes();
  const value = keys.map((k) => comp.get(k)).find(Boolean) ?? keys.map((k) => attrs[k]).find(Boolean);
  return value ? String(value) : undefined;
};

/** An entry of a menu that only opens the entries beside it: it needs no page of its own. */
const opensSubmenu = (node: PageNode): boolean => {
  const holdsLink = (other: PageNode): boolean => other.children.some((child) => isLink(child) || holdsLink(child));
  return !!node.parent?.children.some((other) => other !== node && !isLink(other) && holdsLink(other));
};

export function buildNavigationGraph(pages: Page[]): NavigationGraph {
  const start = startPage(pages);
  const navPages: NavPage[] = pages.map((page) => ({
    id: page.getId(),
    name: page.getName() || page.getId(),
    route: pageRoute(page),
    isStart: page === start,
    showsRecord: isRecordPage(page),
    depth: null,
  }));

  const pageOf = linkResolver(pages);
  const byId = new Set(navPages.map((p) => p.id));
  const byName = new Map(navPages.map((p) => [p.name, p.id]));

  const links: NavLink[] = [];
  pages.forEach((page) => {
    const fromPageId = page.getId();
    const walk = (node: PageNode, inShell: boolean) => {
      const comp: Component = node.raw;
      const shell = inShell || isShell(node);
      const opened = propOrAttr(comp, ['row-screen', 'data-success-screen']);
      if (opened) {
        links.push({
          fromPageId,
          toPageId: pageOf({ 'data-navigate-to': opened })?.getId() ?? null,
          target: opened.replace(/^page:/, ''),
          label: propOrAttr(comp, ['chart-title', 'title']) ?? comp.getName(),
          kind: 'button',
          inShell: shell,
          componentId: comp.getId(),
        });
      }

      if (BUTTON_TYPES.includes(node.type) || node.tag === 'button') {
        const screen = propOrAttr(comp, ['target-screen', 'data-target-screen']);
        const action = propOrAttr(comp, ['action-type', 'data-action-type']);
        if (screen && (!action || action === 'navigate')) {
          const id = screen.replace(/^page:/, '');
          links.push({
            fromPageId,
            toPageId: byId.has(id) ? id : byName.get(screen) ?? null,
            target: id,
            label: labelOf(node),
            kind: 'button',
            inShell: shell,
            componentId: comp.getId(),
          });
        } else if (!screen && action === 'navigate' && labelOf(node)) {
          // "Go to a page" without a page: in the app a click does nothing
          links.push({ fromPageId, toPageId: null, target: '', label: labelOf(node), kind: 'button', inShell: shell, componentId: comp.getId() });
        }
      } else if (isLink(node)) {
        const href = propOrAttr(comp, ['href', 'data-href']);
        const written = String(href ?? '').trim();
        const label = labelOf(node);
        const unset = !written || written === '#';
        // As the generated app: the address goes first, and a link without one opens the page its text names
        const target = pageOf({ ...node.attributes, href }) ?? (unset ? pages.find((page) => page.getName() === label) : undefined);
        if (target || routeKey(href) || (unset && label && !opensSubmenu(node))) {
          links.push({
            fromPageId,
            toPageId: target?.getId() ?? null,
            target: unset ? (target ? label : '') : written,
            label,
            kind: 'link',
            inShell: shell,
            componentId: comp.getId(),
          });
        }
      }
      node.children.forEach((child) => walk(child, shell));
    };
    walk(liveContent(page).root, false);
  });

  // Breadth-first from the start page over every working link.
  if (start) {
    const depth = new Map<string, number>([[start.getId(), 0]]);
    const queue = [start.getId()];
    while (queue.length) {
      const from = queue.shift()!;
      links.forEach((l) => {
        if (l.fromPageId === from && l.toPageId && !depth.has(l.toPageId)) {
          depth.set(l.toPageId, depth.get(from)! + 1);
          queue.push(l.toPageId);
        }
      });
    }
    navPages.forEach((p) => {
      p.depth = depth.get(p.id) ?? null;
    });
  }

  return { pages: navPages, links };
}

/** Pages the app shell (nav bar, header, footer) links to, without repeats. */
export const shellTargets = (graph: NavigationGraph): string[] => [
  ...new Set(graph.links.filter((l) => l.inShell && l.toPageId).map((l) => l.toPageId!)),
];

/** The links and buttons that lead nowhere once a page is deleted: all but its links in the menus, which go with it. */
export const linksLeftBy = (graph: NavigationGraph, pageId: string): NavLink[] =>
  graph.links.filter((l) => l.toPageId === pageId && l.fromPageId !== pageId && !(l.kind === 'link' && l.inShell));
