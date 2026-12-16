import type {
  SecEdgarFiling,
  ServiceHealth,
  SpaceWeatherStatus,
} from '../types/infrastructure';

export interface ParsedGridTelemetry {
  demandMw: number | null;
  capacityMw: number | null;
  forecastMw: number | null;
  reserveMarginPct: number | null;
  fuelSummary?: string;
  observedAt: string | null;
}

export interface ParsedIncidentRecord {
  externalId: string;
  title: string;
  status: 'active' | 'resolved';
  impact: ServiceHealth;
  startedAt: string;
  acknowledgedAt: string | null;
  resolvedAt: string | null;
  blastRadius: string;
  sourceUrl?: string;
}

export interface ParsedServiceStatus {
  status: ServiceHealth;
  activeIncidentTitle?: string;
  activeIncidentStartedAt?: string;
  statusNote: string;
  recentIncidents?: ParsedIncidentRecord[];
}

export function parseERCOTSupplyDemand(json: unknown): ParsedGridTelemetry | null {
  if (!json || typeof json !== 'object') return null;
  const obj = json as { lastUpdated?: string; data?: Array<Record<string, unknown>> };
  if (!Array.isArray(obj.data) || obj.data.length === 0) return null;

  const actuals = obj.data.filter(
    (d) => Number(d.forecast) === 0 && Number(d.demand) > 0
  );
  const candidates = actuals.length > 0 ? actuals : obj.data.filter((d) => Number(d.demand) > 0);
  const latest = candidates[candidates.length - 1];
  if (!latest) return null;

  const demandMw = Math.round(Number(latest.demand));
  const capacityMw = Number(latest.capacity) > 0 ? Math.round(Number(latest.capacity)) : null;
  const reserveMarginPct =
    capacityMw && capacityMw > 0
      ? Number((((capacityMw - demandMw) / capacityMw) * 100).toFixed(1))
      : null;

  return {
    demandMw,
    capacityMw,
    forecastMw: null,
    reserveMarginPct,
    observedAt: typeof obj.lastUpdated === 'string' ? obj.lastUpdated : new Date().toISOString(),
  };
}

export function parseCAISODemandCsv(csvText: string): ParsedGridTelemetry | null {
  const lines = csvText.trim().split(/\r?\n/);
  if (lines.length < 2) return null;

  let latestDemand: number | null = null;
  let latestForecast: number | null = null;
  let latestTime: string | null = null;

  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',').map((s) => s.trim());
    if (cols.length < 4) continue;
    const currentDemand = Number(cols[3]);
    const hourAhead = Number(cols[2]);
    if (Number.isFinite(currentDemand) && currentDemand > 0) {
      latestDemand = Math.round(currentDemand);
      latestForecast = Number.isFinite(hourAhead) && hourAhead > 0 ? Math.round(hourAhead) : null;
      latestTime = cols[0];
    }
  }

  if (latestDemand === null) return null;
  return {
    demandMw: latestDemand,
    capacityMw: null,
    forecastMw: latestForecast,
    reserveMarginPct: null,
    observedAt: latestTime ? `CAISO ${latestTime} PT` : new Date().toISOString(),
  };
}

export function parseNYISOLoadCsv(csvText: string): ParsedGridTelemetry | null {
  const lines = csvText.trim().split(/\r?\n/);
  if (lines.length < 2) return null;

  const byTimestamp = new Map<string, number>();
  let latestTs = '';

  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',').map((s) => s.replace(/^"|"$/g, '').trim());
    if (cols.length < 5) continue;
    const ts = cols[0];
    const load = Number(cols[4]);
    if (!ts || !Number.isFinite(load) || load <= 0) continue;
    byTimestamp.set(ts, (byTimestamp.get(ts) ?? 0) + load);
    latestTs = ts;
  }

  if (!latestTs) return null;
  const totalLoad = byTimestamp.get(latestTs);
  if (!totalLoad || totalLoad <= 0) return null;

  return {
    demandMw: Math.round(totalLoad),
    capacityMw: null,
    forecastMw: null,
    reserveMarginPct: null,
    observedAt: `${latestTs} ET`,
  };
}

