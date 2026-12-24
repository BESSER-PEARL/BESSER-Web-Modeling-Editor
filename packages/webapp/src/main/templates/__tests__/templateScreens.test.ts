import { describe, expect, it } from 'vitest';

// The screens of the bundled examples (GrapesJS pages) are what a newcomer sees in the generated app:
// they fit a phone, and their buttons read as words, not as method names.
const templates = import.meta.glob('../pattern/**/*.json', { eager: true, import: 'default' }) as Record<string, any>;

const PHONE_WIDTH = 390;

function collect(node: any, matches: (obj: any) => boolean, out: any[] = []): any[] {
  if (Array.isArray(node)) {
    node.forEach((child) => collect(child, matches, out));
  } else if (node && typeof node === 'object') {
    if (matches(node)) out.push(node);
    Object.values(node).forEach((child) => collect(child, matches, out));
  }
  return out;
}

const examples = Object.entries(templates)
  .map(([path, json]) => ({
    path,
    json,
    guis: collect(json, (obj) => Array.isArray(obj.pages) && Array.isArray(obj.styles)),
  }))
  .filter(({ guis }) => guis.some((gui) => gui.pages.length > 0));

const px = (value: string | undefined): number => (value?.endsWith('px') ? parseFloat(value) : 0);

/** Left plus right padding, in px. */
function sidePadding(style: Record<string, string>): number {
  const sides = (style.padding ?? '').split(/\s+/);
  const right = sides[1] ?? sides[0];
  return px(style['padding-left'] ?? sides[3] ?? right) + px(style['padding-right'] ?? right);
}

/** The px widths a box keeps however narrow its parent is; one inside `min(…, 100%)` gives way. */
function fixedWidths(style: Record<string, string>): number[] {
  return ['width', 'min-width', 'grid-template-columns']
    .map((property) => (style[property] ?? '').replace(/\bmin\([^()]*%\)/g, ''))
    .flatMap((value) => value.match(/[\d.]+px/g) ?? [])
    .map(parseFloat);
}

/** The style a component has on a phone: its class and id rules, `max-width` media rules included. */
function phoneStyle(component: any, styles: any[]): Record<string, string> {
  const names = [`#${component.attributes?.id}`, ...(component.classes ?? []).map((c: any) => c.name ?? c)];
  const rules = styles.filter((rule) => {
    const limit = /max-width:\s*(\d+)px/.exec(rule.mediaText ?? '');
    return (
      (!rule.mediaText || (limit && Number(limit[1]) >= PHONE_WIDTH)) &&
      rule.selectors?.some((selector: any) => names.includes(selector.name ?? selector))
    );
  });
  return Object.assign({}, ...rules.map((rule) => rule.style));
}

function tooWide(component: any, styles: any[], room = PHONE_WIDTH): string[] {
  const style = phoneStyle(component, styles);
  const inside = room - sidePadding(style);
  return [
    ...fixedWidths(style)
      .filter((width) => width > room)
      .map((width) => `#${component.attributes?.id}: ${width}px in ${room}px`),
    ...(Array.isArray(component.components) ? component.components : []).flatMap((child: any) =>
      tooWide(child, styles, inside),
    ),
  ];
}

describe('screens of the example projects', () => {
  it('finds the examples that have screens', () => {
    expect(examples.map(({ path }) => path)).toEqual(
      expect.arrayContaining([
        '../pattern/project/library_full_stack.json',
        '../pattern/project/museum_agent_gui.json',
      ]),
    );
  });

  it.each(examples)('$path has no box that is too wide for a phone', ({ guis }) => {
    const found = guis.flatMap((gui) =>
      gui.pages.flatMap((page: any) => page.frames.flatMap((frame: any) => tooWide(frame.component, gui.styles))),
    );
    expect(found).toEqual([]);
  });

  it.each(examples)('$path has words on its buttons, not method names', ({ json, guis }) => {
    const methods = collect(json, (obj) => Array.isArray(obj.methods)).flatMap((obj) => obj.methods);

    for (const button of collect(guis, (obj) => obj.type === 'action-button')) {
      // The label is stored several times: the editor, the generator and the tracing each read their own.
      const label = button['button-label'];
      const copies = [
        button.content,
        button.attributes['button-label'],
        button.attributes['data-button-label'],
        ...button.components.map((child: any) => child.content),
      ].filter((copy) => copy !== undefined);
      expect(new Set(copies)).toEqual(new Set([label]));
      expect(label).toMatch(/^[A-Z][A-Za-z ]*$/);

      if (button['action-type'] === 'run-method') {
        expect(methods.map((method) => method.id)).toContain(button.method);
      }
    }
  });

  it('Library (Full Stack): the chat names the button by its label', () => {
    const { json, guis } = examples.find(({ path }) => path.endsWith('library_full_stack.json'))!;
    const labels = collect(guis, (obj) => obj.type === 'action-button').map((button) => button['button-label']);
    expect(labels).toEqual(['Decrease Stock', 'Cheapest Book']);
    expect(JSON.stringify(json)).toContain('Click on “Cheapest Book”');
  });
});
