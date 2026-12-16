import React, { useMemo } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  ExternalLink,
  Plane,
  Radio,
  Zap,
} from 'lucide-react';
import type {
  ActiveView,
  DashboardSnapshot,
  IncidentCategory,
  Severity,
  USIncident,
} from '../types/infrastructure';
import {
  CATEGORY_META,
  filterIncidents,
  formatRelativeTime,
} from '../utils/monitoring';
import { USInfrastructureMap } from './USInfrastructureMap';
import { UpstreamDependencyBanner } from './UpstreamDependencyBanner';

interface OverviewViewProps {
  snapshot: DashboardSnapshot;
  selectedState: string | null;
  onSelectState: (stateCode: string | null) => void;
  selectedIncident: USIncident | null;
  onSelectIncident: (incident: USIncident) => void;
  activeLayers: IncidentCategory[];
  onToggleLayer: (cat: IncidentCategory) => void;
  onResetLayers: () => void;
  severityFilter: Severity | 'all';
  onSeverityChange: (sev: Severity | 'all') => void;
  searchQuery: string;
  onNavigate: (view: ActiveView) => void;
  darkMode: boolean;
  readOnly?: boolean;
}

const SEV_DOT: Record<Severity, string> = {
  critical: 'bg-rose-500',
  high: 'bg-amber-500',
  elevated: 'bg-sky-400',
  advisory: 'bg-slate-400',
};

