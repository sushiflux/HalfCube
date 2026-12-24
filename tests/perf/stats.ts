// Median and range of repeated measurements, and the table they are printed as.
export interface Spread {
  n: number;
  median: number;
  min: number;
  max: number;
}

export function spread(values: readonly number[]): Spread {
  const v = [...values].sort((a, b) => a - b);
  const half = v.length >> 1;
  const median = v.length === 0 ? Number.NaN : v.length % 2 === 1 ? v[half]! : (v[half - 1]! + v[half]!) / 2;
  return { n: v.length, median, min: v[0] ?? Number.NaN, max: v[v.length - 1] ?? Number.NaN };
}

const round = (x: number): string => (Math.abs(x) >= 100 ? x.toFixed(0) : x.toFixed(1));

export function table(rows: Record<string, readonly number[]>): string {
  return Object.entries(rows)
    .map(([name, values]) => {
      const s = spread(values);
      return `${name.padEnd(44)} median ${round(s.median).padStart(8)}   range ${round(s.min)} .. ${round(s.max)}   (n=${s.n})`;
    })
    .join("\n");
}
