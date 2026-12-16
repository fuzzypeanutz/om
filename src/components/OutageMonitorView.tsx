import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Building2,
  CheckCircle2,
  Cloud,
  Cpu,
  ExternalLink,
  Flame,
  HeartPulse,
  Landmark,
  Newspaper,
  Radio,
  Search,
  Share2,
  Trash2,
} from 'lucide-react';
import type { CreateSpikePayload } from '../hooks/useLiveMonitoring';
import type {
  NewsroomIncident,
  OutageServiceCategory,
  ServiceHealth,
  TrackedService,
  UpstreamDependencyAlert,
} from '../types/infrastructure';
import { formatRelativeTime } from '../utils/monitoring';
import { WATCHLIST_CATEGORY_META } from '../utils/newsroom';
import { UpstreamDependencyBanner } from './UpstreamDependencyBanner';

interface OutageMonitorViewProps {
  services: TrackedService[];
  upstreamAlerts: UpstreamDependencyAlert[];
  newsroomIncidents: NewsroomIncident[];
  hydrated: boolean;
  globalSearch: string;
  readOnly: boolean;
  onLogSpike?: (payload: CreateSpikePayload) => Promise<NewsroomIncident>;
  onRemoveCustomFeed?: (id: string) => Promise<void>;
  onExportForX?: (incident: NewsroomIncident) => void;
  onOpenNewsroom: () => void;
}

const CATEGORY_TABS: { id: 'all' | OutageServiceCategory; label: string; icon: React.ReactNode }[] = [
  { id: 'all', label: 'All', icon: <Activity className="w-3.5 h-3.5" /> },
  { id: 'cloud', label: 'Cloud / CDN', icon: <Cloud className="w-3.5 h-3.5" /> },
  { id: 'banking', label: 'Banking & Finance', icon: <Landmark className="w-3.5 h-3.5" /> },
  { id: 'telecom', label: 'Telecom / ISPs', icon: <Radio className="w-3.5 h-3.5" /> },
  { id: 'government', label: 'Government', icon: <Building2 className="w-3.5 h-3.5" /> },
  { id: 'healthcare', label: 'Healthcare / Utilities', icon: <HeartPulse className="w-3.5 h-3.5" /> },
  { id: 'ai-social', label: 'AI & Social', icon: <Cpu className="w-3.5 h-3.5" /> },
];

const STATUS_STYLE: Record<ServiceHealth, { label: string; dot: string; text: string }> = {
  operational: {
    label: 'Operational',
    dot: 'bg-emerald-500',
    text: 'text-emerald-600 dark:text-emerald-400',
  },
  degraded: {
    label: 'Degraded',
    dot: 'bg-amber-500',
    text: 'text-amber-600 dark:text-amber-400',
  },
  outage: {
    label: 'Outage',
    dot: 'bg-rose-500',
    text: 'text-rose-600 dark:text-rose-400',
  },
  maintenance: {
    label: 'Maintenance',
    dot: 'bg-sky-500',
    text: 'text-sky-600 dark:text-sky-400',
  },
  unreachable: {
    label: 'Unreachable',
    dot: 'bg-slate-400',
    text: 'text-slate-500 dark:text-slate-400',
  },
};

function buildFallbackIncidentFromService(svc: TrackedService): NewsroomIncident {
  const detectedAt = svc.activeIncidentStartedAt || svc.lastCheckedAt || new Date().toISOString();
  return {
    id: `svc-export-${svc.id}`,
    serviceId: svc.id,
    entityName: svc.name,
    title: svc.activeIncidentTitle || `${svc.name}: ${svc.statusNote}`,
    category: svc.category,
    verificationStatus: svc.status === 'outage' ? 'confirmed' : 'acknowledged',
    origin: svc.feedFormat === 'rss' ? 'rss-feed' : 'status-feed',
    firstDetectedAt: detectedAt,
    acknowledgedAt: detectedAt,
    resolvedAt: null,
    blastRadius: 'United States / Official vendor status notice',
    statedRootCause: 'Undisclosed',
    upstreamProviders: svc.upstreamProviders,
    sourceLinks: [
      {
        label: `${svc.name} Official Status`,
        url: svc.statusUrl,
        type: 'status-page',
      },
    ],
    notes: svc.statusNote,
    updatedAt: svc.lastCheckedAt,
  };
}

