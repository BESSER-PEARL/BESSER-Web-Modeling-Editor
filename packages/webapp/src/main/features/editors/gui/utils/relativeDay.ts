/**
 * The value of a date condition that moves with the calendar: "today", "today-7" (a week ago), "today+30".
 * The generated app turns it into the day it stands for when it filters (BESSER, runtime/bindingData.ts `resolveDay`).
 */
const RELATIVE_DAY = /^today(?:\s*([+-])\s*(\d+))?$/i;

/** The days from today that a value names: 0 for "today", -7 for "today-7"; undefined for a date or anything else. */
export function daysFromToday(value: string): number | undefined {
  const named = RELATIVE_DAY.exec(value.trim());
  return named ? Number(`${named[1] ?? '+'}${named[2] ?? 0}`) : undefined;
}

/** The value for a day so many days from today. */
export const relativeDay = (days: number): string =>
  (days === 0 ? 'today' : `today${days > 0 ? '+' : '-'}${Math.abs(Math.trunc(days))}`);
