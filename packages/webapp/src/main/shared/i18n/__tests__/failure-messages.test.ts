import { describe, expect, it } from 'vitest';

import lb from '../../../../../../i18n/lb/webapp.json';
import de from '../../../../../../i18n/de/webapp.json';

/** What a failed generation or deployment can say. One action, so one form of address. */
const messages = ({ errors, generation }: typeof de | typeof lb): string[] => [
  ...Object.values(errors.request),
  errors.network.unreachable,
  ...Object.values(errors.aiRequest),
  ...Object.values(generation.toasts),
  ...Object.values(generation.dockerCompose),
];

/** Whole words, also those that start with an umlaut. */
const word = (words: string) => new RegExp(`(?<!\\p{L})(${words})(?!\\p{L})`, 'iu');

describe('failure messages address the user in one form', () => {
  it('de: "Sie", as most of the editor does', () => {
    const informal = word('du|dich|dir|dein\\p{L}*|öffne|versuche|prüfe|melde|warte|verwende|kürze|bitte den');
    expect(messages(de).filter((text) => informal.test(text))).toEqual([]);
  });

  it('lb: "Dir", as most of the editor does', () => {
    const informal = word('du|dech|däi|däin|deng\\p{L}*|maach|probéier|kontrolléier|mell|benotz|logg|fro|kierz');
    expect(messages(lb).filter((text) => informal.test(text))).toEqual([]);
  });
});