export const OverviewView: React.FC<OverviewViewProps> = ({
  snapshot,
  selectedState,
  onSelectState,
  selectedIncident,
  onSelectIncident,
  activeLayers,
  onToggleLayer,
  onResetLayers,
  severityFilter,
  onSeverityChange,
  searchQuery,
  onNavigate,
  darkMode,
  readOnly = true,
}) => {
  const filteredIncidents = useMemo(
    () =>
      filterIncidents(snapshot.incidents, {
        categories: activeLayers,
        stateCode: selectedState,
        severity: severityFilter,
        query: searchQuery,
      }),
    [snapshot.incidents, activeLayers, selectedState, severityFilter, searchQuery]
  );

  const criticalCount = snapshot.incidents.filter(
    (i) => i.severity === 'critical' || i.severity === 'high'
  ).length;
  const disruptedServices = snapshot.services.filter(
    (s) => s.reachable && s.status !== 'operational'
  ).length;
  const activeNewsroomCount = snapshot.newsroomIncidents.filter(
    (i) => i.verificationStatus !== 'resolved'
  ).length;
  const reachableServices = snapshot.services.filter((s) => s.reachable).length;
  const liveGridsReporting = snapshot.powerGrids.filter(
    (g) => g.hasLiveFeed && g.reachable && g.demandMw !== null
  );
  const totalLiveGw =
    liveGridsReporting.reduce((sum, g) => sum + (g.demandMw ?? 0), 0) / 1000;
  const impactedAirports = snapshot.airports.filter(
    (a) => a.status !== 'open' && a.status !== 'unknown'
  ).length;

  return (
    <div className="space-y-5">
      <UpstreamDependencyBanner alerts={snapshot.upstreamAlerts} />

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3.5">
        <button
          type="button"
          onClick={() => onSeverityChange(severityFilter === 'critical' ? 'all' : 'critical')}
          className="text-left rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B111E] p-4 hover:border-cyan-500/45 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Verified Priority Alerts</span>
            <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />
          </div>
          <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
            <span className="text-2xl font-bold font-mono-tabular text-slate-900 dark:text-white">
              {snapshot.hydrated ? criticalCount : '—'}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {snapshot.hydrated ? `${snapshot.incidents.length} live U.S.` : 'Syncing feeds…'}
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('newsroom')}
          className="text-left rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B111E] p-4 hover:border-cyan-500/45 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>{readOnly ? 'Active Verified Outages' : 'Reporter Active Desk'}</span>
            <Activity className="w-4 h-4 text-cyan-500 shrink-0" />
          </div>
          <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
            <span className="text-2xl font-bold font-mono-tabular text-slate-900 dark:text-white">
              {snapshot.hydrated ? activeNewsroomCount : '—'}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {snapshot.hydrated
                ? `${disruptedServices} API issues · ${reachableServices}/${snapshot.services.length} live`
                : 'Polling status feeds…'}
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('infrastructure')}
          className="text-left rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B111E] p-4 hover:border-cyan-500/45 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Live U.S. Grid Demand</span>
            <Zap className="w-4 h-4 text-amber-500 shrink-0" />
          </div>
          <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
            <span className="text-2xl font-bold font-mono-tabular text-slate-900 dark:text-white">
              {liveGridsReporting.length > 0 ? `${totalLiveGw.toFixed(1)} GW` : '—'}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {liveGridsReporting.length} live ISOs · {snapshot.waterGauges.filter((w) => w.reachable).length} USGS
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('aviation-hazards')}
          className="text-left rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B111E] p-4 hover:border-cyan-500/45 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>FAA Airport Advisories</span>
            <Plane className="w-4 h-4 text-orange-400 shrink-0" />
          </div>
          <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
            <span className="text-2xl font-bold font-mono-tabular text-slate-900 dark:text-white">
              {snapshot.hydrated ? impactedAirports : '—'}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              of {snapshot.airports.length} FAA hubs
            </span>
          </div>
        </button>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <div className="xl:col-span-8 space-y-5">
          <USInfrastructureMap
            incidents={snapshot.incidents}
            powerGrids={snapshot.powerGrids}
            airports={snapshot.airports}
            selectedState={selectedState}
            onSelectState={onSelectState}
            selectedIncidentId={selectedIncident?.id ?? null}
            onSelectIncident={onSelectIncident}
            activeLayers={activeLayers}
            onToggleLayer={onToggleLayer}
            onResetLayers={onResetLayers}
            darkMode={darkMode}
          />

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B111E] overflow-hidden">
            <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-slate-200/80 dark:border-slate-800/80">
              <div className="flex items-center gap-2 min-w-0">
                <Radio className="w-4 h-4 text-rose-500 shrink-0" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                  Verified Emergency Broadcasts (NOAA NWS / IPAWS)
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('aviation-hazards')}
                className="inline-flex items-center gap-1 text-xs font-medium text-cyan-600 dark:text-cyan-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                All Broadcasts <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
              {!snapshot.hydrated ? (
                <div className="px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  Connecting to official NOAA NWS / IPAWS live alert stream…
                </div>
              ) : snapshot.easBroadcasts.length === 0 ? (
                <div className="px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  No active Extreme/Severe NOAA NWS emergency broadcasts are currently issued across the United States.
                </div>
              ) : (
                snapshot.easBroadcasts.slice(0, 4).map((eas) => (
                  <div
                    key={eas.id}
                    className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-slate-50/70 dark:hover:bg-slate-900/40"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono-tabular text-[11px] font-bold px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-600 dark:text-rose-400">
                          {eas.eventCode}
                        </span>
                        <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {eas.headline}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 line-clamp-1">
                        {eas.areaDesc} · {eas.instruction}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0 text-xs">
                      <span className="font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400">
                        {eas.stateCode} · {formatRelativeTime(eas.issuedAt)}
                      </span>
                      <a
                        href={eas.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-cyan-600 dark:text-cyan-400 hover:underline whitespace-nowrap"
                      >
                        Source <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        <div className="xl:col-span-4 rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B111E] overflow-hidden flex flex-col max-h-[790px]">
          <div className="px-4 py-3 border-b border-slate-200/80 dark:border-slate-800/80 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Live U.S. Incident Stream
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {snapshot.hydrated
                  ? `${filteredIncidents.length} verified events${selectedState ? ` in ${selectedState}` : ' nationwide'}`
                  : 'Syncing official federal feeds…'}
              </p>
            </div>
            <select
              aria-label="Filter incident severity"
              value={severityFilter}
              onChange={(e) => onSeverityChange(e.target.value as Severity | 'all')}
              className="text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 px-2 py-1 focus:outline-none focus:border-cyan-500"
            >
              <option value="all">All Severities</option>
              <option value="critical">Critical</option>
              <option value="high">High</option>
              <option value="elevated">Elevated</option>
              <option value="advisory">Advisory</option>
            </select>
          </div>

          <div className="overflow-y-auto divide-y divide-slate-200/70 dark:divide-slate-800/70">
            {!snapshot.hydrated ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                Loading live U.S. events from NOAA NWS, FAA NAS, NASA EONET, USGS Seismic, and Georgia Tech IODA…
              </div>
            ) : filteredIncidents.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                No active verified U.S. incidents match the current filter.
              </div>
            ) : (
              filteredIncidents.map((inc) => {
                const meta = CATEGORY_META[inc.category];
                const isSelected = selectedIncident?.id === inc.id;
                return (
                  <div
                    key={inc.id}
                    className={`px-4 py-3 transition-colors ${
                      isSelected
                        ? 'bg-cyan-500/10'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-900/50'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectIncident(inc)}
                      className="w-full text-left cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                          <span className={`w-1.5 h-1.5 rounded-full ${SEV_DOT[inc.severity]}`} />
                          {meta.shortLabel} · {inc.stateCode}
                        </span>
                        <span className="font-mono-tabular text-[11px] text-slate-400 dark:text-slate-500">
                          {formatRelativeTime(inc.updatedAt)}
                        </span>
                      </div>
                      <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                        {inc.title}
                      </p>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-1 line-clamp-2">
                        {inc.summary}
                      </p>
                    </button>

                    <div className="mt-2 flex items-center justify-between gap-2 text-[11px]">
                      <span className="text-slate-500 dark:text-slate-400 truncate">
                        {inc.location}
                      </span>
                      <a
                        href={inc.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-medium text-cyan-600 dark:text-cyan-400 hover:underline whitespace-nowrap shrink-0"
                        title={`Open official source: ${inc.source}`}
                      >
                        <span>{inc.source}</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
