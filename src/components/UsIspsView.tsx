import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Cable,
  CheckCircle2,
  ExternalLink,
  Radio,
  Satellite,
  Search,
  ShieldAlert,
  Wifi,
} from 'lucide-react';
import type { IspOutageStatus, IspOutagesSnapshot, PinnedIspEntry } from '../types/infrastructure';
import { formatRelativeTime } from '../utils/monitoring';
import { formatUtcTimestamp } from '../utils/newsroom';

interface UsIspsViewProps {
  snapshot: IspOutagesSnapshot;
  hydrated: boolean;
  error: string | null;
  globalSearch: string;
}

type IspTypeFilter = 'all' | 'cable' | 'fiber' | 'wireless' | 'satellite';

const TYPE_FILTERS: { id: IspTypeFilter; label: string; icon: React.ReactNode }[] = [
  { id: 'all', label: 'All ISPs', icon: <Wifi className="w-3.5 h-3.5" /> },
  { id: 'cable', label: 'Cable', icon: <Cable className="w-3.5 h-3.5" /> },
  { id: 'fiber', label: 'Fiber / DSL', icon: <Wifi className="w-3.5 h-3.5" /> },
  { id: 'wireless', label: '5G / Wireless', icon: <Radio className="w-3.5 h-3.5" /> },
  { id: 'satellite', label: 'Satellite', icon: <Satellite className="w-3.5 h-3.5" /> },
];

const STATUS_BADGE_STYLE: Record<
  IspOutageStatus,
  { badge: string; dot: string; cardBorder: string; sortRank: number }
> = {
  'Confirmed Outage': {
    badge: 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/40',
    dot: 'bg-rose-500',
    cardBorder: 'border-rose-500/50 hover:border-rose-500/80',
    sortRank: 3,
  },
  'Unverified Spike': {
    badge: 'bg-yellow-500/15 text-yellow-700 dark:text-yellow-300 border-yellow-500/45',
    dot: 'bg-yellow-400',
    cardBorder: 'border-yellow-500/45 hover:border-yellow-500/75',
    sortRank: 2,
  },
  Operational: {
    badge: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/35',
    dot: 'bg-emerald-500',
    cardBorder: 'border-slate-200 dark:border-slate-800/90 hover:border-cyan-500/35',
    sortRank: 1,
  },
};

function matchesTypeFilter(isp: PinnedIspEntry, filter: IspTypeFilter): boolean {
  if (filter === 'all') return true;
  const lower = isp.type.toLowerCase();
  if (filter === 'cable') return lower.includes('cable');
  if (filter === 'fiber') return lower.includes('fiber') || lower.includes('dsl');
  if (filter === 'wireless') return lower.includes('wireless') || lower.includes('5g');
  if (filter === 'satellite') return lower.includes('satellite');
  return true;
}

