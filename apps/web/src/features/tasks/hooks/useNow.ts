import { useEffect, useState } from 'react';

/** Renders again every minute, so times such as `5m ago` keep up while nothing else changes. */
export function useNow(every = 60_000) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
    }, every);
    return () => {
      clearInterval(timer);
    };
  }, [every]);
  return now;
}