export function parseSPPGenMixCsv(csvText: string): ParsedGridTelemetry | null {
  const lines = csvText.trim().split(/\r?\n/);
  if (lines.length < 2) return null;

  const headers = lines[0].split(',').map((h) => h.trim().toLowerCase());
  const loadIdx = headers.findIndex((h) => h === 'load');
  const windIdx = headers.findIndex((h) => h === 'wind');
  const gasIdx = headers.findIndex((h) => h === 'natural gas');
  const coalIdx = headers.findIndex((h) => h === 'coal');
  const nuclearIdx = headers.findIndex((h) => h === 'nuclear');
  const solarIdx = headers.findIndex((h) => h === 'solar');

  for (let i = lines.length - 1; i >= 1; i--) {
    const cols = lines[i].split(',').map((c) => c.trim());
    if (cols.length < 5) continue;
    const loadVal = loadIdx >= 0 ? Number(cols[loadIdx]) : NaN;
    if (!Number.isFinite(loadVal) || loadVal <= 0) continue;

    const parts: string[] = [];
    const addPart = (label: string, idx: number) => {
      if (idx < 0) return;
      const v = Number(cols[idx]);
      if (Number.isFinite(v) && v > 100) {
        parts.push(`${label} ${Math.round(v).toLocaleString()} MW`);
      }
    };
    addPart('Wind', windIdx);
    addPart('Gas', gasIdx);
    addPart('Coal', coalIdx);
    addPart('Nuclear', nuclearIdx);
    addPart('Solar', solarIdx);

    return {
      demandMw: Math.round(loadVal),
      capacityMw: null,
      forecastMw: null,
      reserveMarginPct: null,
      fuelSummary: parts.length > 0 ? parts.slice(0, 4).join(' · ') : undefined,
      observedAt: cols[0] || new Date().toISOString(),
    };
  }

  return null;
}

export function parseStatuspageSummary(json: unknown): ParsedServiceStatus {
  const obj = (json ?? {}) as {
    page?: { url?: string };
    status?: { indicator?: string; description?: string };
    components?: Array<{ name?: string; status?: string }>;
    incidents?: Array<{
      id?: string;
      name?: string;
      status?: string;
      impact?: string;
      created_at?: string;
      started_at?: string;
      resolved_at?: string | null;
      shortlink?: string;
      components?: Array<{ name?: string }>;
    }>;
  };
  const ind = (obj.status?.indicator ?? '').toLowerCase();
  let status: ServiceHealth = 'operational';
  if (ind === 'critical' || ind === 'major') status = 'outage';
  else if (ind === 'minor') status = 'degraded';
  else if (ind === 'maintenance') status = 'maintenance';

  const desc = typeof obj.status?.description === 'string' ? obj.status.description : 'Operational';
  const rawIncidents = Array.isArray(obj.incidents) ? obj.incidents : [];
  const activeInc = rawIncidents.find(
    (inc) => inc?.status !== 'resolved' && inc?.status !== 'postmortem'
  );

  const degradedComponents = Array.isArray(obj.components)
    ? obj.components
        .filter((c) => c?.status && c.status !== 'operational')
        .map((c) => c.name)
        .filter(Boolean)
        .slice(0, 4)
    : [];

  const recentIncidents: ParsedIncidentRecord[] = rawIncidents.slice(0, 6).map((inc, idx) => {
    const isResolved = inc.status === 'resolved' || inc.status === 'postmortem' || Boolean(inc.resolved_at);
    const imp = (inc.impact ?? '').toLowerCase();
    const mappedImpact: ServiceHealth =
      imp === 'critical' || imp === 'major'
        ? 'outage'
        : imp === 'maintenance'
          ? 'maintenance'
          : 'degraded';
    const comps = Array.isArray(inc.components)
      ? inc.components.map((c) => c.name).filter(Boolean).slice(0, 4)
      : [];
    const started = inc.started_at || inc.created_at || new Date().toISOString();
    return {
      externalId: String(inc.id || `sp-${idx}`),
      title: inc.name || desc,
      status: isResolved ? 'resolved' : 'active',
      impact: mappedImpact,
      startedAt: started,
      acknowledgedAt: started,
      resolvedAt: inc.resolved_at || (isResolved ? started : null),
      blastRadius:
        comps.length > 0
          ? comps.join(', ')
          : degradedComponents.length > 0
            ? degradedComponents.join(', ')
            : 'Service-wide / Unspecified',
      sourceUrl:
        typeof inc.shortlink === 'string' && inc.shortlink.startsWith('http')
          ? inc.shortlink
          : obj.page?.url,
    };
  });

  return {
    status,
    activeIncidentTitle: activeInc?.name,
    activeIncidentStartedAt: activeInc?.started_at || activeInc?.created_at,
    statusNote: activeInc?.name ? `${desc} — ${activeInc.name}` : desc,
    recentIncidents,
  };
}

