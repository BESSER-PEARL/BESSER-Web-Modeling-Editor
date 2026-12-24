import { vi } from 'vitest';
import grapesjs, { type Component, type Editor, type Page } from 'grapesjs';
import { registerAllComponents } from '../registerAllComponents';
import { buildDefaultScreens, descendants } from '../defaultScreens';
import { setProjectWithClasses, type AssociationSpec, type ClassSpec } from './projectWithClasses';

/** A shop: an order has lines, a customer has orders, and a review links a customer to a product. */
export const SHOP_CLASSES: Record<string, ClassSpec> = {
  PurchaseOrder: { attributes: [['orderDate', 'date'], ['total_price', 'float'], ['status', 'Status']], methods: ['markAsPaid'] },
  OrderItem: { attributes: [['quantity', 'int']] },
  Customer: { attributes: [['name', 'str'], ['email', 'str']] },
  Product: { attributes: [['SKU', 'str'], ['title', 'str']] },
  Review: { attributes: [['rating', 'int']] },
};
export const SHOP_ASSOCIATIONS: AssociationSpec[] = [
  [['OrderItem', 'items', '0..*'], ['PurchaseOrder', 'order', '1'], { type: 'ClassComposition' }],
  [['Customer', 'customer', '1'], ['PurchaseOrder', 'orders', '0..*']],
  [['Customer', 'reviewers', '0..*'], ['Product', 'reviewed', '0..*'], { linkClass: 'Review' }],
];
export const SHOP_ENUMS = { Status: ['OPEN', 'PAID'] };
export const setShop = (more: Record<string, ClassSpec> = {}) =>
  setProjectWithClasses({ ...SHOP_CLASSES, ...more }, SHOP_ASSOCIATIONS, SHOP_ENUMS);

export function headlessEditor(): Editor {
  const editor = grapesjs.init({ headless: true, storageManager: false });
  // A headless editor has no canvas to refresh.
  vi.spyOn(editor, 'refresh').mockImplementation(() => editor);
  registerAllComponents(editor);
  return editor;
}

export async function shopEditor(): Promise<Editor> {
  setShop();
  const editor = headlessEditor();
  await buildDefaultScreens(editor, 'Online Shop');
  return editor;
}

export const pageNames = (editor: Editor): string[] => editor.Pages.getAll().map((page) => page.getName());
export const pageNamed = (editor: Editor, name: string): Page => editor.Pages.getAll().find((page) => page.getName() === name)!;
export const contentOf = (editor: Editor, name: string): Component[] => descendants(pageNamed(editor, name).getMainComponent());
export const ofType = (components: Component[], type: string) => components.filter((component) => component.get('type') === type);
export const withClass = (components: Component[], name: string) => components.filter((component) => component.getClasses().includes(name));
export const textOf = (component: Component): string =>
  descendants(component).filter((child) => child.get('type') === 'textnode').map((child) => child.get('content')).join('');
export const texts = (components: Component[]): string[] => components.map(textOf);
export const menuOf = (editor: Editor, name: string): string[] => texts(withClass(contentOf(editor, name), 'screen-link'));
