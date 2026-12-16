import React, { useEffect } from 'react';
import {
  AlertTriangle,
  Clock,
  ExternalLink,
  MapPin,
  Share2,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { NewsroomIncident, USIncident } from '../types/infrastructure';
import { CATEGORY_META, formatRelativeTime } from '../utils/monitoring';

interface IncidentDetailDrawerProps {
  incident: USIncident | null;
  onClose: () => void;
  onExportForX?: (incident: NewsroomIncident) => void;
}

const SEVERITY_BADGE: Record<string, string> = {
  critical: 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/35',
  high: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35',
  elevated: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/35',
  advisory: 'bg-slate-500/15 text-slate-600 dark:text-slate-300 border-slate-500/35',
};

function toNewsroomExportIncident(inc: USIncident): NewsroomIncident {
  const isTelemetrySpike = inc.category === 'internet';
  return {
    id: `federal-${inc.id}`,
    entityName: `${inc.source} (${inc.stateCode})`,
    title: inc.title,
    category: isTelemetrySpike ? 'telecom' : 'government',
    verificationStatus: isTelemetrySpike ? 'unverified-spike' : 'confirmed',
    origin: isTelemetrySpike ? 'ioda-spike' : 'status-feed',
    firstDetectedAt: inc.startedAt,
    acknowledgedAt: isTelemetrySpike ? null : inc.updatedAt,
    resolvedAt: null,
    blastRadius: `${inc.location} (${inc.stateName})`,
    statedRootCause: 'Undisclosed',
    upstreamProviders: [],
    sourceLinks: [
      {
        label: inc.source,
        url: inc.sourceUrl,
        type: 'federal-feed',
      },
    ],
    notes: inc.summary,
    updatedAt: inc.updatedAt,
  };
}

export const IncidentDetailDrawer: React.FC<IncidentDetailDrawerProps> = ({
  incident,
  onClose,
  onExportForX,
}) => {
  useEffect(() => {
    if (!incident) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [incident, onClose]);

  if (!incident) return null;

  const meta = CATEGORY_META[incident.category];

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/55 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={incident.title}
    >
      <div
        className="w-full max-w-lg h-full bg-white dark:bg-[#0B111E] border-l border-slate-200 dark:border-slate-800 shadow-2xl overflow-y-auto p-6 flex flex-col gap-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 flex-wrap">
              <span
                className="w-2.5 h-2.5 rounded-full"
                style={{ backgroundColor: meta.colorHex }}
              />
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {meta.label}
              </span>
              <span
                className={`px-2 py-0.5 text-[11px] font-semibold uppercase rounded border ${
                  SEVERITY_BADGE[incident.severity] ?? SEVERITY_BADGE.advisory
                }`}
              >
                {incident.severity}
              </span>
            </div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white leading-snug">
              {incident.title}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close incident details"
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-600 dark:text-slate-400 border-y border-slate-200 dark:border-slate-800 py-3">
          <span className="inline-flex items-center gap-1.5">
            <MapPin className="w-3.5 h-3.5 text-cyan-500" />
            {incident.location} ({incident.stateCode})
          </span>
          <span className="inline-flex items-center gap-1.5 font-mono-tabular">
            <Clock className="w-3.5 h-3.5 text-slate-400" />
            Updated {formatRelativeTime(incident.updatedAt)}
          </span>
        </div>

        <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/5 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-cyan-700 dark:text-cyan-300">
              Official Source
            </div>
            <div className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate mt-0.5">
              {incident.source}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onExportForX && (
              <button
                type="button"
                onClick={() => onExportForX(toNewsroomExportIncident(incident))}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-cyan-500 text-slate-800 dark:text-slate-100 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>Export for X</span>
              </button>
            )}
            <a
              href={incident.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold whitespace-nowrap transition-colors"
            >
              <span>Open Source</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>

        <div className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Situation Summary
          </h3>
          <p className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed">
            {incident.summary}
          </p>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            {incident.details}
          </p>
        </div>

        {incident.metrics && Object.keys(incident.metrics).length > 0 && (
          <div className="space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Operational Metrics
            </h3>
            <div className="grid grid-cols-2 gap-2.5">
              {Object.entries(incident.metrics).map(([k, v]) => (
                <div
                  key={k}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3"
                >
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">{k}</div>
                  <div className="text-sm font-semibold font-mono-tabular text-slate-900 dark:text-slate-100 mt-0.5">
                    {v}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {incident.advisoryAction && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-300">
              <AlertTriangle className="w-3.5 h-3.5" />
              Recommended Action
            </div>
            <p className="text-xs text-slate-800 dark:text-slate-200 leading-relaxed">
              {incident.advisoryAction}
            </p>
          </div>
        )}

        <div className="mt-auto pt-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
            U.S. Scope Verified ({incident.stateName})
          </span>
          <span className="font-mono-tabular">
            {incident.lat.toFixed(2)}°N, {Math.abs(incident.lng).toFixed(2)}°W
          </span>
        </div>
      </div>
    </div>
  );
};
