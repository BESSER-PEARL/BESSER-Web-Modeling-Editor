/**
 * What the user can choose for a generator. The backend declares it once per option (BESSER
 * `besser/generators/registry.py`) and the generate dialog shows whatever it declares, so a new option needs nothing
 * here; its translation is optional (`generation.options.fields.<name>`; the English text is the backend's).
 */
import { listGeneratorOptions, type GeneratorOption } from '../../shared/api/generation';
import { getActiveDiagram, type BesserProject } from '../../shared/types/project';
import { validateJavaPackageName } from '../../shared/utils/validation';
import { isPlainOrAbstractClassNode } from '../../shared/utils/classNodes';

export type { GeneratorOption };
export type OptionValue = GeneratorOption['default'];
export type OptionValues = Record<string, OptionValue>;

let declared: Promise<Map<string, GeneratorOption[]>> | null = null;

/**
 * The options the backend declares for `generator`; none when it cannot say so (not reachable, an older version):
 * the generation then runs with the defaults, or reports what is wrong itself.
 */
export async function optionsOf(generator: string): Promise<GeneratorOption[]> {
  declared ??= listGeneratorOptions().then(
    ({ generators }) => new Map(generators.map(({ id, options }) => [id, options])),
  );
  try {
    return (await declared).get(generator) ?? [];
  } catch (error) {
    declared = null;
    console.warn('The options of the generators could not be loaded.', error);
    return [];
  }
}

// ─── Names taken from the project ───────────────────────────────────────────

const toIdentifier = (value: string, fallback: string): string => {
  const normalized = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!normalized) return fallback;
  return /^[0-9]/.test(normalized) ? `p_${normalized}` : normalized;
};

/** A title as a PascalCase Java class name: the Spring generator writes `<AppName>.java`. */
const toJavaClassName = (value: string, fallback: string): string => {
  const pascal = (value.match(/[A-Za-z0-9]+/g) ?? [])
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');
  if (!pascal) return fallback;
  return /^[0-9]/.test(pascal) ? `App${pascal}` : pascal;
};

const toPackageSegment = (value: string, fallback: string): string => {
  const normalized = value.toLowerCase().replace(/[^a-z0-9]+/g, '');
  if (!normalized) return fallback;
  return /^[0-9]/.test(normalized) ? `p${normalized}` : normalized;
};

const SPRING_PACKAGE = 'com.example';

/** The defaults a project gives instead of the generator's own: its name, and the title of the diagram. */
export function projectDefaults(generator: string, project: BesserProject, diagramTitle: string | undefined): OptionValues {
  const projectName = toIdentifier(project.name || '', 'besser_project');
  if (generator === 'django') {
    const appName = toIdentifier(diagramTitle || '', 'core_app');
    return { project_name: projectName, app_name: appName === projectName ? `${appName}_app` : appName };
  }
  if (generator === 'spring') {
    const packageName = `${SPRING_PACKAGE}.${toPackageSegment(project.name || '', 'app')}`;
    return {
      // Not an option: the record in the download names the project.
      project_name: projectName,
      app_name: toJavaClassName(diagramTitle || project.name || '', 'Application'),
      // A project named "package" gives a reserved word
      package_name: validateJavaPackageName(packageName) ? SPRING_PACKAGE : packageName,
    };
  }
  return {};
}

// ─── Values ─────────────────────────────────────────────────────────────────

const same = (a: OptionValue, b: OptionValue): boolean => JSON.stringify(a) === JSON.stringify(b);

const defaultOf = (option: GeneratorOption, defaults: OptionValues): OptionValue => defaults[option.name] ?? option.default;

const isGone = (option: GeneratorOption, value: unknown, classNames: string[]): boolean =>
  option.names === 'class' && typeof value === 'string' && !classNames.includes(value);

/** What the dialog opens with: what the project keeps, but a class that is gone from the model; else the defaults. */
export function initialValues(
  options: GeneratorOption[], defaults: OptionValues, kept: Record<string, unknown> = {}, classNames: string[] = [],
): OptionValues {
  return Object.fromEntries(options.map((option) => {
    const value = kept[option.name] as OptionValue | undefined;
    return [option.name, value === undefined || isGone(option, value, classNames) ? defaultOf(option, defaults) : value];
  }));
}

/**
 * The values the user chose, which the project keeps: an emptied text is the default, or "none" where that is a choice.
 * A value equal to the default is kept only for an option in `changed` (the ones the user set in the dialog, now or
 * before): "off" chosen on purpose is not the same as nothing chosen, where a Spec-Driven run decides for itself.
 */
