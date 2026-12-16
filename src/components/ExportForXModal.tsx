import React, { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, Share2, ShieldCheck, X } from 'lucide-react';
import type { NewsroomIncident } from '../types/infrastructure';
import {
  VERIFICATION_STATUS_META,
  formatLocalTimestamp,
  formatUtcTimestamp,
  generateThreadUpdate,
  generateXExport,
} from '../utils/newsroom';

interface ExportForXModalProps {
  incident: NewsroomIncident | null;
  initialMode?: 'post' | 'thread';
  onClose: () => void;
}

export const ExportForXModal: React.FC<ExportForXModalProps> = ({
  incident,
  initialMode = 'post',
  onClose,
}) => {
  const [mode, setMode] = useState<'post' | 'thread'>(initialMode);
  const [copiedBlock, setCopiedBlock] = useState<'post' | 'sources' | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode, incident]);

  useEffect(() => {
    if (!incident) return;
    setNowMs(Date.now());
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [incident, onClose]);

  if (!incident) return null;

  const { postBlock, sourcesBlock, charCount } =
    mode === 'thread'
      ? generateThreadUpdate(incident, nowMs)
      : generateXExport(incident, nowMs);
  const verif = VERIFICATION_STATUS_META[incident.verificationStatus];

  const handleCopy = async (text: string, block: 'post' | 'sources') => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiedBlock(block);
    setTimeout(() => setCopiedBlock((prev) => (prev === block ? null : prev)), 2200);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-[2px] p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`${mode === 'thread' ? 'Generate Thread Update' : 'Export for X'} — ${incident.entityName}`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B111E] p-5 shadow-2xl space-y-5"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <Share2 className="w-4 h-4 text-cyan-500" />
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                {mode === 'thread' ? 'Generate Thread Update' : 'Export for X'} — {incident.entityName}
              </h2>
              <span
                className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded border text-[11px] font-semibold ${verif.toneClass}`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${verif.dotClass}`} />
                {verif.label}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Generated strictly from confirmed incident fields. No speculative causes or unverified claims are included.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Export for X dialog"
            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Switcher: Initial Post vs Thread Reply Update */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMode('post')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
              mode === 'post'
                ? 'bg-cyan-500/15 border-cyan-500/45 text-cyan-700 dark:text-cyan-300'
                : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            Breaking Post (Export for X)
          </button>
          <button
            type="button"
            onClick={() => setMode('thread')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
              mode === 'thread'
                ? 'bg-cyan-500/15 border-cyan-500/45 text-cyan-700 dark:text-cyan-300'
                : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            Thread Update Reply
          </button>
        </div>

        {/* Exact Timestamp Reference Strip */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400 border-y border-slate-200 dark:border-slate-800 py-2.5">
          <span>Detected: {formatUtcTimestamp(incident.firstDetectedAt)}</span>
          <span>Local: {formatLocalTimestamp(incident.firstDetectedAt)}</span>
          {incident.acknowledgedAt && <span>Ack: {formatUtcTimestamp(incident.acknowledgedAt)}</span>}
          {incident.resolvedAt && <span>Resolved: {formatUtcTimestamp(incident.resolvedAt)}</span>}
        </div>

        {/* Block 1: Breaking-News Post or Thread Update */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                {mode === 'thread'
                  ? 'Block 1 — Thread Update Reply (Confirmed Fields Only)'
                  : 'Block 1 — Breaking-News Post (Confirmed Fields Only)'}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {mode === 'thread'
                  ? 'Ready to paste as a follow-up reply in your X thread'
                  : 'Ready to paste as your main X post'}
              </p>
            </div>
            <div className="flex items-center gap-2.5 shrink-0">
              <span
                data-testid="x-export-char-count"
                className={`text-xs font-mono-tabular font-semibold whitespace-nowrap shrink-0 ${
                  charCount > 280
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {charCount} / 280 chars
              </span>
              <button
                type="button"
                onClick={() => handleCopy(postBlock, 'post')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 text-slate-950 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copiedBlock === 'post' ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    Copied Block 1
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Copy Block 1
                  </>
                )}
              </button>
            </div>
          </div>
          <textarea
            readOnly
            rows={5}
            aria-label="Block 1 Breaking-News Post"
            data-testid="x-export-block-1"
            value={postBlock}
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/80 px-3.5 py-2.5 text-xs font-mono text-slate-900 dark:text-slate-100 leading-relaxed focus:outline-none focus:border-cyan-500"
          />
        </div>

        {/* Block 2: Primary Source URLs */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                Block 2 — Primary Source URLs (Thread / Reply Block)
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Status pages, SEC filings, and official primary links
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleCopy(sourcesBlock, 'sources')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:border-cyan-500/60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedBlock === 'sources' ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-500" />
                  Copied Block 2
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Copy Block 2
                </>
              )}
            </button>
          </div>
          <textarea
            readOnly
            rows={Math.max(3, incident.sourceLinks.length + 2)}
            aria-label="Block 2 Primary Source URLs"
            data-testid="x-export-block-2"
            value={sourcesBlock}
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/80 px-3.5 py-2.5 text-xs font-mono text-slate-900 dark:text-slate-100 leading-relaxed focus:outline-none focus:border-cyan-500"
          />

          {incident.sourceLinks.length > 0 && (
            <div className="flex flex-wrap items-center gap-3 pt-1">
              {incident.sourceLinks.map((src) => (
                <a
                  key={src.url}
                  href={src.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-cyan-600 dark:text-cyan-400 hover:underline"
                >
                  <span>Verify: {src.label}</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              ))}
            </div>
          )}
        </div>

        <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
            Root cause field: {incident.statedRootCause || 'Undisclosed'}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:underline cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
