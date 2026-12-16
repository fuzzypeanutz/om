import { useCallback, useEffect, useState } from 'react';
import type { IspOutagesSnapshot } from '../types/infrastructure';

const STATIC_ISP_DATA_URL = '/data/isp_outages.json';
const POLL_INTERVAL_MS = 60_000;

const INITIAL_ISP_SNAPSHOT: IspOutagesSnapshot = {
  updatedAt: null,
  pinnedIsps: [],
  regionalAlerts: [],
};

/**
 * Strictly read-only hook that polls static /data/isp_outages.json every 60 seconds.
 * Never calls Georgia Tech IODA or Cloudflare Radar directly from the browser.
 */
export function useIspOutages() {
  const [data, setData] = useState<IspOutagesSnapshot>(INITIAL_ISP_SNAPSHOT);
  const [hydrated, setHydrated] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshIsps = useCallback(async () => {
    try {
      const res = await fetch(STATIC_ISP_DATA_URL, { cache: 'no-store' });
      if (!res.ok) {
        setError(`Snapshot unavailable (HTTP ${res.status})`);
        return null;
      }
      const json = (await res.json()) as Partial<IspOutagesSnapshot>;
      const normalized: IspOutagesSnapshot = {
        updatedAt: typeof json.updatedAt === 'string' ? json.updatedAt : null,
        pinnedIsps: Array.isArray(json.pinnedIsps) ? json.pinnedIsps : [],
        regionalAlerts: Array.isArray(json.regionalAlerts) ? json.regionalAlerts : [],
      };
      setData(normalized);
      setHydrated(true);
      setError(null);
      return normalized;
    } catch {
      setError('Unable to load /data/isp_outages.json');
      return null;
    }
  }, []);

  useEffect(() => {
    let active = true;
    const run = () => {
      if (!active) return;
      refreshIsps().catch(() => {});
    };

    run();
    const timer = setInterval(run, POLL_INTERVAL_MS);

    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [refreshIsps]);

  return {
    ispSnapshot: data,
    ispHydrated: hydrated,
    ispError: error,
    refreshIsps,
  };
}
