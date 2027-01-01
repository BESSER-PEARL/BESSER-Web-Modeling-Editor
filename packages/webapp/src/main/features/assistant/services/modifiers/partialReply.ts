import i18n from '../../../../shared/i18n';

/** What became of one requested change. */
export interface ChangeResult {
  action: string;
  applied: boolean;
  /** Why the change, or a part of an applied one, was left out. */
  skipped?: string;
}

const isBullet = (line: string) => line.startsWith('- ');

/**
 * The agent writes its reply before the diagram takes the changes, one "- " line per change in their
 * order. When some were left out, the reply is told again: what was done, then what was not and why.
 */
export function partialReply(message: string, results: ChangeResult[]): string {
  if (results.every((one) => one.applied && !one.skipped)) return message;

  const lines = message.split('\n');
  const start = lines.findIndex((line, i) =>
    isBullet(line) && !isBullet(lines[i - 1] ?? '') &&
    results.every((_, n) => isBullet(lines[i + n] ?? '')) && !isBullet(lines[i + results.length] ?? ''));
  const texts = results.map((one, i) => (start < 0 ? one.action.replace(/_/g, ' ') : lines[start + i].slice(2)));

  const list = (chosen: (one: ChangeResult) => boolean, line: (text: string, reason: string) => string) =>
    results.flatMap((one, i) => (chosen(one) ? [`- ${line(texts[i], one.skipped ?? '')}`] : []));
  const withReason = (text: string, reason: string) => (reason ? `${text.replace(/\.$/, '')}: ${reason}.` : text);

  const applied = results.filter((one) => one.applied).length;
  const done = list((one) => one.applied && !one.skipped, (text) => text);
  const partly = list((one) => one.applied && !!one.skipped, withReason);
  const left = list((one) => !one.applied, withReason);
  const section = (key: string, items: string[]) => (items.length ? `${i18n.t(`assistant.partial.${key}`)}\n${items.join('\n')}` : '');

  const total = results.length;
  const before = start < 0 ? message : lines.slice(0, start).filter((line) => !line.trim().endsWith(':')).join('\n').trim();
  const after = start < 0 ? '' : lines.slice(start + total).join('\n').trim();
  return [
    before,
    total > 1 ? i18n.t('assistant.partial.count', { applied, total }) : '',
    // Without a line per change, the reply above already says what was asked.
    start < 0 ? '' : section('done', done),
    section('partly', partly),
    section('left', left),
    after,
  ].filter(Boolean).join('\n\n');
}
