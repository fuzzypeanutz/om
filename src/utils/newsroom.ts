import type {
  NewsroomIncident,
  OutageServiceCategory,
  SourceLink,
  TrackedService,
  UpstreamDependencyAlert,
  VerificationStatus,
} from '../types/infrastructure';

export const WATCHLIST_CATEGORY_META: Record<
  OutageServiceCategory,
  { label: string; shortLabel: string; description: string }
> = {
  cloud: {
    label: 'Cloud / CDN Backbones',
    shortLabel: 'Cloud / CDN',
    description: 'AWS, Azure, GCP, Cloudflare, Akamai, and core cloud infrastructure',
  },
  banking: {
    label: 'Banking & Finance',
    shortLabel: 'Banking & Finance',
    description: 'Banks, payroll, retirement plan rails, brokerages, and card/ACH networks',
  },
  telecom: {
    label: 'Telecom / ISPs',
    shortLabel: 'Telecom / ISPs',
    description: 'U.S. VoIP, SMS, SIP, 911 voice carriers, and routing backbones',
  },
  government: {
    label: 'Government / Public Services',
    shortLabel: 'Government',
    description: 'Federal identity, GSA cloud, VA APIs, and public agency portals',
  },
  healthcare: {
    label: 'Healthcare / Utilities',
    shortLabel: 'Healthcare / Utilities',
    description: 'Clinical EHR, hospital interoperability, telehealth, and utility feeds',
  },
  'ai-social': {
    label: 'AI, Social & Workplace',
    shortLabel: 'AI & Social',
    description: 'Major AI platforms, consumer social networks, and workplace SaaS',
  },
};

export const VERIFICATION_STATUS_META: Record<
  VerificationStatus,
  { label: string; toneClass: string; dotClass: string }
> = {
  'unverified-spike': {
    label: 'Unverified Spike',
    toneClass: 'text-amber-700 dark:text-amber-300 bg-amber-500/15 border-amber-500/40',
    dotClass: 'bg-amber-500',
  },
  acknowledged: {
    label: 'Acknowledged',
    toneClass: 'text-sky-700 dark:text-sky-300 bg-sky-500/15 border-sky-500/40',
    dotClass: 'bg-sky-400',
  },
  confirmed: {
    label: 'Confirmed',
    toneClass: 'text-rose-700 dark:text-rose-300 bg-rose-500/15 border-rose-500/40',
    dotClass: 'bg-rose-500',
  },
  resolved: {
    label: 'Resolved',
    toneClass: 'text-emerald-700 dark:text-emerald-300 bg-emerald-500/15 border-emerald-500/40',
    dotClass: 'bg-emerald-500',
  },
};

const BACKBONE_IDS: Record<string, string> = {
  AWS: 'aws',
  Azure: 'azure',
  GCP: 'google-cloud',
  Cloudflare: 'cloudflare',
  Akamai: 'akamai',
};

export function detectUpstreamClusters(services: TrackedService[]): UpstreamDependencyAlert[] {
  const disrupted = services.filter(
    (s) => s.reachable && (s.status === 'outage' || s.status === 'degraded')
  );
  if (disrupted.length === 0) return [];

  const byProvider = new Map<
    string,
    Array<{ id: string; name: string; status: TrackedService['status']; category: OutageServiceCategory }>
  >();

  for (const svc of disrupted) {
    for (const prov of svc.upstreamProviders ?? []) {
      const list = byProvider.get(prov) ?? [];
      list.push({
        id: svc.id,
        name: svc.name,
        status: svc.status,
        category: svc.category,
      });
      byProvider.set(prov, list);
    }
  }

  const alerts: UpstreamDependencyAlert[] = [];

  for (const [provider, affected] of byProvider.entries()) {
    const backboneId = BACKBONE_IDS[provider];
    const backboneService = backboneId ? disrupted.find((s) => s.id === backboneId) : undefined;
    const backboneDisrupted = Boolean(backboneService);
    const downstreamCount = affected.filter((a) => a.id !== backboneId).length;

    if (affected.length >= 2 || (backboneDisrupted && downstreamCount >= 1)) {
      const names = affected
        .slice(0, 4)
        .map((a) => a.name)
        .join(', ');
      const extra = affected.length > 4 ? ` +${affected.length - 4} more` : '';
      const summary = backboneDisrupted
        ? `${provider} backbone is currently disrupted alongside ${downstreamCount} dependent service(s): ${names}${extra}.`
        : `${affected.length} currently disrupted services share ${provider} as a documented upstream provider (${names}${extra}). Verify ${provider} status before attributing cause.`;

      alerts.push({
        provider,
        backboneDisrupted,
        affectedServices: affected,
        summary,
      });
    }
  }

  return alerts.sort(
    (a, b) =>
      Number(b.backboneDisrupted) - Number(a.backboneDisrupted) ||
      b.affectedServices.length - a.affectedServices.length
  );
}