function stripXmlText(raw: string): string {
  return raw
    .replace(/^<!\[CDATA\[/, '')
    .replace(/\]\]>$/, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function extractXmlTag(block: string, tagName: string): string {
  const re = new RegExp(`<${tagName}[^>]*>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const m = block.match(re);
  return m ? stripXmlText(m[1]) : '';
}

export function parseRssStatusFeed(
  xmlText: string,
  providerLabel: string,
  nowMs: number = Date.now()
): ParsedServiceStatus {
  const trimmed = xmlText.trim();
  if (!trimmed || (!trimmed.includes('<rss') && !trimmed.includes('<feed') && !trimmed.includes('<channel'))) {
    return {
      status: 'unreachable',
      statusNote: 'Response was not a valid RSS/Atom XML status feed',
    };
  }

  const itemRegex = /<(?:item|entry)\b[^>]*>([\s\S]*?)<\/(?:item|entry)>/gi;
  const recentIncidents: ParsedIncidentRecord[] = [];
  let match: RegExpExecArray | null;
  let index = 0;

  while ((match = itemRegex.exec(trimmed)) !== null && index < 10) {
    index += 1;
    const block = match[1];
    const title = extractXmlTag(block, 'title');
    if (!title) continue;
    const desc =
      extractXmlTag(block, 'description') ||
      extractXmlTag(block, 'summary') ||
      extractXmlTag(block, 'content');
    const pubRaw =
      extractXmlTag(block, 'pubDate') ||
      extractXmlTag(block, 'updated') ||
      extractXmlTag(block, 'published');
    const linkTag = extractXmlTag(block, 'link');
    const atomHref = block.match(/<link[^>]+href=["'](https?:\/\/[^"']+)["']/i)?.[1] ?? '';
    const link = linkTag.startsWith('http') ? linkTag : atomHref || undefined;
    const guid = extractXmlTag(block, 'guid') || extractXmlTag(block, 'id') || `rss-${index}`;

    const parsedDate = pubRaw ? Date.parse(pubRaw) : NaN;
    const isoDate = Number.isFinite(parsedDate) ? new Date(parsedDate).toISOString() : new Date(nowMs).toISOString();
    const ageHours = Number.isFinite(parsedDate) ? (nowMs - parsedDate) / 3_600_000 : 0;

    const lower = `${title} ${desc}`.toLowerCase();
    const explicitlyResolved =
      lower.includes('[resolved]') ||
      lower.includes('resolved:') ||
      lower.includes('service is operating normally') ||
      lower.includes('has been resolved') ||
      lower.includes('mitigated') ||
      ageHours > 18;

    const isSevere =
      lower.includes('outage') ||
      lower.includes('service disruption') ||
      lower.includes('unavailable') ||
      lower.includes('major');

    recentIncidents.push({
      externalId: guid.replace(/[^a-zA-Z0-9_-]/g, '').slice(-32) || `rss-${index}`,
      title,
      status: explicitlyResolved ? 'resolved' : 'active',
      impact: isSevere ? 'outage' : 'degraded',
      startedAt: isoDate,
      acknowledgedAt: isoDate,
      resolvedAt: explicitlyResolved ? isoDate : null,
      blastRadius: desc ? desc.slice(0, 140) : `${providerLabel} service feed`,
      sourceUrl: link,
    });
  }

  const active = recentIncidents.find((i) => i.status === 'active');
  if (!active) {
    return {
      status: 'operational',
      statusNote: `No active disruptions reported in official ${providerLabel} RSS feed`,
      recentIncidents,
    };
  }

  return {
    status: active.impact,
    activeIncidentTitle: active.title,
    activeIncidentStartedAt: active.startedAt,
    statusNote: active.title,
    recentIncidents,
  };
}

export function parseAppleStatus(rawText: string): ParsedServiceStatus {
  const cleaned = rawText.replace(/^jsonCallback\(/, '').replace(/\);?\s*$/, '').trim();
  const json = JSON.parse(cleaned) as {
    services?: Array<{
      serviceName?: string;
      events?: Array<{
        eventStatus?: string;
        statusType?: string;
        message?: string;
        epochStartDate?: number;
        epochEndDate?: number;
      }>;
    }>;
  };
  const services = Array.isArray(json.services) ? json.services : [];
  const ongoing: { serviceName: string; statusType: string; startedAt?: string }[] = [];

  for (const svc of services) {
    for (const ev of svc.events ?? []) {
      if ((ev.eventStatus ?? '').toLowerCase() === 'ongoing') {
        ongoing.push({
          serviceName: svc.serviceName || 'Apple Service',
          statusType: ev.statusType || 'Issue',
          startedAt: ev.epochStartDate ? new Date(ev.epochStartDate).toISOString() : undefined,
        });
      }
    }
  }

  if (ongoing.length === 0) {
    return {
      status: 'operational',
      statusNote: `All ${services.length} Apple services operating normally`,
    };
  }

  const hasOutage = ongoing.some((e) => e.statusType.toLowerCase().includes('outage'));
  const names = Array.from(new Set(ongoing.map((o) => o.serviceName))).slice(0, 3).join(', ');
  return {
    status: hasOutage ? 'outage' : 'degraded',
    activeIncidentTitle: `Ongoing ${hasOutage ? 'Outage' : 'Issue'}: ${names}`,
    activeIncidentStartedAt: ongoing[0]?.startedAt,
    statusNote: `${ongoing.length} active Apple service event(s): ${names}`,
  };
}

export function parseGoogleIncidents(json: unknown, label: string): ParsedServiceStatus {
  if (!Array.isArray(json)) {
    return { status: 'unreachable', statusNote: 'Unexpected status feed format' };
  }
  const active = json.filter(
    (inc: Record<string, unknown>) => !inc?.end && inc?.most_recent_update
  );

  const recentIncidents: ParsedIncidentRecord[] = json.slice(0, 6).map((raw: Record<string, unknown>, idx) => {
    const begin = typeof raw.begin === 'string' ? raw.begin : new Date().toISOString();
    const end = typeof raw.end === 'string' ? raw.end : null;
    const sev = String(raw.severity ?? '').toLowerCase();
    const products = Array.isArray(raw.affected_products)
      ? raw.affected_products
          .map((p: Record<string, unknown>) => String(p?.title ?? ''))
          .filter(Boolean)
          .slice(0, 4)
      : [];
    return {
      externalId: String(raw.id || `g-${idx}`),
      title: String(raw.external_desc || `${label} Service Incident`),
      status: end ? 'resolved' : 'active',
      impact: sev === 'high' ? 'outage' : 'degraded',
      startedAt: begin,
      acknowledgedAt: begin,
      resolvedAt: end,
      blastRadius: products.length > 0 ? products.join(', ') : label,
    };
  });

  if (active.length === 0) {
    return {
      status: 'operational',
      statusNote: `No active ${label} incidents`,
      recentIncidents,
    };
  }

  const top = active[0] as { external_desc?: string; severity?: string; begin?: string };
  const sev = (top.severity ?? '').toLowerCase();
  const status: ServiceHealth = sev === 'high' ? 'outage' : 'degraded';
  return {
    status,
    activeIncidentTitle: top.external_desc || `${label} Active Incident`,
    activeIncidentStartedAt: top.begin,
    statusNote: top.external_desc || `${active.length} active incident(s)`,
    recentIncidents,
  };
}

export function parseSlackStatus(json: unknown): ParsedServiceStatus {
  const obj = (json ?? {}) as {
    status?: string;
    active_incidents?: Array<{
      id?: number | string;
      title?: string;
      type?: string;
      status?: string;
      date_created?: string;
    }>;
  };
  const active = Array.isArray(obj.active_incidents)
    ? obj.active_incidents.filter((i) => i.status === 'active')
    : [];
  const realDisruptions = active.filter((i) => (i.type ?? '').toLowerCase() !== 'notice');

  if (realDisruptions.length === 0) {
    return {
      status: 'operational',
      statusNote: active.length > 0 ? `Operational (Notice: ${active[0].title})` : 'All Slack systems operational',
    };
  }

  const isOutage = realDisruptions.some((i) => (i.type ?? '').toLowerCase() === 'outage');
  return {
    status: isOutage ? 'outage' : 'degraded',
    activeIncidentTitle: realDisruptions[0].title,
    activeIncidentStartedAt: realDisruptions[0].date_created,
    statusNote: realDisruptions[0].title || 'Active Slack service disruption',
  };
}

export function parseStripeStatus(json: unknown): ParsedServiceStatus {
  const obj = (json ?? {}) as {
    largestatus?: string;
    message?: string;
    statuses?: Record<string, string>;
  };
  const large = (obj.largestatus ?? '').toLowerCase();
  if (large === 'up') {
    return {
      status: 'operational',
      statusNote: obj.message || 'All Stripe services online',
    };
  }
  if (large === 'down') {
    return {
      status: 'outage',
      activeIncidentTitle: obj.message || 'Stripe Service Outage',
      statusNote: obj.message || 'Stripe reporting service outage',
    };
  }
  return {
    status: 'degraded',
    activeIncidentTitle: obj.message || 'Stripe Degraded Performance',
    statusNote: obj.message || 'Partial Stripe service degradation',
  };
}

export function parseSecEdgar8K(json: unknown, targetItem: '1.05' | '5.04'): SecEdgarFiling[] {
  if (!json || typeof json !== 'object') return [];
  const hits = (json as { hits?: { hits?: Array<Record<string, unknown>> } }).hits?.hits;
  if (!Array.isArray(hits)) return [];

  const results: SecEdgarFiling[] = [];
  const seenAdsh = new Set<string>();

  for (const hit of hits) {
    const src = (hit._source ?? {}) as {
      ciks?: string[];
      display_names?: string[];
      form?: string;
      file_date?: string;
      period_ending?: string | null;
      adsh?: string;
      biz_states?: string[];
      biz_locations?: string[];
      items?: string[];
    };
    const items = Array.isArray(src.items) ? src.items.map(String) : [];
    // Strictly require the exact SEC Form 8-K item code to avoid false-positive keyword hits
    if (!items.includes(targetItem)) continue;

    const adsh = String(src.adsh || '').trim();
    const cikRaw = Array.isArray(src.ciks) ? String(src.ciks[0] || '') : '';
    if (!adsh || !cikRaw || seenAdsh.has(adsh)) continue;
    seenAdsh.add(adsh);

    const rawDisplay = Array.isArray(src.display_names) ? String(src.display_names[0] || '') : '';
    const tickerMatch = rawDisplay.match(/\(([A-Z]{1,6})\)/);
    const ticker = tickerMatch ? tickerMatch[1] : null;
    const companyName = rawDisplay
      .replace(/\(CIK\s+\d+\)/i, '')
      .replace(/\([A-Z]{1,6}\)/, '')
      .replace(/\s+/g, ' ')
      .trim() || `SEC Registrant CIK ${cikRaw}`;

    const hitId = String(hit._id || '');
    const filePart = hitId.includes(':') ? hitId.split(':')[1] : '';
    const cikNum = Number(cikRaw) || cikRaw.replace(/^0+/, '');
    const adshNoDash = adsh.replace(/-/g, '');
    const filingUrl = filePart
      ? `https://www.sec.gov/Archives/edgar/data/${cikNum}/${adshNoDash}/${filePart}`
      : `https://www.sec.gov/Archives/edgar/data/${cikNum}/${adshNoDash}/${adsh}-index.htm`;

    results.push({
      id: `sec-8k-${adsh}-${targetItem.replace('.', '')}`,
      companyName,
      ticker,
      cik: cikRaw,
      stateCode: Array.isArray(src.biz_states) && src.biz_states[0] ? String(src.biz_states[0]) : null,
      location:
        Array.isArray(src.biz_locations) && src.biz_locations[0]
          ? String(src.biz_locations[0])
          : null,
      form: String(src.form || '8-K'),
      items,
      itemLabel:
        targetItem === '1.05'
          ? 'Item 1.05 — Material Cybersecurity Incident'
          : 'Item 5.04 — Benefit / Retirement Plan Blackout',
      filedAt: src.file_date ? `${src.file_date}T00:00:00Z` : new Date().toISOString(),
      periodEnding: src.period_ending ?? null,
      accessionNumber: adsh,
      filingUrl,
    });
  }

  return results.sort((a, b) => b.filedAt.localeCompare(a.filedAt));
}

export function parseSWPCScales(json: unknown): SpaceWeatherStatus {
  const fallback: SpaceWeatherStatus = {
    observedAt: null,
    reachable: false,
    radioBlackout: { scale: 0, text: 'unavailable' },
    solarRadiation: { scale: 0, text: 'unavailable' },
    geomagneticStorm: { scale: 0, text: 'unavailable' },
    sourceUrl: 'https://www.swpc.noaa.gov/noaa-scales-explanation',
  };

  if (!json || typeof json !== 'object') return fallback;
  const current = (json as Record<string, Record<string, unknown>>)['0'];
  if (!current) return fallback;

  const parseBucket = (b: unknown) => {
    const obj = (b ?? {}) as { Scale?: string; Text?: string };
    return {
      scale: Number(obj.Scale) || 0,
      text: typeof obj.Text === 'string' && obj.Text ? obj.Text : 'none',
    };
  };

  const dateStr = typeof current.DateStamp === 'string' ? current.DateStamp : '';
  const timeStr = typeof current.TimeStamp === 'string' ? current.TimeStamp : '';

  return {
    observedAt: dateStr && timeStr ? `${dateStr} ${timeStr} UTC` : new Date().toISOString(),
    reachable: true,
    radioBlackout: parseBucket(current.R),
    solarRadiation: parseBucket(current.S),
    geomagneticStorm: parseBucket(current.G),
    sourceUrl: 'https://www.swpc.noaa.gov/noaa-scales-explanation',
  };
}

export function parseUSGSWaterOgc(
  json: unknown
): Map<string, { dischargeCfs: number | null; gageHeightFt: number | null; observedAt: string | null }> {
  const result = new Map<
    string,
    { dischargeCfs: number | null; gageHeightFt: number | null; observedAt: string | null }
  >();
  if (!json || typeof json !== 'object') return result;
  const features = (json as { features?: Array<Record<string, unknown>> }).features;
  if (!Array.isArray(features)) return result;

  for (const feat of features) {
    const props = (feat.properties ?? {}) as {
      monitoring_location_id?: string;
      parameter_code?: string;
      value?: string | number;
      time?: string;
    };
    const rawId = props.monitoring_location_id ?? '';
    const siteId = rawId.replace(/^USGS-/, '');
    if (!siteId) continue;

    const val = Number(props.value);
    if (!Number.isFinite(val)) continue;

    const entry = result.get(siteId) ?? {
      dischargeCfs: null,
      gageHeightFt: null,
      observedAt: null,
    };

    if (props.parameter_code === '00060') {
      entry.dischargeCfs = Math.round(val);
    } else if (props.parameter_code === '00065') {
      entry.gageHeightFt = Number(val.toFixed(2));
    }
    if (props.time && (!entry.observedAt || props.time > entry.observedAt)) {
      entry.observedAt = props.time;
    }

    result.set(siteId, entry);
  }

  return result;
}
