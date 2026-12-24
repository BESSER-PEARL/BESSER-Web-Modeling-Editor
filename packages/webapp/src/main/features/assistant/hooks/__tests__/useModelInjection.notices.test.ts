import { describe, expect, it } from 'vitest';

import { describeCollateralRemoval } from '../useModelInjection';

// A collateral modification used to reach only the console while the
// agent's summary still read as full success.
describe('model-injection notices', () => {
  it('names classes removed without being asked', () => {
    expect(describeCollateralRemoval(['Book', 'Author'])).toContain('removed Book, Author');
  });
});
