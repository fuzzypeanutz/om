import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  Check,
  Clock,
  Code2,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  FileText,
  Flame,
  GitCompare,
  MessageSquarePlus,
  Plus,
  RotateCcw,
  Rss,
  Search,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CreateCustomFeedPayload,
  CreateSpikePayload,
  UpdateIncidentPayload,
} from '../hooks/useLiveMonitoring';
import type {
  DashboardSnapshot,
  NewsroomIncident,
  OutageServiceCategory,
  SecEdgarFiling,
  SourceLink,
  TrackedService,
  UpstreamDependencyAlert,
  VerificationStatus,
  WordingDiffEntry,
} from '../types/infrastructure';
import {
  VERIFICATION_STATUS_META,
  WATCHLIST_CATEGORY_META,
  computeIncidentDurationMs,
  computeRepeatIncidentCounts,
  filterNewsroomArchive,
  formatDuration,
  formatLocalTimestamp,
  formatUtcTimestamp,
  isMultiDayIncident,
} from '../utils/newsroom';
import { UpstreamDependencyBanner } from './UpstreamDependencyBanner';

interface NewsroomDeskViewProps {
  newsroomIncidents: NewsroomIncident[];
  wordingDiffs: WordingDiffEntry[];
  secFilings: SecEdgarFiling[];
  upstreamAlerts: UpstreamDependencyAlert[];
  services: TrackedService[];
  hydrated: boolean;
  globalSearch: string;
  readOnly: boolean;
  rawSnapshot?: DashboardSnapshot;
  localEditsCount?: number;
  onResetLocalEdits?: () => void;
  onLogSpike?: (payload: CreateSpikePayload) => Promise<NewsroomIncident>;
  onUpdateIncident?: (id: string, patch: UpdateIncidentPayload) => Promise<NewsroomIncident>;
  onLogSecFiling?: (filingId: string) => Promise<NewsroomIncident>;
  onAddCustomFeed?: (payload: CreateCustomFeedPayload) => Promise<unknown>;
  onExportForX?: (incident: NewsroomIncident) => void;
  onGenerateThreadUpdate?: (incident: NewsroomIncident) => void;
}

const VERIFICATION_STEPS: VerificationStatus[] = [
  'unverified-spike',
  'acknowledged',
  'confirmed',
  'resolved',
];

const WATCHLIST_CATEGORIES: OutageServiceCategory[] = [
  'cloud',
  'banking',
  'telecom',
  'government',
  'healthcare',
  'ai-social',
];

const UPSTREAM_OPTIONS = ['AWS', 'Azure', 'GCP', 'Cloudflare', 'Akamai'];

