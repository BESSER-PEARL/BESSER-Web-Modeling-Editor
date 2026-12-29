import { toast } from 'react-toastify';
import i18n from '../i18n';
import { REDACTED_SECRET } from './redactedSecrets';

/** The parts of an export that hold an agent's settings: here a value is a secret by the name of its field. */
const AGENT_PARTS = new Set(['AgentDiagram', 'agentConfigurations', 'agentBaseModels']);
const YAML_FIELDS = new Set(['configYaml', 'agentConfigCustomYaml']);

/** `openai_api_key`, `personal_token`, `dbPassword`, but not `max_tokens`: the name ends with the word. */
const SECRET_NAME =
  /(?:^|[_.-])(?:api[_-]?key|token|secret(?:[_-]?key)?|password|passwd|pwd|passphrase|private[_-]?key|access[_-]?key|authorization)$/i;
const isSecretName = (name: string): boolean => SECRET_NAME.test(name.replace(/([a-z0-9])([A-Z])/g, '$1_$2'));

/** What stands where a secret goes and is none: the form's `YOUR-API-KEY`, a `${VARIABLE}`, `{name}` or `%s` in code. */
const isPlaceholder = (value: string): boolean =>
  /^(?:|YOUR-[A-Z-]+|\$?\{+[^{}]*\}+|%(?:\(\w+\))?s|[Nn]ull|[Nn]one|~)$/.test(value) || value === REDACTED_SECRET;

/** Keys that are recognized wherever they stand, such as in code or in the chat: those of the services an agent uses. */
const KNOWN_KEY = new RegExp(
  '(?<![\\w+/-])(?:sk-(?=[\\w-]*\\d)[\\w-]{16,}|gh[oprsu]_[A-Za-z0-9]{20,}|github_pat_\\w{20,}|glpat-[\\w-]{20,}|hf_[A-Za-z0-9]{30,}' +
    '|gsk_\\w{20,}|r8_\\w{30,}|xai-\\w{20,}|AIza[\\w-]{35}|AKIA[0-9A-Z]{16}|xox[abprs]-[\\w-]{10,}|\\d{8,10}:AA[\\w-]{33})',
  'g',
);
/** The password of `postgresql://user:password@host`. */
const URL_PASSWORD = /(:\/\/[^\s:/?#@'"]*:)([^\s/@'"]+)(?=@)/g;

/** `name: value` at the start of a YAML line, also in a list and commented out. */
const YAML_LINE = /^([\s#]*(?:-\s+)*)(["']?)([\w.-]+)\2(\s*:)(?:\s+([^]*))?$/;
/** A quoted value alone, or with what closes or continues a `{...}` around it. */
const QUOTED_VALUE = /^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*')([\s,}\]]*(?:#.*)?)$/;
/** `name: value` inside `{...}`. An unquoted value goes on after a comma or brace that nothing follows as it should. */
const INLINE_ENTRY = new RegExp(
  `([{,]\\s*(["']?)([\\w.-]+)\\2\\s*:\\s*)("(?:[^"\\\\]|\\\\.)*"|'(?:[^']|'')*'` +
    `|[^\\s"'{[,}](?:[^,}\\n]|,(?!\\s|$|["'][\\w.-]+["']\\s*:|[\\w.-]+\\s*:\\s)|\\}(?![\\s,}\\]]|$))*)`,
  'g',
);

const unquoted = (value: string): string => value.trim().replace(/^(["'])(.*)\1$/, '$2');
const indentOf = (line: string): number => line.length - line.trimStart().length;

/** A YAML text with its secrets replaced line by line, so that comments, order and an unfinished text stay. */
function redactYaml(text: string): string {
  const lines: string[] = [];
  // Set after a secret: the deeper lines below it (`key: |`, or a value on the next line) are part of it.
  let deeperThan: number | null = null;
  let isValueBelow = false;
  for (const line of text.split('\n')) {
    if (deeperThan !== null && line.trim()) {
      const isBelow = indentOf(line) > deeperThan;
      if (isBelow && !isValueBelow) continue;
      if (isBelow && !YAML_LINE.test(line) && !/^\s*(?:-\s|#)/.test(line) && !isPlaceholder(unquoted(line))) {
        lines.push(`${line.slice(0, indentOf(line))}'${REDACTED_SECRET}'`);
        isValueBelow = false;
        continue;
      }
      deeperThan = null;
    }
    const [, prefix, quote, name, colon, value = ''] = YAML_LINE.exec(line) ?? [];
    if (name === undefined || !isSecretName(name) || /^[{[]/.test(value)) {
      lines.push(
        line.replace(INLINE_ENTRY, (entry, start: string, _quote: string, key: string, inline: string) =>
          isSecretName(key) && !isPlaceholder(unquoted(inline)) ? `${start}'${REDACTED_SECRET}'` : entry,
        ),
      );
      continue;
    }
    const [, quoted, rest = ''] = QUOTED_VALUE.exec(value) ?? [];
    if (value.trim() && isPlaceholder(unquoted(quoted ?? value))) {
      lines.push(line);
      continue;
    }
    deeperThan = prefix.includes('#') ? null : prefix.length;
    isValueBelow = !value.trim() || value.startsWith('#');
    lines.push(isValueBelow ? line : `${prefix}${quote}${name}${quote}${colon} '${REDACTED_SECRET}'${rest}`);
  }
  return lines.join('\n');
}

function redact(value: unknown, name: string, isAgent: boolean): unknown {
  if (typeof value === 'string') {
    if (isAgent && isSecretName(name)) return isPlaceholder(value.trim()) ? value : REDACTED_SECRET;
    const text = (isAgent && YAML_FIELDS.has(name) ? redactYaml(value) : value).replace(KNOWN_KEY, REDACTED_SECRET);
    if (!isAgent) return text;
    return text.replace(URL_PASSWORD, (all, start: string, password: string) =>
      isPlaceholder(password) ? all : `${start}${REDACTED_SECRET}`,
    );
  }
  if (Array.isArray(value)) return value.map((item) => redact(item, name, isAgent));
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, redact(item, key, isAgent || AGENT_PARTS.has(key))]),
    );
  }
  return value;
}

/**
 * A copy of `data`, which goes into a file for others, with the agents' keys, tokens and passwords as `[REDACTED]`:
 * the mark BESSER writes in a repository's model file. Says so when there were any. The project itself keeps them.
 * `isAgent`: `data` is an agent diagram or its model, not a project.
 */
export function withoutSecrets<T>(data: T, isAgent = false): T {
  const safe = redact(data, '', isAgent) as T;
  if (JSON.stringify(safe) !== JSON.stringify(data)) {
    toast.info(i18n.t('export.toasts.secretsLeftOut', { mark: REDACTED_SECRET }), { toastId: 'export-secrets', autoClose: 12_000 });
  }
  return safe;
}