export const OutageMonitorView: React.FC<OutageMonitorViewProps> = ({
  services,
  upstreamAlerts,
  newsroomIncidents,
  hydrated,
  globalSearch,
  readOnly,
  onLogSpike,
  onRemoveCustomFeed,
  onExportForX,
  onOpenNewsroom,
}) => {
  const [activeCategory, setActiveCategory] = useState<'all' | OutageServiceCategory>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'issues'>('all');
  const [localSearch, setLocalSearch] = useState('');
  const [flaggedIds, setFlaggedIds] = useState<Record<string, boolean>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const flaggedProviders = useMemo(() => {
    const set = new Set<string>();
    for (const a of upstreamAlerts) {
      set.add(a.provider.toLowerCase());
    }
    return set;
  }, [upstreamAlerts]);

  const activeIncidentByServiceId = useMemo(() => {
    const map = new Map<string, NewsroomIncident>();
    for (const inc of newsroomIncidents) {
      if (inc.serviceId && inc.verificationStatus !== 'resolved' && !map.has(inc.serviceId)) {
        map.set(inc.serviceId, inc);
      }
    }
    return map;
  }, [newsroomIncidents]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { all: services.length };
    for (const s of services) {
      counts[s.category] = (counts[s.category] || 0) + 1;
    }
    return counts;
  }, [services]);

  const disruptedCount = useMemo(
    () => services.filter((s) => s.reachable && s.status !== 'operational').length,
    [services]
  );

  const reachableCount = useMemo(
    () => services.filter((s) => s.reachable).length,
    [services]
  );

  const filtered = useMemo(() => {
    const q = `${globalSearch} ${localSearch}`.trim().toLowerCase();
    return [...services]
      .filter((s) => {
        if (activeCategory !== 'all' && s.category !== activeCategory) return false;
        if (statusFilter === 'issues' && (s.status === 'operational' || !s.reachable)) return false;
        if (q) {
          const hay = `${s.name} ${s.category} ${s.statusNote} ${s.activeIncidentTitle ?? ''} ${s.upstreamProviders.join(' ')}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const scoreDiff = (b.severityScore ?? 0) - (a.severityScore ?? 0);
        if (scoreDiff !== 0) return scoreDiff;
        const order: Record<ServiceHealth, number> = {
          outage: 4,
          degraded: 3,
          maintenance: 2,
          operational: 1,
          unreachable: 0,
        };
        const diff = order[b.status] - order[a.status];
        if (diff !== 0) return diff;
        return a.name.localeCompare(b.name);
      });
  }, [services, activeCategory, statusFilter, globalSearch, localSearch]);

  const handleQuickSpike = async (svc: TrackedService) => {
    if (readOnly || !onLogSpike) return;
    setBusyId(svc.id);
    try {
      await onLogSpike({
        entityName: svc.name,
        serviceId: svc.id,
        category: svc.category,
        title: `Unverified outage report spike: ${svc.name}`,
        blastRadius: 'United States — awaiting vendor confirmation',
        upstreamProviders: svc.upstreamProviders,
        sourceUrl: svc.statusUrl,
        sourceLabel: `${svc.name} Official Status`,
        notes: 'Logged from Watchlist monitor for newsroom verification.',
      });
      setFlaggedIds((prev) => ({ ...prev, [svc.id]: true }));
    } catch {
      // handled silently if offline
    } finally {
      setBusyId(null);
    }
  };

  const handleRemoveFeed = async (svc: TrackedService) => {
    if (readOnly || !onRemoveCustomFeed) return;
    setBusyId(svc.id);
    try {
      await onRemoveCustomFeed(svc.id);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Summary */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            Verified Status &amp; Watchlist Monitor
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Static snapshot of{' '}
            <span
              className="font-mono-tabular font-semibold text-slate-700 dark:text-slate-200"
              data-testid="monitored-services-count"
            >
              {services.length}
            </span>{' '}
            official JSON &amp; RSS feeds ·{' '}
            {hydrated
              ? `${reachableCount}/${services.length} reachable · ${disruptedCount} active disruptions`
              : 'Loading /data/outages.json…'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={localSearch}
              onChange={(e) => setLocalSearch(e.target.value)}
              placeholder={`Search ${services.length} feeds or AWS/Cloudflare...`}
              aria-label="Search verified live status feeds"
              className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B111E] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-cyan-500 w-52 sm:w-64"
            />
          </div>
          <button
            type="button"
            onClick={() => setStatusFilter((f) => (f === 'all' ? 'issues' : 'all'))}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              statusFilter === 'issues'
                ? 'bg-amber-500/15 border-amber-500/40 text-amber-700 dark:text-amber-300'
                : 'bg-white dark:bg-[#0B111E] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            {statusFilter === 'issues'
              ? `Disrupted Only (${disruptedCount})`
              : `Show Disrupted (${disruptedCount})`}
          </button>
          <button
            type="button"
            onClick={onOpenNewsroom}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 text-slate-950 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Newspaper className="w-3.5 h-3.5" />
            <span>{readOnly ? 'Incident Log' : 'Reporter Desk'}</span>
          </button>
        </div>
      </div>

      {/* Upstream Dependency Alert Banner */}
      <UpstreamDependencyBanner alerts={upstreamAlerts} />

      {/* Category Filter Tabs */}
      <div className="flex items-center gap-2 flex-wrap">
        {CATEGORY_TABS.map((tab) => {
          const isActive = activeCategory === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveCategory(tab.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isActive
                  ? 'bg-cyan-500/15 border-cyan-500/45 text-cyan-700 dark:text-cyan-300'
                  : 'bg-white dark:bg-[#0B111E] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
              <span className="font-mono-tabular text-[11px] opacity-75">
                {categoryCounts[tab.id] ?? 0}
              </span>
            </button>
          );
        })}
      </div>

      {/* Service Grid */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B111E] p-10 text-center space-y-2">
          {statusFilter === 'issues' && disruptedCount === 0 ? (
            <>
              <CheckCircle2 className="w-6 h-6 text-emerald-500 mx-auto" />
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                All Verified Status Feeds Operational
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Zero outages or degraded notices are currently reported across all {reachableCount} reachable official status feeds.
              </p>
            </>
          ) : (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              No verified services match your current search or filter.
            </p>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((svc) => {
            const st = STATUS_STYLE[svc.status];
            const catMeta = WATCHLIST_CATEGORY_META[svc.category];
            const hasFlaggedUpstream = svc.upstreamProviders.some((p) =>
              flaggedProviders.has(p.toLowerCase())
            );
            const matchedIncident = activeIncidentByServiceId.get(svc.id);
            const isDisrupted = svc.reachable && svc.status !== 'operational';
            const sevScore = svc.severityScore ?? 0;

            return (
              <div
                key={svc.id}
                className={`rounded-2xl border bg-white dark:bg-[#0B111E] p-4 flex flex-col gap-3 transition-colors ${
                  hasFlaggedUpstream
                    ? 'border-amber-500/50 hover:border-amber-500/75'
                    : 'border-slate-200 dark:border-slate-800/90 hover:border-cyan-500/35'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <h2 className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {svc.name}
                      </h2>
                      {!readOnly && svc.isCustomFeed && onRemoveCustomFeed && (
                        <button
                          type="button"
                          onClick={() => handleRemoveFeed(svc)}
                          disabled={busyId === svc.id}
                          title="Remove custom feed"
                          aria-label={`Remove custom feed ${svc.name}`}
                          className="p-1 rounded text-slate-400 hover:text-rose-500 transition-colors cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 mt-1 flex-wrap text-[11px]">
                      <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${st.text}`}>
                        <span className={`w-2 h-2 rounded-full ${st.dot}`} />
                        {st.label}
                      </span>
                      <span className="text-slate-400 dark:text-slate-500">
                        · {catMeta.shortLabel} · {svc.feedFormat === 'rss' ? 'RSS' : 'JSON'}
                      </span>
                      {svc.latestWordingDiff && (
                        <span className="font-semibold text-cyan-600 dark:text-cyan-400">
                          · Wording edited
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    {sevScore > 0 ? (
                      <>
                        <div
                          className={`text-sm font-bold font-mono-tabular ${
                            sevScore >= 80
                              ? 'text-rose-600 dark:text-rose-400'
                              : sevScore >= 55
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-sky-600 dark:text-sky-400'
                          }`}
                        >
                          {sevScore}/100
                        </div>
                        <div className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          Severity
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="text-sm font-bold font-mono-tabular text-slate-900 dark:text-white">
                          {svc.latencyMs !== null ? `${svc.latencyMs} ms` : '—'}
                        </div>
                        <div className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          Poll Latency
                        </div>
                      </>
                    )}
                  </div>
                </div>

                {svc.activeIncidentTitle && (
                  <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 flex items-start gap-2">
                    <AlertCircle className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
                    <p className="text-xs font-medium text-amber-800 dark:text-amber-200 leading-snug line-clamp-2">
                      {svc.activeIncidentTitle}
                    </p>
                  </div>
                )}

                <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2 min-h-[32px]">
                  {svc.statusNote}
                </p>

                {svc.upstreamProviders.length > 0 && (
                  <div
                    className={`text-[11px] flex items-center gap-1.5 flex-wrap ${
                      hasFlaggedUpstream
                        ? 'text-amber-700 dark:text-amber-300 font-medium'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    <span className="uppercase tracking-wider text-[10px] opacity-75">Upstream:</span>
                    <span>{svc.upstreamProviders.join(', ')}</span>
                    {hasFlaggedUpstream && (
                      <span className="font-semibold text-amber-600 dark:text-amber-400">
                        · Shared Flag
                      </span>
                    )}
                  </div>
                )}

                <div className="mt-auto pt-2.5 border-t border-slate-200/80 dark:border-slate-800/80 flex items-center justify-between gap-2 text-xs">
                  <span className="font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {svc.reachable
                      ? `Checked ${formatRelativeTime(svc.lastCheckedAt)}`
                      : 'Feed unreachable'}
                  </span>

                  <div className="flex items-center gap-2.5 shrink-0">
                    {!readOnly && (isDisrupted || matchedIncident) && onExportForX && (
                      <button
                        type="button"
                        onClick={() =>
                          onExportForX(matchedIncident ?? buildFallbackIncidentFromService(svc))
                        }
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:text-cyan-600 dark:hover:text-cyan-400 whitespace-nowrap cursor-pointer"
                      >
                        <Share2 className="w-3 h-3" />
                        <span>Export for X</span>
                      </button>
                    )}

                    {!readOnly && !(isDisrupted || matchedIncident) && onLogSpike && (
                      <button
                        type="button"
                        disabled={busyId === svc.id || flaggedIds[svc.id]}
                        onClick={() => handleQuickSpike(svc)}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 dark:text-amber-400 hover:underline disabled:opacity-60 whitespace-nowrap cursor-pointer"
                      >
                        <Flame className="w-3 h-3" />
                        <span>{flaggedIds[svc.id] ? 'Spike Logged' : 'Flag Spike'}</span>
                      </button>
                    )}

                    <a
                      href={svc.statusUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-cyan-600 dark:text-cyan-400 hover:underline whitespace-nowrap shrink-0"
                    >
                      <span>Source</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
