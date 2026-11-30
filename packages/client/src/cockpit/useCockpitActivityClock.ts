import { useEffect, useState } from "react";

export function useCockpitActivityClock(
  nextChange: (now: number) => number | undefined,
): number {
  const [now, setNow] = useState(() => Date.now());
  const deadline = nextChange(now);
  useEffect(() => {
    if (deadline === undefined) return;
    const delay = Math.min(
      2_147_483_647,
      Math.max(1, deadline - Math.max(now, Date.now())),
    );
    const timer = setTimeout(() => setNow(Date.now()), delay);
    return () => clearTimeout(timer);
  }, [deadline, now]);
  return now;
}
