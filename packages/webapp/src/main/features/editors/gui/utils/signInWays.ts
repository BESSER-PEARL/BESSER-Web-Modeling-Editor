import { isOn } from './traitValues';

/** The ways to sign in that a sign-in box can offer, in the order it shows them. */
export const SIGN_IN_WAYS = ['google', 'microsoft', 'password'] as const;
export type SignInWay = (typeof SIGN_IN_WAYS)[number];

/** The names of the services, the same in every language. */
export const PROVIDER_NAMES = { google: 'Google', microsoft: 'Microsoft' };

/** The ways a sign-in box offers. User name with password is one of them unless it is switched off for another way. */
export function signInWays(attributes: Record<string, unknown>): SignInWay[] {
  const listed = String(attributes['data-providers'] ?? '').toLowerCase().split(',').map((name) => name.trim());
  const providers = SIGN_IN_WAYS.filter((way) => way !== 'password' && listed.includes(way));
  return isOn(attributes['data-password'], true) || !providers.length ? [...providers, 'password'] : providers;
}

/** The attributes that store them, as the code generator reads them. */
export const signInAttributes = (ways: SignInWay[]): Record<string, string> => ({
  'data-providers': SIGN_IN_WAYS.filter((way) => way !== 'password' && ways.includes(way)).join(','),
  'data-password': String(ways.includes('password')),
});