export const NewsroomDeskView: React.FC<NewsroomDeskViewProps> = ({
  newsroomIncidents,
  wordingDiffs,
  secFilings,
  upstreamAlerts,
  services,
  hydrated,
  globalSearch,
  readOnly,
  rawSnapshot,
  localEditsCount = 0,
  onResetLocalEdits,
  onLogSpike,
  onUpdateIncident,
  onLogSecFiling,
  onAddCustomFeed,
  onExportForX,
  onGenerateThreadUpdate,
}) => {
  const [subTab, setSubTab] = useState<'active' | 'archive' | 'diffs' | 'sec' | 'raw'>('active');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [copiedFeedJson, setCopiedFeedJson] = useState(false);
  const [rawSection, setRawSection] = useState<
    'full' | 'services' | 'newsroomIncidents' | 'wordingDiffs' | 'secFilings' | 'incidents' | 'infrastructure'
  >('full');
  const [copiedRawJson, setCopiedRawJson] = useState(false);

  // Archive filters
  const [archiveCategory, setArchiveCategory] = useState<OutageServiceCategory | 'all'>('all');
  const [archiveStatus, setArchiveStatus] = useState<VerificationStatus | 'all'>('all');
  const [archiveWindow, setArchiveWindow] = useState<'24h' | '7d' | '30d' | 'all'>('30d');
  const [onlyRepeat, setOnlyRepeat] = useState(false);
  const [onlyMultiDay, setOnlyMultiDay] = useState(false);
  const [archiveSearch, setArchiveSearch] = useState('');

  // SEC filter
  const [secItemFilter, setSecItemFilter] = useState<'all' | '1.05' | '5.04'>('all');

  // Modals
  const [showSpikeModal, setShowSpikeModal] = useState(false);
  const [showFeedModal, setShowFeedModal] = useState(false);
  const [editingIncident, setEditingIncident] = useState<NewsroomIncident | null>(null);

  // Spike form state
  const [spikeServiceId, setSpikeServiceId] = useState('');
  const [spikeEntity, setSpikeEntity] = useState('');
  const [spikeTitle, setSpikeTitle] = useState('');
  const [spikeCategory, setSpikeCategory] = useState<OutageServiceCategory>('cloud');
  const [spikeBlast, setSpikeBlast] = useState('');
  const [spikeSourceUrl, setSpikeSourceUrl] = useState('');
  const [spikeBusy, setSpikeBusy] = useState(false);
  const [spikeError, setSpikeError] = useState<string | null>(null);

  // Custom feed form state
  const [feedName, setFeedName] = useState('');
  const [feedCategory, setFeedCategory] = useState<OutageServiceCategory>('cloud');
  const [feedFormat, setFeedFormat] = useState<'rss' | 'statuspage'>('rss');
  const [feedApiUrl, setFeedApiUrl] = useState('');
  const [feedStatusUrl, setFeedStatusUrl] = useState('');
  const [feedUpstreams, setFeedUpstreams] = useState<string[]>(['AWS']);
  const [feedBusy, setFeedBusy] = useState(false);
  const [feedError, setFeedError] = useState<string | null>(null);

  // Edit incident form state
  const [editStatus, setEditStatus] = useState<VerificationStatus>('acknowledged');
  const [editBlast, setEditBlast] = useState('');
  const [editCause, setEditCause] = useState('Undisclosed');
  const [editSources, setEditSources] = useState<SourceLink[]>([]);
  const [newSourceLabel, setNewSourceLabel] = useState('');
  const [newSourceUrl, setNewSourceUrl] = useState('');
  const [newSourceType, setNewSourceType] = useState<SourceLink['type']>('official-statement');
  const [editBusy, setEditBusy] = useState(false);

  // Live 1-second duration tick for active incidents
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // Escape closes any open modal dialog
  useEffect(() => {
    if (!showSpikeModal && !showFeedModal && !editingIncident) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowSpikeModal(false);
        setShowFeedModal(false);
        setEditingIncident(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showSpikeModal, showFeedModal, editingIncident]);

  // Close admin-only state if switching back to read-only mode
  useEffect(() => {
    if (readOnly) {
      setShowSpikeModal(false);
      setShowFeedModal(false);
      setEditingIncident(null);
      if (subTab === 'raw') setSubTab('active');
    }
  }, [readOnly, subTab]);

  const openEditModal = (inc: NewsroomIncident) => {
    if (readOnly) return;
    setEditingIncident(inc);
    setEditStatus(inc.verificationStatus);
    setEditBlast(inc.blastRadius);
    setEditCause(inc.statedRootCause || 'Undisclosed');
    setEditSources([...inc.sourceLinks]);
    setNewSourceLabel('');
    setNewSourceUrl('');
    setNewSourceType('official-statement');
  };

  const rawJsonText = useMemo(() => {
    if (readOnly || !rawSnapshot) return '';
    let target: unknown = rawSnapshot;
    if (rawSection === 'services') target = rawSnapshot.services;
    else if (rawSection === 'newsroomIncidents') target = rawSnapshot.newsroomIncidents;
    else if (rawSection === 'wordingDiffs') target = rawSnapshot.wordingDiffs;
    else if (rawSection === 'secFilings') target = rawSnapshot.secFilings;
    else if (rawSection === 'incidents') target = rawSnapshot.incidents;
    else if (rawSection === 'infrastructure') {
      target = {
        powerGrids: rawSnapshot.powerGrids,
        waterGauges: rawSnapshot.waterGauges,
        airports: rawSnapshot.airports,
      };
    }
    return JSON.stringify(target, null, 2);
  }, [readOnly, rawSnapshot, rawSection]);

  const repeatCounts = useMemo(
    () => computeRepeatIncidentCounts(newsroomIncidents),
    [newsroomIncidents]
  );

  const activeIncidents = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    return newsroomIncidents
      .filter((i) => i.verificationStatus !== 'resolved')
      .filter((i) => {
        if (!q) return true;
        return `${i.entityName} ${i.title} ${i.blastRadius} ${i.statedRootCause}`.toLowerCase().includes(q);
      });
  }, [newsroomIncidents, globalSearch]);

  const archiveIncidents = useMemo(
    () =>
      filterNewsroomArchive(newsroomIncidents, {
        category: archiveCategory,
        status: archiveStatus,
        dateWindow: archiveWindow,
        onlyRepeat,
        onlyMultiDay,
        query: `${globalSearch} ${archiveSearch}`.trim(),
        nowMs,
      }),
    [
      newsroomIncidents,
      archiveCategory,
      archiveStatus,
      archiveWindow,
      onlyRepeat,
      onlyMultiDay,
      globalSearch,
      archiveSearch,
      nowMs,
    ]
  );

  const filteredSecFilings = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    return secFilings.filter((f) => {
      if (secItemFilter !== 'all' && !f.items.includes(secItemFilter)) return false;
      if (q) {
        return `${f.companyName} ${f.ticker ?? ''} ${f.itemLabel} ${f.location ?? ''}`
          .toLowerCase()
          .includes(q);
      }
      return true;
    });
  }, [secFilings, secItemFilter, globalSearch]);

  const repeatEntitiesCount = useMemo(
    () => Object.values(repeatCounts).filter((c) => c >= 2).length,
    [repeatCounts]
  );

  const multiDayCount = useMemo(
    () => newsroomIncidents.filter((i) => isMultiDayIncident(i, nowMs)).length,
    [newsroomIncidents, nowMs]
  );

  const handleSpikeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly || !onLogSpike) return;
    setSpikeError(null);
    const matched = spikeServiceId ? services.find((s) => s.id === spikeServiceId) : undefined;
    const entityName = spikeEntity.trim() || matched?.name || '';
    if (!entityName) {
      setSpikeError('Select a tracked service or enter an organization name.');
      return;
    }
    setSpikeBusy(true);
    try {
      await onLogSpike({
        serviceId: matched?.id,
        entityName,
        title: spikeTitle.trim() || `${entityName} user outage spike reported`,
        category: matched?.category || spikeCategory,
        blastRadius: spikeBlast.trim() || 'Unspecified — monitoring reports',
        sourceUrl: spikeSourceUrl.trim() || undefined,
      });
      setShowSpikeModal(false);
      setSpikeServiceId('');
      setSpikeEntity('');
      setSpikeTitle('');
      setSpikeBlast('');
      setSpikeSourceUrl('');
      setSubTab('active');
    } catch (err) {
      setSpikeError(err instanceof Error ? err.message : 'Failed to log spike');
    } finally {
      setSpikeBusy(false);
    }
  };

  const handleFeedSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly || !onAddCustomFeed) return;
    setFeedError(null);
    if (!feedName.trim() || !feedApiUrl.trim()) {
      setFeedError('Enter a service name and an official HTTPS RSS or Statuspage JSON URL.');
      return;
    }
    setFeedBusy(true);
    try {
      await onAddCustomFeed({
        name: feedName.trim(),
        category: feedCategory,
        format: feedFormat,
        apiUrl: feedApiUrl.trim(),
        statusUrl: feedStatusUrl.trim() || feedApiUrl.trim(),
        upstreamProviders: feedUpstreams,
      });
      setShowFeedModal(false);
      setFeedName('');
      setFeedApiUrl('');
      setFeedStatusUrl('');
    } catch (err) {
      setFeedError(err instanceof Error ? err.message : 'Could not verify feed URL');
    } finally {
      setFeedBusy(false);
    }
  };

  const handleAddEditSource = () => {
    const url = newSourceUrl.trim();
    if (!url.startsWith('https://') && !url.startsWith('http://')) return;
    setEditSources((prev) => [
      ...prev,
      {
        label: newSourceLabel.trim() || 'Primary Source',
        url,
        type: newSourceType,
      },
    ]);
    setNewSourceLabel('');
    setNewSourceUrl('');
  };

  const handleEditSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly || !editingIncident || !onUpdateIncident) return;
    setEditBusy(true);
    try {
      await onUpdateIncident(editingIncident.id, {
        verificationStatus: editStatus,
        blastRadius: editBlast.trim() || editingIncident.blastRadius,
        statedRootCause: editCause.trim() || 'Undisclosed',
        sourceLinks: editSources,
      });
      setEditingIncident(null);
    } finally {
      setEditBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header + Reporter Quick Actions (Admin-Only) */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            {readOnly ? 'Verified Outage & SEC 8-K Log' : 'Breaking-News Reporter Desk'}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {readOnly
              ? 'Read-only verified incident data from /data/outages.json — official vendor statuses, wording diffs, and SEC Form 8-K disclosures'
              : 'Local-only reporter triage, live UTC/local timelines, raw snapshot inspector, SEC Form 8-K (Items 1.05 & 5.04), and zero-speculation X export'}
          </p>
        </div>

        {!readOnly && (
          <div className="flex flex-wrap items-center gap-2">
            {localEditsCount > 0 && onResetLocalEdits && (
              <button
                type="button"
                onClick={onResetLocalEdits}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset Local Edits ({localEditsCount})
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowFeedModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B111E] text-slate-700 dark:text-slate-200 hover:border-cyan-500/50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Rss className="w-3.5 h-3.5 text-cyan-500" />
              Add RSS / JSON Feed
            </button>
            <button
              type="button"
              onClick={() => setShowSpikeModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 text-slate-950 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Log Spike Alert
            </button>
          </div>
        )}
      </div>

      {/* Upstream Dependency Alert Banner */}
      <UpstreamDependencyBanner alerts={upstreamAlerts} />

      {/* Segmented Sub-Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => setSubTab('active')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'active'
                ? 'bg-cyan-500/15 border-cyan-500/45 text-cyan-700 dark:text-cyan-300'
                : 'bg-white dark:bg-[#0B111E] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            <Flame className="w-3.5 h-3.5" />
            {readOnly ? 'Active Outages' : 'Active Desk'}
            <span className="font-mono-tabular text-[11px] opacity-80">{activeIncidents.length}</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('archive')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'archive'
                ? 'bg-cyan-500/15 border-cyan-500/45 text-cyan-700 dark:text-cyan-300'
                : 'bg-white dark:bg-[#0B111E] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            <Archive className="w-3.5 h-3.5" />
            Incident Archive
            <span className="font-mono-tabular text-[11px] opacity-80">{newsroomIncidents.length}</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('diffs')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'diffs'
                ? 'bg-cyan-500/15 border-cyan-500/45 text-cyan-700 dark:text-cyan-300'
                : 'bg-white dark:bg-[#0B111E] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            <GitCompare className="w-3.5 h-3.5" />
            Wording Diffs
            <span className="font-mono-tabular text-[11px] opacity-80">{wordingDiffs.length}</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('sec')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'sec'
                ? 'bg-cyan-500/15 border-cyan-500/45 text-cyan-700 dark:text-cyan-300'
                : 'bg-white dark:bg-[#0B111E] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            SEC 8-K Filings (1.05 / 5.04)
            <span className="font-mono-tabular text-[11px] opacity-80">{secFilings.length}</span>
          </button>

          {!readOnly && rawSnapshot && (
            <button
              type="button"
              onClick={() => setSubTab('raw')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                subTab === 'raw'
                  ? 'bg-amber-500/15 border-amber-500/45 text-amber-700 dark:text-amber-300'
                  : 'bg-white dark:bg-[#0B111E] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              <Code2 className="w-3.5 h-3.5" />
              Raw Snapshot
            </button>
          )}
        </div>

        <div className="flex items-center gap-4 text-xs text-slate-500 dark:text-slate-400">
          <span>
            Repeat entities (2+):{' '}
            <strong className="font-mono-tabular text-slate-900 dark:text-white">{repeatEntitiesCount}</strong>
          </span>
          <span>
            Multi-day (24h+):{' '}
            <strong className="font-mono-tabular text-slate-900 dark:text-white">{multiDayCount}</strong>
          </span>
        </div>
      </div>

      {/* ================= ACTIVE DESK TAB ================= */}
      {subTab === 'active' && (
        <div className="space-y-4">
          {!hydrated ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B111E] p-10 text-center text-xs text-slate-500 dark:text-slate-400">
              Syncing live vendor status feeds, RSS feeds, IODA routing telemetry, and SEC EDGAR Form 8-K disclosures…
            </div>
          ) : activeIncidents.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B111E] p-10 text-center space-y-2">
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                No Active Unresolved Incidents
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {readOnly
                  ? 'All monitored feeds are currently operational in the latest /data/outages.json snapshot. Inspect past events in the Incident Archive.'
                  : 'All monitored feeds are currently operational. Log a manual spike alert or inspect past events in the Incident Archive.'}
              </p>
            </div>
          ) : (
            <div className="space-y-3.5">
              {activeIncidents.map((inc) => {
                const verif = VERIFICATION_STATUS_META[inc.verificationStatus];
                const durationMs = computeIncidentDurationMs(inc, nowMs);
                const multiDay = isMultiDayIncident(inc, nowMs);
                const entityKey = (inc.serviceId || inc.entityName).toLowerCase().trim();
                const repeatCount = repeatCounts[entityKey] || 1;
                const catLabel = WATCHLIST_CATEGORY_META[inc.category]?.shortLabel ?? inc.category;

                return (
                  <article
                    key={inc.id}
                    data-testid="newsroom-incident-card"
                    className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B111E] p-4 space-y-3.5"
                  >
                    {/* Top Row: Status + Entity + Live Duration + Primary Export Action */}
                    <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded border text-[11px] font-semibold ${verif.toneClass}`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${verif.dotClass}`} />
                            {verif.label}
                          </span>
                          {typeof inc.severityScore === 'number' && inc.severityScore > 0 && (
                            <span
                              className={`text-[11px] font-mono-tabular font-bold ${
                                inc.severityScore >= 80
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : inc.severityScore >= 55
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : 'text-sky-600 dark:text-sky-400'
                              }`}
                            >
                              Severity {inc.severityScore}/100
                            </span>
                          )}
                          <span className="text-xs text-slate-500 dark:text-slate-400">
                            {catLabel}
                            {inc.secItem ? ` · SEC Form 8-K Item ${inc.secItem}` : ''}
                            {inc.upstreamProviders.length > 0
                              ? ` · Upstream: ${inc.upstreamProviders.join(', ')}`
                              : ''}
                          </span>
                          {repeatCount >= 2 && (
                            <span className="text-[11px] font-mono-tabular font-semibold text-amber-600 dark:text-amber-400">
                              · {repeatCount}x logged
                            </span>
                          )}
                          {multiDay && (
                            <span className="text-[11px] font-mono-tabular font-semibold text-rose-600 dark:text-rose-400">
                              · Multi-day
                            </span>
                          )}
                        </div>
                        <h2 className="text-sm font-bold text-slate-900 dark:text-white leading-snug">
                          {inc.entityName} — {inc.title}
                        </h2>
                        {inc.latestWordingDiff && (
                          <div className="mt-1.5 rounded-lg border border-cyan-500/30 bg-cyan-500/5 px-2.5 py-1.5 text-[11px] text-slate-700 dark:text-slate-300 space-y-0.5">
                            <div className="font-semibold text-cyan-700 dark:text-cyan-300">
                              Official Wording Diff Detected ({formatUtcTimestamp(inc.latestWordingDiff.detectedAt)})
                            </div>
                            <div className="line-through opacity-70">{inc.latestWordingDiff.previousText}</div>
                            <div className="font-medium text-slate-900 dark:text-white">{inc.latestWordingDiff.currentText}</div>
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-mono-tabular font-semibold text-slate-800 dark:text-slate-100">
                          <Clock className="w-3.5 h-3.5 text-cyan-500" />
                          <span>{formatDuration(durationMs)}</span>
                        </div>
                        {!readOnly && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditModal(inc)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-cyan-500/50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              Edit Details
                            </button>
                            {onGenerateThreadUpdate && (
                              <button
                                type="button"
                                onClick={() => onGenerateThreadUpdate(inc)}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-cyan-500/50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                              >
                                <MessageSquarePlus className="w-3.5 h-3.5 text-cyan-500" />
                                Generate Thread Update
                              </button>
                            )}
                            {onExportForX && (
                              <button
                                type="button"
                                onClick={() => onExportForX(inc)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 text-slate-950 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                              >
                                <Share2 className="w-3.5 h-3.5" />
                                Export for X
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>

                    {/* Structured Fields: Blast Radius + Stated Root Cause */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs pt-1 border-t border-slate-200/70 dark:border-slate-800/70">
                      <div>
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          Blast Radius (Regions / Features)
                        </span>
                        <p className="text-slate-800 dark:text-slate-200 mt-0.5">{inc.blastRadius}</p>
                      </div>
                      <div>
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          Stated Root Cause
                        </span>
                        <p className="text-slate-800 dark:text-slate-200 mt-0.5">
                          {inc.statedRootCause || 'Undisclosed'}
                        </p>
                      </div>
                    </div>

                    {/* Auto-Tracked UTC & Local Timeline */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-[11px] font-mono-tabular pt-2 border-t border-slate-200/70 dark:border-slate-800/70">
                      <div>
                        <div className="text-slate-500 dark:text-slate-400 font-sans font-semibold">
                          First Detected
                        </div>
                        <div className="text-slate-900 dark:text-slate-100 mt-0.5">
                          {formatUtcTimestamp(inc.firstDetectedAt)}
                        </div>
                        <div className="text-slate-500 dark:text-slate-400">
                          {formatLocalTimestamp(inc.firstDetectedAt)}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500 dark:text-slate-400 font-sans font-semibold">
                          Officially Acknowledged
                        </div>
                        <div className="text-slate-900 dark:text-slate-100 mt-0.5">
                          {formatUtcTimestamp(inc.acknowledgedAt)}
                        </div>
                        <div className="text-slate-500 dark:text-slate-400">
                          {inc.acknowledgedAt ? formatLocalTimestamp(inc.acknowledgedAt) : '—'}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500 dark:text-slate-400 font-sans font-semibold">
                          Resolved
                        </div>
                        <div className="text-slate-900 dark:text-slate-100 mt-0.5">
                          {formatUtcTimestamp(inc.resolvedAt)}
                        </div>
                        <div className="text-slate-500 dark:text-slate-400">
                          {inc.resolvedAt ? formatLocalTimestamp(inc.resolvedAt) : 'Active'}
                        </div>
                      </div>
                    </div>

                    {/* Bottom Row: Primary Source Links (+ Quick Status Transition in Admin Mode Only) */}
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5 pt-2.5 border-t border-slate-200/70 dark:border-slate-800/70">
                      {!readOnly && onUpdateIncident ? (
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mr-1">
                            Set Status:
                          </span>
                          {VERIFICATION_STEPS.map((st) => {
                            const isCur = inc.verificationStatus === st;
                            return (
                              <button
                                key={st}
                                type="button"
                                disabled={isCur}
                                onClick={() => {
                                  onUpdateIncident(inc.id, { verificationStatus: st }).catch(() => {});
                                }}
                                className={`px-2 py-1 rounded-lg text-[11px] font-medium border transition-colors whitespace-nowrap cursor-pointer disabled:cursor-default ${
                                  isCur
                                    ? VERIFICATION_STATUS_META[st].toneClass
                                    : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-slate-400 dark:hover:border-slate-600'
                                }`}
                              >
                                {VERIFICATION_STATUS_META[st].label}
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          Verified Primary Sources:
                        </span>
                      )}

                      <div className="flex items-center gap-3 flex-wrap">
                        {inc.sourceLinks.map((src) => (
                          <a
                            key={src.url}
                            href={src.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs font-medium text-cyan-600 dark:text-cyan-400 hover:underline whitespace-nowrap"
                          >
                            <span>{src.label}</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        ))}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ================= FILTERABLE INCIDENT ARCHIVE TAB ================= */}
      {subTab === 'archive' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={archiveSearch}
                onChange={(e) => setArchiveSearch(e.target.value)}
                placeholder="Filter archive by company, cause, region..."
                aria-label="Search incident archive"
                className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B111E] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-cyan-500 w-64"
              />
            </div>

            <select
              aria-label="Archive category filter"
              value={archiveCategory}
              onChange={(e) => setArchiveCategory(e.target.value as OutageServiceCategory | 'all')}
              className="text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B111E] text-slate-700 dark:text-slate-200 px-2.5 py-1.5 focus:outline-none focus:border-cyan-500"
            >
              <option value="all">All Categories</option>
              {WATCHLIST_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {WATCHLIST_CATEGORY_META[c].label}
                </option>
              ))}
            </select>

            <select
              aria-label="Archive verification status filter"
              value={archiveStatus}
              onChange={(e) => setArchiveStatus(e.target.value as VerificationStatus | 'all')}
              className="text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B111E] text-slate-700 dark:text-slate-200 px-2.5 py-1.5 focus:outline-none focus:border-cyan-500"
            >
              <option value="all">All Statuses</option>
              {VERIFICATION_STEPS.map((st) => (
                <option key={st} value={st}>
                  {VERIFICATION_STATUS_META[st].label}
                </option>
              ))}
            </select>

            <select
              aria-label="Archive date range"
              value={archiveWindow}
              onChange={(e) => setArchiveWindow(e.target.value as '24h' | '7d' | '30d' | 'all')}
              className="text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B111E] text-slate-700 dark:text-slate-200 px-2.5 py-1.5 focus:outline-none focus:border-cyan-500"
            >
              <option value="24h">Past 24 Hours</option>
              <option value="7d">Past 7 Days</option>
              <option value="30d">Past 30 Days</option>
              <option value="all">All Time</option>
            </select>

            <button
              type="button"
              onClick={() => setOnlyRepeat((v) => !v)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                onlyRepeat
                  ? 'bg-amber-500/15 border-amber-500/45 text-amber-700 dark:text-amber-300'
                  : 'bg-white dark:bg-[#0B111E] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              Repeat Outages (2+)
            </button>

            <button
              type="button"
              onClick={() => setOnlyMultiDay((v) => !v)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                onlyMultiDay
                  ? 'bg-rose-500/15 border-rose-500/45 text-rose-700 dark:text-rose-300'
                  : 'bg-white dark:bg-[#0B111E] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              Multi-Day (24h+)
            </button>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B111E] overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[880px]">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4 font-semibold">Entity & Incident</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold">Detected (UTC)</th>
                  <th className="py-3 px-4 font-semibold">Duration</th>
                  <th className="py-3 px-4 font-semibold">Stated Cause</th>
                  <th className="py-3 px-4 font-semibold text-right">
                    {readOnly ? 'Primary Source' : 'Actions'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/70 text-xs">
                {archiveIncidents.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-500 dark:text-slate-400">
                      No archived incidents match your active filters.
                    </td>
                  </tr>
                ) : (
                  archiveIncidents.map((inc) => {
                    const verif = VERIFICATION_STATUS_META[inc.verificationStatus];
                    const durMs = computeIncidentDurationMs(inc, nowMs);
                    const multiDay = isMultiDayIncident(inc, nowMs);
                    const key = (inc.serviceId || inc.entityName).toLowerCase().trim();
                    const reps = repeatCounts[key] || 1;

                    return (
                      <tr key={inc.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-900/40">
                        <td className="py-3 px-4 max-w-xs">
                          <div className="font-semibold text-slate-900 dark:text-white">
                            {inc.entityName}
                            {reps >= 2 && (
                              <span className="ml-2 font-mono-tabular text-[11px] text-amber-600 dark:text-amber-400">
                                ({reps}x)
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-600 dark:text-slate-400 line-clamp-1">
                            {inc.title}
                          </div>
                          <div className="text-[11px] text-slate-400 dark:text-slate-500">
                            {WATCHLIST_CATEGORY_META[inc.category]?.shortLabel} · {inc.blastRadius}
                          </div>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded border text-[11px] font-semibold ${verif.toneClass}`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${verif.dotClass}`} />
                            {verif.label}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-mono-tabular whitespace-nowrap text-slate-700 dark:text-slate-300">
                          <div>{formatUtcTimestamp(inc.firstDetectedAt)}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {formatLocalTimestamp(inc.firstDetectedAt)}
                          </div>
                        </td>
                        <td className="py-3 px-4 font-mono-tabular whitespace-nowrap">
                          <div
                            className={`font-semibold ${
                              multiDay
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-slate-800 dark:text-slate-200'
                            }`}
                          >
                            {formatDuration(durMs)}
                          </div>
                          {multiDay && (
                            <div className="text-[10px] font-sans uppercase text-rose-500 font-semibold">
                              Multi-day blackout
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-slate-600 dark:text-slate-300 max-w-[180px] truncate">
                          {inc.statedRootCause || 'Undisclosed'}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          {readOnly ? (
                            inc.sourceLinks[0] ? (
                              <a
                                href={inc.sourceLinks[0].url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-xs font-medium text-cyan-600 dark:text-cyan-400 hover:underline"
                              >
                                <span>Source</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )
                          ) : (
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => openEditModal(inc)}
                                className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-cyan-500 cursor-pointer"
                              >
                                Edit
                              </button>
                              {onGenerateThreadUpdate && (
                                <button
                                  type="button"
                                  onClick={() => onGenerateThreadUpdate(inc)}
                                  className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-cyan-500 cursor-pointer"
                                >
                                  Thread
                                </button>
                              )}
                              {onExportForX && (
                                <button
                                  type="button"
                                  onClick={() => onExportForX(inc)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border border-cyan-500/35 hover:bg-cyan-500/25 cursor-pointer"
                                >
                                  <Share2 className="w-3 h-3" />
                                  Export X
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================= SEC EDGAR FORM 8-K TAB ================= */}
      {subTab === 'sec' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              {(
                [
                  { id: 'all', label: `All 8-K (${secFilings.length})` },
                  {
                    id: '1.05',
                    label: `Item 1.05 Cybersecurity (${secFilings.filter((f) => f.items.includes('1.05')).length})`,
                  },
                  {
                    id: '5.04',
                    label: `Item 5.04 Benefit Blackouts (${secFilings.filter((f) => f.items.includes('5.04')).length})`,
                  },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSecItemFilter(tab.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    secItemFilter === tab.id
                      ? 'bg-cyan-500/15 border-cyan-500/45 text-cyan-700 dark:text-cyan-300'
                      : 'bg-white dark:bg-[#0B111E] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <a
              href="https://www.sec.gov/edgar/search/"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs font-medium text-cyan-600 dark:text-cyan-400 hover:underline whitespace-nowrap"
            >
              <span>SEC EDGAR Full-Text Search</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B111E] overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[820px]">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4 font-semibold">Company / Ticker</th>
                  <th className="py-3 px-4 font-semibold">SEC 8-K Item</th>
                  <th className="py-3 px-4 font-semibold">Location</th>
                  <th className="py-3 px-4 font-semibold">Filed Date</th>
                  <th className="py-3 px-4 font-semibold text-right">
                    {readOnly ? 'Official Filing' : 'Filing & Desk Actions'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/70 text-xs">
                {filteredSecFilings.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-slate-500 dark:text-slate-400">
                      {hydrated
                        ? 'No SEC Form 8-K Item 1.05 or 5.04 filings match the current filter.'
                        : 'Querying live SEC EDGAR Form 8-K database…'}
                    </td>
                  </tr>
                ) : (
                  filteredSecFilings.map((f) => {
                    const is105 = f.items.includes('1.05');
                    return (
                      <tr key={f.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-900/40">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900 dark:text-white">
                            {f.companyName}
                            {f.ticker && (
                              <span className="ml-2 font-mono-tabular text-xs text-cyan-600 dark:text-cyan-400">
                                ${f.ticker}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400">
                            CIK {f.cik} · Acc {f.accessionNumber}
                          </div>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded border text-[11px] font-semibold ${
                              is105
                                ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/35'
                                : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35'
                            }`}
                          >
                            {is105 ? 'Item 1.05 · Cyber Incident' : 'Item 5.04 · Benefit Blackout'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {f.location || f.stateCode || 'United States'}
                        </td>
                        <td className="py-3 px-4 font-mono-tabular whitespace-nowrap text-slate-700 dark:text-slate-300">
                          {f.filedAt.slice(0, 10)}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-3">
                            <a
                              href={f.filingUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-medium text-cyan-600 dark:text-cyan-400 hover:underline"
                            >
                              <span>SEC Filing</span>
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                            {!readOnly && onLogSecFiling && onExportForX && (
                              <button
                                type="button"
                                onClick={() => {
                                  onLogSecFiling(f.id)
                                    .then((inc) => onExportForX(inc))
                                    .catch(() => {});
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border border-cyan-500/35 hover:bg-cyan-500/25 cursor-pointer"
                              >
                                <Share2 className="w-3 h-3" />
                                Export X
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================= WORDING DIFFS TAB ================= */}
      {subTab === 'diffs' && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B111E] overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200/80 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Official Vendor Wording Diffs
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Tracks quiet vendor edits to status notes, incident titles, and blast radius across 5-minute GitHub Actions snapshots
              </p>
            </div>
            <span className="font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
              {wordingDiffs.length} recorded edit{wordingDiffs.length === 1 ? '' : 's'}
            </span>
          </div>

          {wordingDiffs.length === 0 ? (
            <div className="p-10 text-center space-y-1.5">
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                No Official Wording Edits Detected Yet
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-lg mx-auto">
                Each scheduled run of <code className="font-mono">scripts/fetch_outages.js</code> compares every official status note and active incident title against the previous <code className="font-mono">public/data/outages.json</code> snapshot and logs any wording changes here.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200/70 dark:divide-slate-800/70">
              {wordingDiffs.map((diff) => (
                <div key={diff.id} className="p-4 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-slate-900 dark:text-white">{diff.entityName}</span>
                      <span className="font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400">
                        · {diff.field}
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400">
                        {formatUtcTimestamp(diff.detectedAt)}
                      </span>
                      {diff.sourceUrl && (
                        <a
                          href={diff.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-medium text-cyan-600 dark:text-cyan-400 hover:underline"
                        >
                          <span>Source</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                    <div className="rounded-xl border border-rose-500/25 bg-rose-500/5 p-2.5">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400">
                        Previous Official Wording
                      </div>
                      <p className="text-slate-700 dark:text-slate-300 mt-1">{diff.previousText}</p>
                    </div>
                    <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-2.5">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                        Updated Official Wording
                      </div>
                      <p className="text-slate-900 dark:text-white mt-1">{diff.currentText}</p>
                    </div>
                  </div>
                  {(diff.addedTerms.length > 0 || diff.removedTerms.length > 0) && (
                    <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono-tabular">
                      {diff.addedTerms.length > 0 && (
                        <span className="text-emerald-700 dark:text-emerald-400">
                          Added: +{diff.addedTerms.join(', +')}
                        </span>
                      )}
                      {diff.removedTerms.length > 0 && (
                        <span className="text-rose-600 dark:text-rose-400">
                          Removed: -{diff.removedTerms.join(', -')}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ================= RAW SNAPSHOT INSPECTOR TAB (ADMIN-ONLY) ================= */}
      {!readOnly && subTab === 'raw' && rawSnapshot && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B111E] overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200/80 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Raw Static Snapshot Inspector (/data/outages.json)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Unmodified JSON generated by <code className="font-mono">{rawSnapshot.generatedBy || 'scripts/fetch_outages.js'}</code> · Generated {formatUtcTimestamp(rawSnapshot.timestamp)} · Read-only audit view
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Select raw snapshot JSON section"
                value={rawSection}
                onChange={(e) =>
                  setRawSection(
                    e.target.value as
                      | 'full'
                      | 'services'
                      | 'newsroomIncidents'
                      | 'wordingDiffs'
                      | 'secFilings'
                      | 'incidents'
                      | 'infrastructure'
                  )
                }
                className="text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 px-2.5 py-1.5"
              >
                <option value="full">Full Snapshot</option>
                <option value="services">Services ({rawSnapshot.services.length})</option>
                <option value="newsroomIncidents">Newsroom Incidents ({rawSnapshot.newsroomIncidents.length})</option>
                <option value="wordingDiffs">Wording Diffs ({rawSnapshot.wordingDiffs.length})</option>
                <option value="secFilings">SEC 8-K Filings ({rawSnapshot.secFilings.length})</option>
                <option value="incidents">Federal Incidents ({rawSnapshot.incidents.length})</option>
                <option value="infrastructure">Power, Water &amp; FAA</option>
              </select>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(rawJsonText).catch(() => {});
                  setCopiedRawJson(true);
                  setTimeout(() => setCopiedRawJson(false), 2000);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-cyan-500/50 cursor-pointer"
              >
                {copiedRawJson ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedRawJson ? 'Copied JSON' : 'Copy JSON'}
              </button>
              <a
                href="/data/outages.json"
                download="outages.json"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 text-slate-950 transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                Download JSON
              </a>
            </div>
          </div>
          <pre
            data-testid="raw-snapshot-viewer"
            className="p-4 text-[11px] font-mono text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-slate-950/70 overflow-auto max-h-[600px] leading-relaxed"
          >
            {rawJsonText}
          </pre>
        </div>
      )}

      {/* ================= LOG SPIKE ALERT MODAL (ADMIN-ONLY) ================= */}
      {!readOnly && showSpikeModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-[2px] p-4"
          onClick={() => setShowSpikeModal(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Log Spike Alert"
        >
          <form
            onSubmit={handleSpikeSubmit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B111E] p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Log Manual or API Spike Alert
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Starts strictly as &ldquo;Unverified Spike&rdquo; with Root Cause set to &ldquo;Undisclosed&rdquo;
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowSpikeModal(false)}
                aria-label="Close Log Spike dialog"
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {spikeError && (
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-300">
                {spikeError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="spike-service" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Tracked Service (Optional)
                </label>
                <select
                  id="spike-service"
                  value={spikeServiceId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setSpikeServiceId(id);
                    const found = services.find((s) => s.id === id);
                    if (found) {
                      setSpikeEntity(found.name);
                      setSpikeCategory(found.category);
                    }
                  }}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                >
                  <option value="">Custom Entity / Bank / ISP</option>
                  {services.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label htmlFor="spike-category" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Watchlist Category
                </label>
                <select
                  id="spike-category"
                  value={spikeCategory}
                  onChange={(e) => setSpikeCategory(e.target.value as OutageServiceCategory)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                >
                  {WATCHLIST_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {WATCHLIST_CATEGORY_META[c].label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-1">
              <label htmlFor="spike-entity" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Service / Entity Name
              </label>
              <input
                id="spike-entity"
                type="text"
                required
                value={spikeEntity}
                onChange={(e) => setSpikeEntity(e.target.value)}
                placeholder="e.g. Fidelity NetBenefits, Chase Mobile, AT&T Wireless"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="spike-title" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Spike Headline
              </label>
              <input
                id="spike-title"
                type="text"
                value={spikeTitle}
                onChange={(e) => setSpikeTitle(e.target.value)}
                placeholder="e.g. Login & wire transfer failures reported across U.S. East"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="spike-blast" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Observed Blast Radius (Regions / Features)
              </label>
              <input
                id="spike-blast"
                type="text"
                value={spikeBlast}
                onChange={(e) => setSpikeBlast(e.target.value)}
                placeholder="e.g. Mobile app login & ACH transfers (East Coast)"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="spike-url" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Primary Source / Reference URL (Optional)
              </label>
              <input
                id="spike-url"
                type="url"
                value={spikeSourceUrl}
                onChange={(e) => setSpikeSourceUrl(e.target.value)}
                placeholder="https://status.example.com/"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3 text-[11px] text-slate-600 dark:text-slate-400 space-y-1">
              <div className="font-semibold text-slate-800 dark:text-slate-200">
                Zero-Cost Static Mode (Cloudflare Pages)
              </div>
              <p>
                Manual spike alerts and triage edits are saved locally in your browser on top of the static <code className="font-mono">/data/outages.json</code> snapshot with zero server or per-visitor API calls.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowSpikeModal(false)}
                className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={spikeBusy}
                className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 text-slate-950 disabled:opacity-50 cursor-pointer"
              >
                {spikeBusy ? 'Logging…' : 'Log Unverified Spike'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ================= ADD CUSTOM RSS / JSON FEED MODAL (ADMIN-ONLY) ================= */}
      {!readOnly && showFeedModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-[2px] p-4"
          onClick={() => setShowFeedModal(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Add Official Status Page RSS or JSON Feed"
        >
          <form
            onSubmit={handleFeedSubmit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B111E] p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Add Official Status RSS or JSON Feed
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Zero browser polling — generate a verified entry for <code className="font-mono">config/custom-feeds.json</code> polled every 5 min by GitHub Actions
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowFeedModal(false)}
                aria-label="Close Add Feed dialog"
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {feedError && (
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-300">
                {feedError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="feed-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Service Name
                </label>
                <input
                  id="feed-name"
                  type="text"
                  required
                  value={feedName}
                  onChange={(e) => setFeedName(e.target.value)}
                  placeholder="e.g. AWS US-East-1 EC2"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="feed-format" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Feed Format
                </label>
                <select
                  id="feed-format"
                  value={feedFormat}
                  onChange={(e) => setFeedFormat(e.target.value as 'rss' | 'statuspage')}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                >
                  <option value="rss">RSS / Atom XML Feed</option>
                  <option value="statuspage">Statuspage v2 summary.json</option>
                </select>
              </div>
            </div>

            <div className="space-y-1">
              <label htmlFor="feed-category" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Watchlist Category
              </label>
              <select
                id="feed-category"
                value={feedCategory}
                onChange={(e) => setFeedCategory(e.target.value as OutageServiceCategory)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              >
                {WATCHLIST_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {WATCHLIST_CATEGORY_META[c].label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="feed-api-url" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Official RSS / JSON Endpoint URL
              </label>
              <input
                id="feed-api-url"
                type="url"
                required
                value={feedApiUrl}
                onChange={(e) => setFeedApiUrl(e.target.value)}
                placeholder="https://status.example.com/history.rss or .../api/v2/summary.json"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="feed-status-url" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Public Status Page URL (Optional)
              </label>
              <input
                id="feed-status-url"
                type="url"
                value={feedStatusUrl}
                onChange={(e) => setFeedStatusUrl(e.target.value)}
                placeholder="https://status.example.com/"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Upstream Cloud / CDN Dependencies
              </span>
              <div className="flex flex-wrap gap-1.5">
                {UPSTREAM_OPTIONS.map((prov) => {
                  const active = feedUpstreams.includes(prov);
                  return (
                    <button
                      key={prov}
                      type="button"
                      onClick={() =>
                        setFeedUpstreams((prev) =>
                          prev.includes(prov) ? prev.filter((p) => p !== prov) : [...prev, prov]
                        )
                      }
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium border cursor-pointer ${
                        active
                          ? 'bg-cyan-500/15 border-cyan-500/45 text-cyan-700 dark:text-cyan-300'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {prov}
                    </button>
                  );
                })}
              </div>
            </div>

            {feedName.trim() && feedApiUrl.trim().startsWith('https://') && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                    Entry for <code className="font-mono">config/custom-feeds.json</code>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const entry = JSON.stringify(
                        {
                          id: `custom-${feedName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`,
                          name: feedName.trim(),
                          category: feedCategory,
                          format: feedFormat,
                          apiUrl: feedApiUrl.trim(),
                          statusUrl: feedStatusUrl.trim() || feedApiUrl.trim(),
                          upstreamProviders: feedUpstreams,
                        },
                        null,
                        2
                      );
                      navigator.clipboard?.writeText(entry).catch(() => {});
                      setCopiedFeedJson(true);
                      setTimeout(() => setCopiedFeedJson(false), 2000);
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-cyan-600 dark:text-cyan-400 hover:underline cursor-pointer"
                  >
                    {copiedFeedJson ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    {copiedFeedJson ? 'Copied JSON' : 'Copy JSON'}
                  </button>
                </div>
                <pre className="text-[10px] font-mono text-slate-700 dark:text-slate-300 overflow-x-auto">
{JSON.stringify(
  {
    id: `custom-${feedName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`,
    name: feedName.trim(),
    category: feedCategory,
    format: feedFormat,
    apiUrl: feedApiUrl.trim(),
    statusUrl: feedStatusUrl.trim() || feedApiUrl.trim(),
    upstreamProviders: feedUpstreams,
  },
  null,
  2
)}
                </pre>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowFeedModal(false)}
                className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={feedBusy}
                className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 text-slate-950 disabled:opacity-50 cursor-pointer"
              >
                {feedBusy ? 'Saving…' : 'Save Feed Config'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ================= EDIT INCIDENT DETAILS MODAL (ADMIN-ONLY) ================= */}
      {!readOnly && editingIncident && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-[2px] p-4"
          onClick={() => setEditingIncident(null)}
          role="dialog"
          aria-modal="true"
          aria-label={`Edit incident — ${editingIncident.entityName}`}
        >
          <form
            onSubmit={handleEditSave}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B111E] p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Edit Incident Record — {editingIncident.entityName}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Changing verification status automatically stamps UTC/local Acknowledged and Resolved times
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingIncident(null)}
                aria-label="Close Edit Incident dialog"
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="edit-verif-status" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Verification Status
              </label>
              <select
                id="edit-verif-status"
                value={editStatus}
                onChange={(e) => setEditStatus(e.target.value as VerificationStatus)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              >
                {VERIFICATION_STEPS.map((st) => (
                  <option key={st} value={st}>
                    {VERIFICATION_STATUS_META[st].label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="edit-blast" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Blast Radius (Regions / Features Affected)
              </label>
              <input
                id="edit-blast"
                type="text"
                value={editBlast}
                onChange={(e) => setEditBlast(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="edit-cause" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Stated Root Cause (Only Official Statements)
                </label>
                <button
                  type="button"
                  onClick={() => setEditCause('Undisclosed')}
                  className="text-[11px] font-medium text-cyan-600 dark:text-cyan-400 hover:underline cursor-pointer"
                >
                  Reset to Undisclosed
                </button>
              </div>
              <input
                id="edit-cause"
                type="text"
                value={editCause}
                onChange={(e) => setEditCause(e.target.value)}
                placeholder="Undisclosed"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>

            {/* Source Links List */}
            <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <span className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                Primary Source Links ({editSources.length})
              </span>
              {editSources.length > 0 && (
                <div className="space-y-1.5">
                  {editSources.map((src, i) => (
                    <div
                      key={`${src.url}-${i}`}
                      className="flex items-center justify-between gap-2 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 px-3 py-1.5"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-slate-800 dark:text-slate-200 truncate">
                          {src.label}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 truncate">{src.url}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setEditSources((prev) => prev.filter((_, idx) => idx !== i))}
                        aria-label={`Remove source ${src.label}`}
                        className="p-1 text-slate-400 hover:text-rose-500 cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <input
                  type="text"
                  value={newSourceLabel}
                  onChange={(e) => setNewSourceLabel(e.target.value)}
                  placeholder="Label (e.g. SEC 8-K)"
                  className="sm:col-span-4 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                />
                <input
                  type="url"
                  value={newSourceUrl}
                  onChange={(e) => setNewSourceUrl(e.target.value)}
                  placeholder="https://..."
                  className="sm:col-span-5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100"
                />
                <select
                  aria-label="New source link type"
                  value={newSourceType}
                  onChange={(e) => setNewSourceType(e.target.value as SourceLink['type'])}
                  className="sm:col-span-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                >
                  <option value="status-page">Status Page</option>
                  <option value="sec-filing">SEC Filing</option>
                  <option value="official-statement">Statement</option>
                  <option value="federal-feed">Federal Feed</option>
                </select>
              </div>
              <button
                type="button"
                onClick={handleAddEditSource}
                className="text-xs font-semibold text-cyan-600 dark:text-cyan-400 hover:underline cursor-pointer"
              >
                + Attach Primary Source URL
              </button>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setEditingIncident(null)}
                className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={editBusy}
                className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 text-slate-950 disabled:opacity-50 cursor-pointer"
              >
                {editBusy ? 'Saving…' : 'Save Incident Record'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
