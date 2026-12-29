import { useEffect, useMemo, useState } from "react";
import { capacity, estimate, type Fuels, type Report } from "./output.ts";

/** Loads hourly generation and plant fuels while the estimate is on. */
export function useOutput(base: string, on: boolean) {
  const [report, setReport] = useState<Report>(),
    [fuels, setFuels] = useState<Fuels>(),
    [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!on) return;
    let stopped = false,
      timer = 0;
    const read = async (path: string) => {
      const r = await fetch(base + path, {
        signal: AbortSignal.timeout(40000),
      });
      if (!r.ok) throw Error();
      return r.json();
    };
    async function poll() {
      try {
        const [next, plants]: [Report, Fuels] = await Promise.all([
          read("api/output"),
          fuels ?? read("data/plant-fuels.json"),
        ]);
        if (stopped) return;
        if (!next.hours.length || !plants.plants) throw Error();
        setFuels(plants);
        setReport(next);
        setFailed(false);
      } catch {
        if (!stopped) setFailed(true);
      }
      if (!stopped) timer = window.setTimeout(poll, 900000);
    }
    void poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [base, on]);
  const totals = useMemo(
    () => fuels && report && capacity(fuels, report),
    [fuels, report],
  );
  return {
    failed: failed && !report,
    hours: report?.hours,
    at: (hour: number) =>
      report && fuels && totals
        ? estimate(fuels, totals, report, hour)
        : undefined,
  };
}

/** The present time, kept to the minute while it is needed. */
export function useClock(on: boolean) {
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    if (!on) return;
    tick(Date.now());
    const timer = window.setInterval(() => tick(Date.now()), 60000);
    return () => clearInterval(timer);
  }, [on]);
  return now;
}