export function chosenValues(
  options: GeneratorOption[], defaults: OptionValues, values: OptionValues, changed: ReadonlySet<string> = new Set(),
): OptionValues {
  const chosen: OptionValues = {};
  for (const option of options) {
    const given = values[option.name];
    const value = typeof given === 'string' ? given.trim() || null : given ?? null;
    if (value === null && !option.optional) continue;
    if (same(value, defaultOf(option, defaults)) && !changed.has(option.name)) continue;
    chosen[option.name] = value;
  }
  return chosen;
}

/** The options the project keeps a value for that the dialog opened with: not one whose class is gone from the model. */
export function keptNames(
  options: GeneratorOption[], defaults: OptionValues, kept: Record<string, unknown> = {}, classNames: string[] = [],
): string[] {
  const opened = initialValues(options, defaults, kept, classNames);
  return options.map((option) => option.name)
    .filter((name) => name in kept && same(opened[name], kept[name] as OptionValue));
}

/** The `config` of a request: the project's own defaults and what the user chose, or undefined for neither. */
export function requestConfig(defaults: OptionValues, chosen: Record<string, unknown> = {}): Record<string, unknown> | undefined {
  const config = { ...defaults, ...chosen };
  return Object.keys(config).length > 0 ? config : undefined;
}

/** What the project keeps, but a class that is gone from the model. */
export function withoutGoneClasses(
  options: GeneratorOption[], kept: Record<string, unknown>, classNames: string[],
): Record<string, unknown> {
  return Object.fromEntries(Object.entries(kept).filter(
    ([name, value]) => !options.some((option) => option.name === name && isGone(option, value, classNames)),
  ));
}

/** Asks for `value` or for the default; "default" alone can be about the model ("the default status is open"). */
const asksFor = (value: string): RegExp => new RegExp(
  `\\b${value}(?![a-z])|\\bdefaults\\b|\\bdefault (database|dialect|dbms|mode|settings|options)\\b|^\\W*(use )?(the )?default\\W*$`, 'im',
);

/**
 * What the assistant may send for an option the user said nothing about (`usual`; for a name also the project's own),
 * and how the messages read that do ask for it. Anything else it sends is what the user said.
 */
const SENT_UNASKED: Record<string, { usual: OptionValue; asked: RegExp }> = {
  project_name: { usual: 'besser_project', asked: /\bproject([_\s]?name)?\s*[:=]/i },
  app_name: { usual: 'core_app', asked: /\bapp([_\s]?name)?\s*[:=]/i },
  containerization: { usual: true, asked: /docker|containeri[sz]|\b(in|as) (a )?containers?\b/i },
  sql_dialect: { usual: 'sqlite', asked: asksFor('sqlite') },
  dbms: { usual: 'sqlite', asked: asksFor('sqlite') },
  mode: { usual: 'regular', asked: asksFor('regular') },
};

/** The assistant's other name for an option. */
const SENT_AS: Record<string, string> = { sql_dialect: 'dialect' };

/** The assistant writes "my__shop" where the editor writes "my_shop". */
const plain = (value: unknown): unknown => typeof value === 'string' ? value.replace(/_+/g, '_') : value;

/** The `config` of a generation asked for in the chat: a kept value stays unless the user names another in `message`. */
export function chatConfig(
  defaults: OptionValues, kept: Record<string, unknown>, sent: Record<string, unknown>, message: string,
): Record<string, unknown> {
  const config: Record<string, unknown> = { ...defaults, ...sent };
  for (const [name, value] of Object.entries(kept)) {
    const key = name in sent ? name : SENT_AS[name] ?? name;
    if (key in sent) {
      const rule = SENT_UNASKED[name];
      const given = plain(sent[key]);
      const isUnasked = rule && (given === rule.usual || given === plain(defaults[name])) && !rule.asked.test(message);
      if (!isUnasked) continue;
      delete config[key];
    }
    config[name] = value;
  }
  return config;
}

/** The classes an option can name (`names: "class"`): those of the class diagram that is generated from. */
export function classNamesOf(project: BesserProject | null | undefined): string[] {
  const nodes = (project && (getActiveDiagram(project, 'ClassDiagram')?.model as { nodes?: any[] } | undefined)?.nodes) || [];
  return nodes.filter(isPlainOrAbstractClassNode).map((node) => String(node.data?.name ?? '')).filter(Boolean);
}
