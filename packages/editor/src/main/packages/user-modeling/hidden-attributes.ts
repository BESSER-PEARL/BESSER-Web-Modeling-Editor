/**
 * Attributes hidden from the user-profile MODELING ENVIRONMENT.
 *
 * The user metamodel can represent any kind of user information. Some of it is
 * design-level (a modelable segment or trait: gender, religion, language level,
 * disability aspects, ...) while some is runtime / individual-specific (first
 * name, address, a specific institution name, ...). The latter only confuses
 * users when it shows up in the editor, so we omit it here.
 *
 * IMPORTANT: this is an EDITOR-ONLY concrete-syntax filter. The B-UML metamodel,
 * object instances, JSON schema, and downstream generators are UNCHANGED — these
 * attributes still exist in the metamodel and the backend; they are simply not
 * offered in the palette or the User Profile form. Removing an entry here makes
 * the attribute reappear with no other code change.
 *
 * Keyed by `${DeclaringClassName}.${attributeName}`.
 */
export const HIDDEN_USER_MODEL_ATTRIBUTES: ReadonlySet<string> = new Set<string>([
  // Personal_Information — runtime PII that identifies an individual.
  // (nationality_iso3166 kept: it can drive design-level behaviour, not just PII.)
  'Personal_Information.firstName',
  'Personal_Information.lastName',
  'Personal_Information.address',
  // Education — names a specific institution / degree, not a design-level category.
  'Education.providedBy',
  'Education.degreeName',
  // Goal — only the description is modeled; `name` and `deadline` are filled with
  // defaults (goal_N / 2100) when the model is sent to the backend.
  'Goal.name',
  'Goal.deadline',
  // Earlier Team Card prototypes stored characteristics as lists on the root.
  // Keep old values in saved models/exports, but use connected elements for editing.
  ...['Group', 'Organization'].flatMap((name) => [
    'startingAgeRange', 'endingAgeRange', 'locations', 'workplaceType', 'ethnicities',
    'genders', 'disabilities', 'sexualOrientations', 'religiousBeliefs', 'countries',
    'educationalLevels', 'socioeconomicStatuses', 'skillLevels', 'languages', 'averageTenure',
  ].map((attribute) => `${name}.${attribute}`)),
  ...['age', 'location', 'workplaceType', 'ethnicity', 'gender', 'disabilities',
    'sexualOrientation', 'religion', 'countries', 'educationalLevels',
    'socioeconomicStatus', 'skillLevels', 'languages', 'tenure',
  ].map((attribute) => `Participant.${attribute}`),
]);

/** True when an attribute should be hidden from the modeling environment. */
export const isHiddenUserModelAttribute = (
  className: string | undefined,
  attributeName: string | undefined,
): boolean => {
  if (!className || !attributeName) return false;
  return HIDDEN_USER_MODEL_ATTRIBUTES.has(`${className}.${attributeName}`);
};