export function formatUtcTimestamp(iso: string | null): string {
  if (!iso) return 'Pending';
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return iso;
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  const ss = String(d.getUTCSeconds()).padStart(2, '0');
  return `${y}-${m}-${day} ${hh}:${mm}:${ss} UTC`;
}

export function formatUtcTimeShort(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '';
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm} UTC`;
}

export function formatLocalTimestamp(iso: string | null): string {
  if (!iso) return 'Pending';
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      timeZoneName: 'short',
    }).format(d);
  } catch {
    return d.toLocaleString();
  }
}

export function computeIncidentDurationMs(
  incident: Pick<NewsroomIncident, 'firstDetectedAt' | 'resolvedAt'>,
  nowMs: number = Date.now()
): number {
  const start = Date.parse(incident.firstDetectedAt);
  if (!Number.isFinite(start)) return 0;
  const end = incident.resolvedAt ? Date.parse(incident.resolvedAt) : nowMs;
  if (!Number.isFinite(end)) return 0;
  return Math.max(0, end - start);
}

export function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (days > 0) {
    return `${days}d ${String(hours).padStart(2, '0')}h ${String(mins).padStart(2, '0')}m`;
  }
  return `${String(hours).padStart(2, '0')}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
}

export function formatDurationCompact(ms: number): string {
  const totalMin = Math.max(1, Math.floor(ms / 60_000));
  const days = Math.floor(totalMin / 1440);
  const hours = Math.floor((totalMin % 1440) / 60);
  const mins = totalMin % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
}

export function isMultiDayIncident(
  incident: Pick<NewsroomIncident, 'firstDetectedAt' | 'resolvedAt'>,
  nowMs: number = Date.now()
): boolean {
  return computeIncidentDurationMs(incident, nowMs) >= 24 * 3_600_000;
}

export function computeRepeatIncidentCounts(incidents: NewsroomIncident[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const inc of incidents) {
    const key = (inc.serviceId || inc.entityName).toLowerCase().trim();
    counts[key] = (counts[key] || 0) + 1;
  }
  return counts;
}

