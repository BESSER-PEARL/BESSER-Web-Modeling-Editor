/**
 * The filter text of a table, chart series or metric card, as conditions a person can edit in rows.
 * The generated app reads the text with `parseFilterExpression` (BESSER, templates/.../runtime/bindingData.ts).
 */
export const OPERATORS = ['=', '!=', '>', '>=', '<', '<=', 'contains'] as const;
export type Operator = (typeof OPERATORS)[number];

export interface Condition {
  /** The attribute as a record names it: "status", "customer.full_name". */
  field: string;
  op: Operator;
  value: string;
}

const CONDITION =
  /\s*([^\s=<>!~:'"()[\],;&]+)\s*(?:(==|=|!=|>=|<=|>|<|~=|~|:)\s*|\s(contains)\s+)(?:'([^']*)'|"([^"]*)"|([^\s'"()[\],;&][^'"()[\],;&=<>]*?))\s*(?:$|&&|[,;]|\band(?:\s|$))/iy;

const toOperator = (text: string): Operator | undefined => {
  const op = text.trim().toLowerCase();
  if (op === '==' || op === ':') return '=';
  if (op === '~' || op === '~=') return 'contains';
  return OPERATORS.find((known) => known === op);
};

function fromJson(text: string): Condition[] | null {
  try {
    const parsed = JSON.parse(text);
    const conditions = (Array.isArray(parsed) ? parsed : [parsed]).map((entry) => ({
      field: entry?.field,
      op: toOperator(String(entry?.op ?? entry?.operator ?? '=')),
      value: entry?.value,
    }));
    const readable = conditions.every(
      ({ field, op, value }) => typeof field === 'string' && op && ['string', 'number', 'boolean'].includes(typeof value),
    );
    return readable ? conditions.map((condition) => ({ ...condition, value: String(condition.value) }) as Condition) : null;
  } catch {
    return null;
  }
}

/** The conditions a filter text joins with "and"; null when it says something rows cannot show. */
export function parseConditions(text: unknown): Condition[] | null {
  if (typeof text !== 'string' || !text.trim()) return [];
  const filter = text.trim();
  if (/^[[{]/.test(filter)) return fromJson(filter);
  const conditions: Condition[] = [];
  CONDITION.lastIndex = 0;
  while (CONDITION.lastIndex < filter.length) {
    const match = CONDITION.exec(filter);
    if (!match) return null;
    const [, field, symbol, word, single, double, plain] = match;
    // A bare null is "has no value", and "a or b" is no value either.
    if (plain !== undefined && /^null$|\bor\b/i.test(plain)) return null;
    conditions.push({ field, op: toOperator(symbol ?? word)!, value: single ?? double ?? plain });
  }
  return conditions;
}

const quote = (value: string): string => (value.includes("'") ? `"${value}"` : `'${value}'`);

/** The filter text of these conditions: text is quoted, since a comma or "and" would end the value. */
export function formatConditions(conditions: Condition[]): string {
  if (conditions.some(({ value }) => value.includes("'") && value.includes('"'))) return JSON.stringify(conditions);
  return conditions
    .map(({ field, op, value }) => {
      const plain = op !== 'contains' && /^(-?(0|[1-9]\d*)(\.\d+)?|true|false)$/.test(value);
      return `${field} ${op} ${plain ? value : quote(value)}`;
    })
    .join(' and ');
}

const TOKEN = /'[^']*'|"[^"]*"|[\p{L}_][\p{L}\p{N}_.]*|\s+|&&|\|\||[=<>!~:]+|[^\s'"\p{L}_]/gu;
const OPERATOR = /^\s*([=<>!~:]+|(?:not\s+in|in|contains)(?![\p{L}\p{N}_]))/iu;

/**
 * A filter with other names of its fields and of the values they are compared with. Works on every text the generated app
 * reads, "(a = 1) or b in (2, 3)" too, and leaves one that keeps its names as it was written. "Has no value", as null or
 * as an empty text, is no value.
 */
export function mapConditions(
  filter: unknown, field: (name: string) => string, value: (field: string, value: string) => string,
): unknown {
  const conditions = parseConditions(filter);
  if (conditions) {
    const mapped = conditions.map((one) => ({
      ...one, field: field(one.field), value: one.op === 'contains' || !one.value ? one.value : value(one.field, one.value),
    }));
    return JSON.stringify(mapped) === JSON.stringify(conditions) ? filter : formatConditions(mapped);
  }
  const text = String(filter);
  if (/^\s*[[{]/.test(text)) return filter;
  // The condition being read: its field, and whether its values are a list in parentheses or brackets
  let open: { field: string; op: string; inList: boolean } | undefined;
  return text.replace(TOKEN, (token, at: number) => {
    if (/^(and|or|&&?|\|\||;)$/i.test(token) || (token === ',' && !open?.inList)) open = undefined;
    else if (!open && /^[\p{L}_]/u.test(token)) {
      const op = OPERATOR.exec(text.slice(at + token.length))?.[1].toLowerCase();
      if (!op || /^not$/i.test(token)) return token;
      open = { field: token, op, inList: false };
      return field(token);
    } else if (open && /^[([]$/.test(token)) open.inList = true;
    else if (open?.inList && /^[)\]]$/.test(token)) open = undefined;
    else if (open && !/^(contains|~=?)$/.test(open.op) && !/^(not|in|null|''|"")$/i.test(token)) {
      const quoted = /^['"]/.test(token);
      if (quoted) {
        const [before, after] = [token.slice(1, -1), value(open.field, token.slice(1, -1))];
        return before === after ? token : quote(after);
      }
      if (/^[\p{L}_]/u.test(token)) return value(open.field, token);
    }
    return token;
  });
}

/** The attributes a filter names. */
export function namedFields(filter: unknown): string[] {
  const names: string[] = [];
  mapConditions(filter, (name) => { names.push(name); return name; }, (_, value) => value);
  return names;
}
