import { describe, expect, it } from 'vitest';
import { appDisplayName, labelInSentence, NEUTRAL_APP_NAME, pluralize, readableLabel } from '../utils/displayNames';

describe('appDisplayName', () => {
  it('is the project name, with the underscores the project form stores shown as spaces', () => {
    expect(appDisplayName('Online_Shop', 'Orders')).toBe('Online Shop');
    expect(appDisplayName('  Médiathèque__de Metz ')).toBe('Médiathèque de Metz');
  });

  it('is the class diagram title when nobody named the project', () => {
    expect(appDisplayName('New_Project', 'Library')).toBe('Library');
    expect(appDisplayName('', 'Library')).toBe('Library');
    expect(appDisplayName(undefined, 'Library')).toBe('Library');
  });

  it('is neutral when both names are the editor defaults or missing', () => {
    for (const [project, title] of [['New_Project', 'Class Diagram'], ['new project', 'Class Diagram 2'], ['  ', ''], [undefined, undefined]]) {
      expect(appDisplayName(project, title)).toBe(NEUTRAL_APP_NAME);
    }
    expect(NEUTRAL_APP_NAME).not.toMatch(/besser/i);
  });
});

describe('readableLabel', () => {
  it.each([
    ['orderDate', 'Order date'],
    ['OrderItem', 'Order item'],
    ['unit_price', 'Unit price'],
    ['send-receipt', 'Send receipt'],
    ['customerID', 'Customer ID'],
    ['PCMember', 'PC member'],
    ['SKU', 'SKU'],
    ['address2Line', 'Address2 line'],
    ['étéPrévu', 'Été prévu'],
    ['Purchase Order', 'Purchase Order'],
    ['name', 'Name'],
    ['', ''],
  ])('%s -> %s', (name, label) => {
    expect(readableLabel(name)).toBe(label);
  });
});

describe('labelInSentence', () => {
  it('lowers a word but not an acronym', () => {
    expect(labelInSentence('Order item')).toBe('order item');
    expect(labelInSentence('SKU')).toBe('SKU');
    expect(labelInSentence('PC member')).toBe('PC member');
  });
});

describe('pluralize', () => {
  it.each([
    ['Category', 'Categories'], ['Status', 'Statuses'], ['Settings', 'Settings'], ['Equipment', 'Equipment'],
    ['SportsEquipment', 'SportsEquipment'], ['SalesPerson', 'SalesPeople'], ['Child', 'Children'],
  ])('%s -> %s', (name, plural) => expect(pluralize(name)).toBe(plural));
});
