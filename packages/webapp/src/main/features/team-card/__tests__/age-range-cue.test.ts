import { describe, expect, it } from 'vitest';
import { resolveUserModelChipIcon } from '../../../../../../editor/src/main/packages/user-modeling/attribute-palette-config';

const icon = '<svg width="48" height="48" viewBox="0 0 24 24"><path d="M1 1"/></svg>';
const resolve = (attributeNames: string[]) => resolveUserModelChipIcon({ className: 'Age_Range', fallbackIcon: icon, attributeNames });

describe('Age Range canvas value cue', () => {
  it('displays both entered bounds regardless of their order', () => {
    expect(resolve(['maximum = 36', 'minimum = 25'])).toContain('25–36</text>');
  });
  it('shows a single bound without inventing the other', () => {
    expect(resolve(['minimum = 25', 'maximum = '])).toContain('≥ 25</text>');
    expect(resolve(['minimum = ', 'maximum = 36'])).toContain('≤ 36</text>');
    expect(resolve(['minimum = ', 'maximum = '])).toBeNull();
  });
  it('escapes entered values in the SVG', () => {
    expect(resolve(['minimum = <25'])).toContain('&lt;25');
  });
});

describe('Gender Distribution canvas value cue', () => {
  const gender = (attributeNames: string[]) => resolveUserModelChipIcon({ className: 'Gender_Distribution', fallbackIcon: icon, attributeNames });
  it('displays a free-form gender and its count', () => {
    expect(gender(['gender = Male', 'count = 20'])).toContain('Male #20</text>');
    expect(gender(['gender = Non-binary', 'count = 0'])).toContain('Non-binary #0</text>');
    expect(gender(['gender = Female', 'count = '])).toContain('Female</text>');
  });
  it('preserves the cue for older percentage-based cards', () => {
    expect(gender(['femalePercentage = 40', 'malePercentage = 60'])).toContain('F: 40% / M: 60%');
  });
});