export function filterNewsroomArchive(
  incidents: NewsroomIncident[],
  opts: {
    category?: OutageServiceCategory | 'all';
    status?: VerificationStatus | 'all';
    dateWindow?: '24h' | '7d' | '30d' | 'all';
    onlyRepeat?: boolean;
    onlyMultiDay?: boolean;
    query?: string;
    nowMs?: number;
  }
): NewsroomIncident[] {
  const nowMs = opts.nowMs ?? Date.now();
  const q = (opts.query ?? '').trim().toLowerCase();
  const repeatCounts = computeRepeatIncidentCounts(incidents);

  const windowMs =
    opts.dateWindow === '24h'
      ? 24 * 3_600_000
      : opts.dateWindow === '7d'
        ? 7 * 86_400_000
        : opts.dateWindow === '30d'
          ? 30 * 86_400_000
          : null;

  return [...incidents]
    .filter((inc) => {
      if (opts.category && opts.category !== 'all' && inc.category !== opts.category) return false;
      if (opts.status && opts.status !== 'all' && inc.verificationStatus !== opts.status) return false;
      if (windowMs !== null) {
        const ts = Date.parse(inc.firstDetectedAt);
        if (Number.isFinite(ts) && nowMs - ts > windowMs) return false;
      }
      if (opts.onlyRepeat) {
        const key = (inc.serviceId || inc.entityName).toLowerCase().trim();
        if ((repeatCounts[key] || 0) < 2) return false;
      }
      if (opts.onlyMultiDay && !isMultiDayIncident(inc, nowMs)) {
        return false;
      }
      if (q) {
        const hay = `${inc.entityName} ${inc.title} ${inc.blastRadius} ${inc.statedRootCause} ${inc.upstreamProviders.join(' ')} ${inc.secItem ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => Date.parse(b.firstDetectedAt) - Date.parse(a.firstDetectedAt));
}

export interface XExportResult {
  postBlock: string;
  sourcesBlock: string;
  charCount: number;
}

const SOURCE_TYPE_LABEL: Record<SourceLink['type'], string> = {
  'status-page': 'Status Page',
  'sec-filing': 'SEC Filing',
  'official-statement': 'Official Statement',
  'federal-feed': 'Federal Feed',
};

/**
 * Generates two strictly separated, 100% factual X-ready blocks using ONLY
 * confirmed fields on the incident. Never speculates or invents causes.
 */
export function generateXExport(
  incident: NewsroomIncident,
  nowMs: number = Date.now()
): XExportResult {
  const status = incident.verificationStatus;
  const entity = incident.entityName.trim();
  const cleanTitle = incident.title.trim();
  const blast = incident.blastRadius.trim();
  const cause = incident.statedRootCause.trim() || 'Undisclosed';
  const durationStr = formatDurationCompact(computeIncidentDurationMs(incident, nowMs));
  const detectedUtc = formatUtcTimeShort(incident.firstDetectedAt);
  const ackUtc = formatUtcTimeShort(incident.acknowledgedAt);
  const resolvedUtc = formatUtcTimeShort(incident.resolvedAt);

  const lines: string[] = [];

  if (status === 'unverified-spike') {
    lines.push(`MONITORING (UNVERIFIED SPIKE): ${entity} — ${cleanTitle}.`);
    lines.push(`Status: Unverified spike; no official confirmation yet.`);
  } else if (status === 'acknowledged') {
    lines.push(`DEVELOPING: ${entity} has acknowledged an active disruption — ${cleanTitle}.`);
  } else if (status === 'confirmed') {
    if (incident.secItem === '1.05') {
      lines.push(`SEC 8-K (Item 1.05): ${entity} disclosed a material cybersecurity incident.`);
    } else if (incident.secItem === '5.04') {
      lines.push(`SEC 8-K (Item 5.04): ${entity} disclosed an employee benefit plan blackout.`);
    } else {
      lines.push(`CONFIRMED: ${entity} — ${cleanTitle}.`);
    }
  } else {
    lines.push(`RESOLVED: ${entity} incident resolved — ${cleanTitle}.`);
  }

  if (blast && blast.toLowerCase() !== 'unknown' && blast.toLowerCase() !== 'unspecified') {
    lines.push(`Impact: ${blast}.`);
  }

  const timeParts: string[] = [];
  if (detectedUtc) timeParts.push(`Detected ${detectedUtc}`);
  if (ackUtc && status !== 'unverified-spike') timeParts.push(`Ack ${ackUtc}`);
  if (resolvedUtc && status === 'resolved') {
    timeParts.push(`Resolved ${resolvedUtc} (${durationStr})`);
  } else if (status !== 'resolved') {
    timeParts.push(`Elapsed ${durationStr}`);
  }
  if (timeParts.length > 0) {
    lines.push(`Timeline: ${timeParts.join(' · ')}.`);
  }

  // Strictly report stated root cause — never invent or speculate
  if (status !== 'unverified-spike') {
    lines.push(`Stated cause: ${cause}.`);
  }

  const postBlock = lines.join('\n');

  // Block 2: Clean list of verified primary source URLs
  const seenUrls = new Set<string>();
  const validSources = incident.sourceLinks.filter((s) => {
    const u = (s.url || '').trim();
    if (!u.startsWith('https://') && !u.startsWith('http://')) return false;
    if (seenUrls.has(u)) return false;
    seenUrls.add(u);
    return true;
  });

  const sourcesBlock =
    validSources.length > 0
      ? [
          'Primary Sources:',
          ...validSources.map(
            (s) => `- ${s.label || SOURCE_TYPE_LABEL[s.type]}: ${s.url.trim()}`
          ),
        ].join('\n')
      : 'Primary Sources:\n- No primary source URLs attached yet. Add an official status page, SEC filing, or statement before publishing.';

  return {
    postBlock,
    sourcesBlock,
    charCount: postBlock.length,
  };
}

/**
 * Generates a concise, 100% factual X thread-reply update from confirmed fields
 * and any detected official wording diff. Never speculates or invents causes.
 */
export function generateThreadUpdate(
  incident: NewsroomIncident,
  nowMs: number = Date.now()
): XExportResult {
  const status = incident.verificationStatus;
  const entity = incident.entityName.trim();
  const cleanTitle = incident.title.trim();
  const blast = incident.blastRadius.trim();
  const cause = incident.statedRootCause.trim() || 'Undisclosed';
  const durationStr = formatDurationCompact(computeIncidentDurationMs(incident, nowMs));
  const nowUtc = formatUtcTimeShort(new Date(nowMs).toISOString());

  const lines: string[] = [];

  if (status === 'resolved') {
    const resolvedUtc = formatUtcTimeShort(incident.resolvedAt) || nowUtc;
    lines.push(`UPDATE (${resolvedUtc}): ${entity} marks incident RESOLVED — ${cleanTitle}.`);
    lines.push(`Total duration: ${durationStr}.`);
  } else if (status === 'confirmed') {
    lines.push(`UPDATE (${nowUtc}): ${entity} disruption remains CONFIRMED — ${cleanTitle}.`);
    lines.push(`Elapsed: ${durationStr}.`);
  } else if (status === 'acknowledged') {
    lines.push(`UPDATE (${nowUtc}): ${entity} incident remains ACKNOWLEDGED — ${cleanTitle}.`);
    lines.push(`Elapsed: ${durationStr}.`);
  } else {
    lines.push(`UPDATE (${nowUtc}): Still tracking UNVERIFIED SPIKE for ${entity} — no official confirmation yet.`);
    lines.push(`Elapsed: ${durationStr}.`);
  }

  if (incident.latestWordingDiff?.currentText) {
    lines.push(`Latest vendor wording: "${incident.latestWordingDiff.currentText}".`);
  }

  if (blast && blast.toLowerCase() !== 'unknown' && blast.toLowerCase() !== 'unspecified') {
    lines.push(`Impact: ${blast}.`);
  }

  if (status !== 'unverified-spike') {
    lines.push(`Stated cause: ${cause}.`);
  }

  const postBlock = lines.join('\n');

  const seenUrls = new Set<string>();
  const validSources = incident.sourceLinks.filter((s) => {
    const u = (s.url || '').trim();
    if (!u.startsWith('https://') && !u.startsWith('http://')) return false;
    if (seenUrls.has(u)) return false;
    seenUrls.add(u);
    return true;
  });

  const sourcesBlock =
    validSources.length > 0
      ? [
          'Updated Primary Sources:',
          ...validSources.map(
            (s) => `- ${s.label || SOURCE_TYPE_LABEL[s.type]}: ${s.url.trim()}`
          ),
        ].join('\n')
      : 'Updated Primary Sources:\n- No primary source URLs attached yet.';

  return {
    postBlock,
    sourcesBlock,
    charCount: postBlock.length,
  };
}
