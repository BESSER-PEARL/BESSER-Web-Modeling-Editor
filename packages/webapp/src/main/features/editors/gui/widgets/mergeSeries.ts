import type { DrawnSeries } from '../utils/chartBinding';

/** One row per label with the value of every series, as `value0`, `value1`, ...: two series can have one name. */
export function mergeSeries(series: DrawnSeries[], missing: number | null) {
  const labels = [...new Set(series.flatMap(({ data }) => data.map(({ name }) => name)))];
  const rows = labels.map((name) => ({
    name,
    ...Object.fromEntries(series.map(({ data }, index) => [`value${index}`, data.find((row) => row.name === name)?.value ?? missing])),
  }));
  return { rows, labels };
}
