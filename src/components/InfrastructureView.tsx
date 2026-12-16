import React from 'react';
import { ExternalLink, Globe, Waves, Zap } from 'lucide-react';
import type { PowerGridRegion, WaterGaugeStation } from '../types/infrastructure';
import { formatRelativeTime } from '../utils/monitoring';

interface InfrastructureViewProps {
  powerGrids: PowerGridRegion[];
  waterGauges: WaterGaugeStation[];
  hydrated: boolean;
}

export const InfrastructureView: React.FC<InfrastructureViewProps> = ({
  powerGrids,
  waterGauges,
  hydrated,
}) => {
  const liveGrids = powerGrids.filter((g) => g.hasLiveFeed);
  const portalGrids = powerGrids.filter((g) => !g.hasLiveFeed);

  const reportingLiveGrids = liveGrids.filter((g) => g.reachable && g.demandMw !== null);
  const totalLiveDemandMw = reportingLiveGrids.reduce((acc, g) => acc + (g.demandMw ?? 0), 0);
  const reportingWaterGauges = waterGauges.filter((w) => w.reachable).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            U.S. Power Grids & USGS Water Supply Telemetry
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Direct live feeds from ERCOT, CAISO, NYISO, SPP, and USGS Water Services, plus official portals for non-public-API U.S. grid operators
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B111E] px-3 py-2">
            <span className="text-slate-500 dark:text-slate-400">Live ISO Load: </span>
            <span className="font-mono-tabular font-bold text-slate-900 dark:text-white">
              {reportingLiveGrids.length > 0 ? `${(totalLiveDemandMw / 1000).toFixed(1)} GW` : '—'}
            </span>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B111E] px-3 py-2">
            <span className="text-slate-500 dark:text-slate-400">Live USGS Gauges: </span>
            <span className="font-mono-tabular font-bold text-cyan-600 dark:text-cyan-400">
              {hydrated ? `${reportingWaterGauges}/${waterGauges.length}` : '—'}
            </span>
          </div>
        </div>
      </div>

      {/* Live Power Grid Telemetry Cards */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <Zap className="w-4 h-4 text-amber-500" />
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-200">
            Live U.S. Regional Power Grid Feeds ({reportingLiveGrids.length}/{liveGrids.length} Reporting)
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {liveGrids.map((grid) => {
            const hasCapacity = grid.demandMw !== null && grid.capacityMw !== null && grid.capacityMw > 0;
            const loadPct = hasCapacity
              ? Math.min(100, Math.round(((grid.demandMw as number) / (grid.capacityMw as number)) * 100))
              : null;
            const barColor =
              loadPct !== null && loadPct >= 88
                ? 'bg-rose-500'
                : loadPct !== null && loadPct >= 78
                  ? 'bg-amber-500'
                  : 'bg-cyan-500';

            return (
              <div
                key={grid.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B111E] p-4 flex flex-col gap-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono-tabular text-xs font-bold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white">
                        {grid.isoCode}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                          grid.reachable
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        <span
                          className={`w-2 h-2 rounded-full ${
                            grid.reachable ? 'bg-emerald-500' : 'bg-slate-400'
                          }`}
                        />
                        {grid.reachable ? 'Live Telemetry' : hydrated ? 'Feed Unavailable' : 'Syncing…'}
                      </span>
                    </div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white mt-1.5">
                      {grid.name}
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Coverage: {grid.states.join(', ')}
                    </p>
                  </div>

                  <div className="text-right font-mono-tabular shrink-0">
                    <div className="text-lg font-bold text-slate-900 dark:text-white">
                      {grid.demandMw !== null ? `${grid.demandMw.toLocaleString()} MW` : '—'}
                    </div>
                    <div className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Current Load
                    </div>
                  </div>
                </div>

                {hasCapacity && loadPct !== null && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-500 dark:text-slate-400">
                        Available Capacity ({grid.reserveMarginPct !== null ? `${grid.reserveMarginPct}% reserve` : ''})
                      </span>
                      <span className="font-mono-tabular font-semibold text-slate-900 dark:text-slate-100">
                        {(grid.capacityMw as number).toLocaleString()} MW ({loadPct}% load)
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                      <div className={`h-full rounded-full ${barColor}`} style={{ width: `${loadPct}%` }} />
                    </div>
                  </div>
                )}

                {grid.forecastMw !== null && (
                  <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
                    <span className="text-slate-500 dark:text-slate-400">Hour-Ahead Forecast</span>
                    <span className="font-mono-tabular font-semibold">
                      {grid.forecastMw.toLocaleString()} MW
                    </span>
                  </div>
                )}

                {grid.fuelSummary && (
                  <div className="text-xs text-slate-600 dark:text-slate-300">
                    <span className="text-slate-500 dark:text-slate-400">Live Mix: </span>
                    <span className="font-mono-tabular">{grid.fuelSummary}</span>
                  </div>
                )}

                <div className="mt-auto pt-2.5 border-t border-slate-200/80 dark:border-slate-800/80 flex items-center justify-between gap-2 text-xs">
                  <span className="font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {grid.observedAt ? `Observed: ${grid.observedAt}` : 'Awaiting operator reading'}
                  </span>
                  <a
                    href={grid.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-medium text-cyan-600 dark:text-cyan-400 hover:underline whitespace-nowrap shrink-0"
                  >
                    <span>{grid.sourceName}</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Official Regional Grid Operator Portals */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <Globe className="w-4 h-4 text-slate-500 dark:text-slate-400" />
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-200">
            Official Regional Grid Portals (Auth-Gated / Direct Portal View)
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
          {portalGrids.map((grid) => (
            <div
              key={grid.id}
              className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B111E] p-4 flex flex-col gap-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono-tabular text-xs font-bold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white">
                  {grid.isoCode}
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Official Portal
                </span>
              </div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                {grid.name}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Coverage: {grid.states.join(', ')}
              </p>
              <div className="mt-auto pt-2.5 border-t border-slate-200/80 dark:border-slate-800/80 flex items-center justify-between gap-2">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  No open public JSON feed
                </span>
                <a
                  href={grid.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-cyan-600 dark:text-cyan-400 hover:underline whitespace-nowrap shrink-0"
                >
                  <span>{grid.sourceName}</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Live USGS Water Supply & River Basin Gauges */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <Waves className="w-4 h-4 text-cyan-500" />
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-200">
            Live USGS Water Supply & Major U.S. River Basin Gauges
          </h2>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B111E] overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[740px]">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4 font-semibold">USGS Monitoring Station</th>
                <th className="py-3 px-4 font-semibold">Streamflow (Discharge)</th>
                <th className="py-3 px-4 font-semibold">Gage Height</th>
                <th className="py-3 px-4 font-semibold">Observed</th>
                <th className="py-3 px-4 font-semibold text-right">Official Source</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/70 text-xs">
              {waterGauges.map((gauge) => (
                <tr key={gauge.siteId} className="hover:bg-slate-50/70 dark:hover:bg-slate-900/40">
                  <td className="py-3.5 px-4">
                    <div className="font-semibold text-slate-900 dark:text-white">{gauge.name}</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {gauge.basin} · Site USGS-{gauge.siteId}
                    </div>
                  </td>
                  <td className="py-3.5 px-4 font-mono-tabular whitespace-nowrap text-slate-900 dark:text-slate-100 font-semibold">
                    {gauge.dischargeCfs !== null ? `${gauge.dischargeCfs.toLocaleString()} cfs` : '—'}
                  </td>
                  <td className="py-3.5 px-4 font-mono-tabular whitespace-nowrap text-slate-800 dark:text-slate-200">
                    {gauge.gageHeightFt !== null ? `${gauge.gageHeightFt.toFixed(2)} ft` : '—'}
                  </td>
                  <td className="py-3.5 px-4 font-mono-tabular whitespace-nowrap text-slate-500 dark:text-slate-400">
                    {gauge.observedAt
                      ? formatRelativeTime(gauge.observedAt)
                      : hydrated
                        ? 'Unavailable'
                        : 'Syncing…'}
                  </td>
                  <td className="py-3.5 px-4 text-right whitespace-nowrap">
                    <a
                      href={gauge.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-cyan-600 dark:text-cyan-400 hover:underline"
                    >
                      <span>{gauge.sourceName}</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
