import { useEffect, useState } from 'react';

/** The chart library, loaded with the first chart. */
export function useRecharts(): typeof import('recharts') | null {
  const [recharts, setRecharts] = useState<typeof import('recharts') | null>(null);
  useEffect(() => {
    let cancelled = false;
    import('recharts').then((mod) => {
      if (!cancelled) setRecharts(mod);
    });
    return () => { cancelled = true; };
  }, []);
  return recharts;
}
