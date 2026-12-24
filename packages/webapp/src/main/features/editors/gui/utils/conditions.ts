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

const NAMED = /(?:^|[([,;&|]|\b(?:and|or|not)\b)\s*([\p{L}_][\p{L}\p{N}_.]*)\s*(?:[=<>!~:]|(?:not\s+in|in|contains)\b)/giu;

/** The attributes a filter names, also in a text that rows cannot show: "(price > 10) and (paid = true)". */
export const namedFields = (filter: unknown): string[] =>
  parseConditions(filter)?.map(({ field }) => field)
  ?? [...String(filter).replace(/'[^']*'|"[^"]*"/g, '').matchAll(NAMED)].map(([, field]) => field);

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