export const UsIspsView: React.FC<UsIspsViewProps> = ({
  snapshot,
  hydrated,
  error,
  globalSearch,
}) => {
  const [typeFilter, setTypeFilter] = useState<IspTypeFilter>('all');
  const [onlyDisrupted, setOnlyDisrupted] = useState(false);
  const [localSearch, setLocalSearch] = useState('');

  const { pinnedIsps, regionalAlerts, updatedAt } = snapshot;

  const summary = useMemo(() => {
    let confirmed = 0;
    let spikes = 0;
    let operational = 0;
    for (const isp of pinnedIsps) {
      if (isp.status === 'Confirmed Outage') confirmed += 1;
      else if (isp.status === 'Unverified Spike') spikes += 1;
      else operational += 1;
    }
    return { confirmed, spikes, operational, disrupted: confirmed + spikes };
  }, [pinnedIsps]);

  const filteredPinned = useMemo(() => {
    const q = `${globalSearch} ${localSearch}`.trim().toLowerCase();
    return [...pinnedIsps]
      .filter((isp) => {
        if (!matchesTypeFilter(isp, typeFilter)) return false;
        if (onlyDisrupted && isp.status === 'Operational') return false;
        if (q) {
          const hay = `${isp.name} ${isp.type} ${isp.status} ${isp.asns.map((a) => `AS${a}`).join(' ')} ${isp.details ?? ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        return STATUS_BADGE_STYLE[b.status].sortRank - STATUS_BADGE_STYLE[a.status].sortRank;
      });
  }, [pinnedIsps, typeFilter, onlyDisrupted, globalSearch, localSearch]);

  const filteredRegional = useMemo(() => {
    const q = `${globalSearch} ${localSearch}`.trim().toLowerCase();
    return [...regionalAlerts]
      .filter((alert) => {
        if (!q) return true;
        return `${alert.name} AS${alert.asn} ${alert.status} ${alert.source}`.toLowerCase().includes(q);
      })
      .sort((a, b) => {
        const aRank = a.status === 'Confirmed Outage' ? 2 : 1;
        const bRank = b.status === 'Confirmed Outage' ? 2 : 1;
        if (bRank !== aRank) return bRank - aRank;
        return Date.parse(b.detectedAt) - Date.parse(a.detectedAt);
      });
  }, [regionalAlerts, globalSearch, localSearch]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            U.S. Internet Service Providers (ISPs)
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Read-only ASN telemetry for{' '}
            <span className="font-mono-tabular font-semibold text-slate-700 dark:text-slate-200">
              {pinnedIsps.length || 21}
            </span>{' '}
            major U.S. broadband, fiber, 5G &amp; satellite providers from{' '}
            <code className="font-mono">/data/isp_outages.json</code>
            {updatedAt ? ` · Updated ${formatRelativeTime(updatedAt)} (${formatUtcTimestamp(updatedAt)})` : ''}
          </p>
        </div>

        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={localSearch}
              onChange={(e) => setLocalSearch(e.target.value)}
              placeholder="Search ISP, type, or ASN..."
              aria-label="Search U.S. ISPs"
              className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B111E] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-cyan-500 w-52 sm:w-60"
            />
          </div>
          <button
            type="button"
            onClick={() => setOnlyDisrupted((v) => !v)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              onlyDisrupted
                ? 'bg-yellow-500/15 border-yellow-500/45 text-yellow-700 dark:text-yellow-300'
                : 'bg-white dark:bg-[#0B111E] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            {onlyDisrupted
              ? `Flagged Only (${summary.disrupted})`
              : `Show Flagged (${summary.disrupted})`}
          </button>
        </div>
      </div>

      {/* Compact Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B111E] p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Operational
          </div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold font-mono-tabular text-emerald-600 dark:text-emerald-400">
              {hydrated ? summary.operational : '—'}
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              of {pinnedIsps.length || 21} major ISPs
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B111E] p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Unverified Spikes
          </div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold font-mono-tabular text-yellow-600 dark:text-yellow-300">
              {hydrated ? summary.spikes : '—'}
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Single-source anomaly
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B111E] p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Confirmed Outages
          </div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold font-mono-tabular text-rose-600 dark:text-rose-400">
              {hydrated ? summary.confirmed : '—'}
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              IODA + Cloudflare Radar
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B111E] p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Regional U.S. Alerts
          </div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold font-mono-tabular text-slate-900 dark:text-white">
              {hydrated ? regionalAlerts.length : '—'}
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Local &amp; regional ASNs
            </span>
          </div>
        </div>
      </div>

      {/* Type Filter Tabs */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          {TYPE_FILTERS.map((tab) => {
            const isActive = typeFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setTypeFilter(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive
                    ? 'bg-cyan-500/15 border-cyan-500/45 text-cyan-700 dark:text-cyan-300'
                    : 'bg-white dark:bg-[#0B111E] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-3 text-xs">
          <a
            href="https://ioda.inetintel.cc.gatech.edu/country/US"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-medium text-cyan-600 dark:text-cyan-400 hover:underline whitespace-nowrap"
          >
            <span>Georgia Tech IODA US</span>
            <ExternalLink className="w-3 h-3" />
          </a>
          <a
            href="https://radar.cloudflare.com/us"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-medium text-cyan-600 dark:text-cyan-400 hover:underline whitespace-nowrap"
          >
            <span>Cloudflare Radar US</span>
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-200">
          {error} — retrying automatically every 60 seconds.
        </div>
      )}

      {/* Pinned Top 21 U.S. ISP Grid */}
      {!hydrated ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B111E] p-10 text-center text-xs text-slate-500 dark:text-slate-400">
          Loading U.S. ISP telemetry snapshot from <code className="font-mono">/data/isp_outages.json</code>…
        </div>
      ) : filteredPinned.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B111E] p-10 text-center space-y-2">
          {onlyDisrupted && summary.disrupted === 0 ? (
            <>
              <CheckCircle2 className="w-6 h-6 text-emerald-500 mx-auto" />
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                All 21 Major U.S. ISPs Operational
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No active IODA or Cloudflare Radar outage anomalies detected across pinned U.S. ISP ASNs.
              </p>
            </>
          ) : (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              No pinned U.S. ISPs match your current search or filter.
            </p>
          )}
        </div>
      ) : (
        <div
          data-testid="pinned-isps-grid"
          className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4"
        >
          {filteredPinned.map((isp) => {
            const style = STATUS_BADGE_STYLE[isp.status] ?? STATUS_BADGE_STYLE.Operational;
            const primaryAsn = isp.asns[0];
            const iodaUrl = primaryAsn
              ? `https://ioda.inetintel.cc.gatech.edu/asn/${primaryAsn}`
              : 'https://ioda.inetintel.cc.gatech.edu/country/US';
            const radarUrl = primaryAsn
              ? `https://radar.cloudflare.com/as${primaryAsn}`
              : 'https://radar.cloudflare.com/us';

            return (
              <article
                key={isp.name}
                data-testid="pinned-isp-card"
                className={`rounded-2xl border bg-white dark:bg-[#0B111E] p-4 flex flex-col gap-3 transition-colors ${style.cardBorder}`}
              >
                <div className="flex items-start justify-between gap-2.5">
                  <div className="min-w-0">
                    <h2 className="text-sm font-bold text-slate-900 dark:text-white leading-snug">
                      {isp.name}
                    </h2>
                    <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mt-0.5">
                      {isp.type}
                    </div>
                  </div>

                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold whitespace-nowrap shrink-0 ${style.badge}`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${style.dot}`} />
                    {isp.status}
                  </span>
                </div>

                {isp.details && (
                  <div className="rounded-xl border border-yellow-500/30 bg-yellow-500/10 px-3 py-2 text-xs text-yellow-800 dark:text-yellow-200 flex items-start gap-2">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-yellow-500" />
                    <span className="line-clamp-2">Signal: {isp.details}</span>
                  </div>
                )}

                <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono-tabular">
                  <span className="font-sans uppercase tracking-wider text-[10px] opacity-80">
                    ASNs:
                  </span>
                  <span>{isp.asns.map((a) => `AS${a}`).join(', ')}</span>
                </div>

                <div className="mt-auto pt-2.5 border-t border-slate-200/80 dark:border-slate-800/80 flex items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-center gap-2 text-slate-500 dark:text-slate-400">
                    <span
                      className={
                        isp.sources.ioda
                          ? 'font-semibold text-yellow-600 dark:text-yellow-300'
                          : ''
                      }
                    >
                      IODA: {isp.sources.ioda ? 'Alert' : 'Clear'}
                    </span>
                    <span>·</span>
                    <span
                      className={
                        isp.sources.cloudflareRadar
                          ? 'font-semibold text-rose-600 dark:text-rose-400'
                          : ''
                      }
                    >
                      Radar: {isp.sources.cloudflareRadar ? 'Alert' : 'Clear'}
                    </span>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    <a
                      href={iodaUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-cyan-600 dark:text-cyan-400 hover:underline whitespace-nowrap"
                    >
                      <span>IODA</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                    <a
                      href={radarUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-cyan-600 dark:text-cyan-400 hover:underline whitespace-nowrap"
                    >
                      <span>Radar</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Regional & Local U.S. ISP Alerts */}
      <section
        aria-labelledby="regional-isp-alerts-heading"
        className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B111E] overflow-hidden"
      >
        <div className="px-4 py-3.5 border-b border-slate-200/80 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-amber-500 shrink-0" />
            <div>
              <h2
                id="regional-isp-alerts-heading"
                className="text-sm font-semibold text-slate-900 dark:text-white"
              >
                Regional &amp; Local U.S. ISP Alerts
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Additional U.S. autonomous systems (municipal, rural, and regional networks) flagging active anomalies
              </p>
            </div>
          </div>
          <span className="font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
            {filteredRegional.length} active alert{filteredRegional.length === 1 ? '' : 's'}
          </span>
        </div>

        {filteredRegional.length === 0 ? (
          <div
            data-testid="regional-isp-empty"
            className="px-4 py-8 text-center space-y-1.5"
          >
            <CheckCircle2 className="w-5 h-5 text-emerald-500 mx-auto" />
            <p className="text-sm font-semibold text-slate-900 dark:text-white">
              No regional anomalies detected
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              No smaller or regional U.S. ISPs are currently flagging active IODA or Cloudflare Radar alerts.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[720px]">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-4 font-semibold">Network / Regional ISP</th>
                  <th className="py-2.5 px-4 font-semibold">ASN</th>
                  <th className="py-2.5 px-4 font-semibold">Status</th>
                  <th className="py-2.5 px-4 font-semibold">Source</th>
                  <th className="py-2.5 px-4 font-semibold">Detected (UTC)</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Official Telemetry</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/70 text-xs">
                {filteredRegional.map((alert) => {
                  const style =
                    STATUS_BADGE_STYLE[alert.status] ?? STATUS_BADGE_STYLE['Unverified Spike'];
                  return (
                    <tr
                      key={`${alert.asn}-${alert.detectedAt}`}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-900/40"
                    >
                      <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white">
                        {alert.name}
                      </td>
                      <td className="py-3 px-4 font-mono-tabular text-slate-600 dark:text-slate-300">
                        AS{alert.asn}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded border text-[11px] font-semibold ${style.badge}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${style.dot}`} />
                          {alert.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {alert.source}
                      </td>
                      <td className="py-3 px-4 font-mono-tabular text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        <div>{formatUtcTimestamp(alert.detectedAt)}</div>
                        <div className="text-[11px] text-slate-400 dark:text-slate-500">
                          {formatRelativeTime(alert.detectedAt)}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-3">
                          <a
                            href={`https://ioda.inetintel.cc.gatech.edu/asn/${alert.asn}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-medium text-cyan-600 dark:text-cyan-400 hover:underline"
                          >
                            <span>IODA</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                          <a
                            href={`https://radar.cloudflare.com/as${alert.asn}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-medium text-cyan-600 dark:text-cyan-400 hover:underline"
                          >
                            <span>Radar</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
