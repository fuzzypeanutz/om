#!/usr/bin/env node
/**
 * GridPulse US — Standalone Static Snapshot Generator (Cloudflare Pages)
 *
 * Polls all configured official status JSON/RSS feeds, SEC EDGAR Form 8-K
 * (Items 1.05 & 5.04), and public U.S. federal telemetry feeds (NOAA NWS,
 * FAA NAS, NASA EONET, USGS Seismic & Water, Georgia Tech IODA, NOAA SWPC,
 * ERCOT/CAISO/NYISO/SPP grids), calculates deterministic 0-100 severity scores,
 * detects official wording diffs against the previous snapshot, and writes a
 * single static `public/data/outages.json` file.
 *
 * Zero external npm dependencies required — runs directly on Node.js 20+.
 *
 * Usage:
 *   node scripts/fetch_outages.js
 *   node scripts/fetch_outages.js --skip-if-unchanged
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  calculateIncidentSeverityScore,
  calculateServiceSeverityScore,
  detectSnapshotWordingDiffs,
} from './lib/scoring.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const FEEDS_CONFIG_PATH = path.join(ROOT_DIR, 'config', 'feeds.json');
const CUSTOM_FEEDS_PATH = path.join(ROOT_DIR, 'config', 'custom-feeds.json');
const OUTPUT_PATH = path.join(ROOT_DIR, 'public', 'data', 'outages.json');

const USER_AGENT = 'GridPulseUS StaticStatusBot (contact@gridpulse-us.org)';
const SKIP_IF_UNCHANGED = process.argv.includes('--skip-if-unchanged');

// ---------------------------------------------------------------------------
// Load configuration & previous static snapshot
// ---------------------------------------------------------------------------

function readJsonSafe(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

const catalog = readJsonSafe(FEEDS_CONFIG_PATH, {
  services: [],
  powerGrids: [],
  waterGauges: [],
  airports: [],
  states: [],
});

const rawCustomFeeds = readJsonSafe(CUSTOM_FEEDS_PATH, []);
const customFeeds = Array.isArray(rawCustomFeeds)
  ? rawCustomFeeds.filter(
      (f) =>
        f &&
        typeof f.id === 'string' &&
        typeof f.name === 'string' &&
        typeof f.apiUrl === 'string' &&
        f.apiUrl.startsWith('https://')
    )
  : [];

const allServiceSpecs = [
  ...catalog.services,
  ...customFeeds.map((cf) => ({
    ...cf,
    statusUrl: cf.statusUrl || cf.apiUrl,
    format: cf.format === 'rss' ? 'rss' : 'statuspage',
    upstreamProviders: Array.isArray(cf.upstreamProviders) ? cf.upstreamProviders : [],
    isCustomFeed: true,
  })),
];

const stateByCode = Object.fromEntries(catalog.states.map((s) => [s.code, s]));
const previousSnapshot = readJsonSafe(OUTPUT_PATH, null);

// ---------------------------------------------------------------------------
// Helpers (U.S. bounds, HTTP timeout, XML/CSV/JSON parsers)
// ---------------------------------------------------------------------------

function isWithinUSBounds(lat, lng) {
  const inConus = lat >= 24.396 && lat <= 49.385 && lng >= -124.849 && lng <= -66.885;
  const inAlaska = lat >= 51.2 && lat <= 71.5 && lng >= -179.2 && lng <= -129.9;
  const inHawaii = lat >= 18.9 && lat <= 22.3 && lng >= -160.3 && lng <= -154.7;
  return inConus || inAlaska || inHawaii;
}

function nearestUSState(lat, lng) {
  let best = catalog.states[0] || { code: 'US', name: 'United States', lat: 39.8, lng: -98.5 };
  let bestDist = Infinity;
  for (const s of catalog.states) {
    const d = (s.lat - lat) ** 2 + (s.lng - lng) ** 2;
    if (d < bestDist) {
      bestDist = d;
      best = s;
    }
  }
  return best;
}

function extractUSStateCode(input) {
  if (!input) return null;
  const upper = String(input).toUpperCase();
  const ugcMatch = upper.match(/\b([A-Z]{2})[ZC]\d{3}\b/);
  if (ugcMatch && stateByCode[ugcMatch[1]]) return ugcMatch[1];
  const commaMatch = upper.match(/,\s*([A-Z]{2})\b/);
  if (commaMatch && stateByCode[commaMatch[1]]) return commaMatch[1];
  for (const s of catalog.states) {
    if (upper.includes(s.name.toUpperCase())) return s.code;
  }
  return null;
}

function capitalizeFirst(str) {
  const t = String(str || '').trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : t;
}

function decodeXmlEntities(input) {
  return String(input || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatDateYYYYMMDD(d) {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getEasternDateYYYYMMDD() {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}${m}${d}`;
}

async function fetchWithTimeout(url, headers = {}, timeoutMs = 8500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        ...headers,
      },
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------------
// Vendor status parsers (Statuspage, RSS/Atom, Apple, Google, Slack, Stripe)
// ---------------------------------------------------------------------------

function parseStatuspageSummary(json) {
  const indicator = String(json?.status?.indicator ?? '').toLowerCase();
  const description = String(json?.status?.description ?? '').trim();
  const incidents = Array.isArray(json?.incidents) ? json.incidents : [];

  const recentIncidents = incidents.slice(0, 8).map((inc, idx) => {
    const compNames = Array.isArray(inc?.components)
      ? inc.components
          .map((c) => (typeof c?.name === 'string' ? c.name.trim() : ''))
          .filter(Boolean)
      : [];
    const statusStr = String(inc?.status ?? '').toLowerCase();
    const isResolved = statusStr === 'resolved' || statusStr === 'postmortem' || Boolean(inc?.resolved_at);
    return {
      externalId: String(inc?.id || `sp-${idx}`),
      title: String(inc?.name || description || 'Service Incident').trim(),
      status: isResolved ? 'resolved' : 'active',
      impact: String(inc?.impact || indicator || 'minor'),
      startedAt: inc?.created_at || inc?.started_at || new Date().toISOString(),
      resolvedAt: inc?.resolved_at || (isResolved ? inc?.updated_at || new Date().toISOString() : null),
      blastRadius: compNames.length > 0 ? compNames.slice(0, 6).join(', ') : undefined,
      incidentUrl: typeof inc?.shortlink === 'string' && inc.shortlink.startsWith('http') ? inc.shortlink : undefined,
    };
  });

  const activeInc = incidents.find((inc) => {
    const st = String(inc?.status ?? '').toLowerCase();
    return st && st !== 'resolved' && st !== 'postmortem' && st !== 'completed';
  });
  const activeIncidentTitle = typeof activeInc?.name === 'string' ? activeInc.name.trim() : undefined;
  const activeIncidentStartedAt =
    typeof activeInc?.created_at === 'string'
      ? activeInc.created_at
      : typeof activeInc?.started_at === 'string'
        ? activeInc.started_at
        : undefined;

  let status = 'operational';
  if (indicator === 'critical' || indicator === 'major') status = 'outage';
  else if (indicator === 'minor') status = 'degraded';
  else if (indicator === 'maintenance') status = 'maintenance';
  else if (!indicator && !description) status = 'unreachable';

  return {
    status,
    statusNote: activeIncidentTitle
      ? `${description || 'Active incident'} — ${activeIncidentTitle}`
      : description || 'All Systems Operational',
    activeIncidentTitle,
    activeIncidentStartedAt,
    recentIncidents,
  };
}

function parseRssStatusFeed(xmlText, providerLabel, nowMs = Date.now()) {
  if (!xmlText || (!xmlText.includes('<rss') && !xmlText.includes('<feed') && !xmlText.includes('<channel'))) {
    return { status: 'unreachable', statusNote: `Invalid RSS/Atom response from ${providerLabel}`, recentIncidents: [] };
  }

  const isAtom = xmlText.includes('<feed') && !xmlText.includes('<rss');
  const tagName = isAtom ? 'entry' : 'item';
  const entryRegex = new RegExp(`<${tagName}\\b[^>]*>([\\s\\S]*?)<\\/${tagName}>`, 'gi');
  const items = [];
  let match;

  while ((match = entryRegex.exec(xmlText)) !== null && items.length < 10) {
    const block = match[1];
    const titleMatch = block.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const linkMatch = isAtom
      ? block.match(/<link[^>]*href=["']([^"']+)["'][^>]*\/?>/i) || block.match(/<link[^>]*>([\s\S]*?)<\/link>/i)
      : block.match(/<link[^>]*>([\s\S]*?)<\/link>/i);
    const dateMatch =
      block.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i) ||
      block.match(/<updated[^>]*>([\s\S]*?)<\/updated>/i) ||
      block.match(/<published[^>]*>([\s\S]*?)<\/published>/i);
    const guidMatch =
      block.match(/<guid[^>]*>([\s\S]*?)<\/guid>/i) ||
      block.match(/<id[^>]*>([\s\S]*?)<\/id>/i);

    const title = decodeXmlEntities(titleMatch ? titleMatch[1] : '');
    if (!title) continue;
    const rawLink = decodeXmlEntities(linkMatch ? linkMatch[1] : '');
    const parsedDate = dateMatch ? Date.parse(decodeXmlEntities(dateMatch[1])) : NaN;
    const publishedAt = Number.isFinite(parsedDate) ? new Date(parsedDate).toISOString() : new Date(nowMs).toISOString();
    const guid = decodeXmlEntities(guidMatch ? guidMatch[1] : '') || `${providerLabel}-${items.length}-${publishedAt}`;
    items.push({ guid, title, link: rawLink.startsWith('http') ? rawLink : undefined, publishedAt });
  }

  if (items.length === 0) {
    return {
      status: 'operational',
      statusNote: `No active disruptions reported in official ${providerLabel} RSS feed`,
      recentIncidents: [],
    };
  }

  const recentIncidents = items.slice(0, 6).map((item) => {
    const lower = item.title.toLowerCase();
    const isResolved =
      lower.includes('resolved') ||
      lower.includes('operating normally') ||
      lower.includes('mitigated') ||
      lower.includes('restored') ||
      lower.includes('completed');
    const ageMs = nowMs - Date.parse(item.publishedAt);
    const active = !isResolved && ageMs >= -60_000 && ageMs <= 24 * 3_600_000;
    const impact =
      lower.includes('outage') || lower.includes('disruption') || lower.includes('major') || lower.includes('unavailable')
        ? 'major'
        : 'minor';
    return {
      externalId: item.guid,
      title: item.title,
      status: active ? 'active' : 'resolved',
      impact,
      startedAt: item.publishedAt,
      resolvedAt: active ? null : item.publishedAt,
      incidentUrl: item.link,
    };
  });

  const activeItem = recentIncidents.find((r) => r.status === 'active');
  if (activeItem) {
    const lower = activeItem.title.toLowerCase();
    const health =
      lower.includes('maintenance')
        ? 'maintenance'
        : activeItem.impact === 'major'
          ? 'outage'
          : 'degraded';
    return {
      status: health,
      statusNote: activeItem.title,
      activeIncidentTitle: activeItem.title,
      activeIncidentStartedAt: activeItem.startedAt,
      recentIncidents,
    };
  }

  return {
    status: 'operational',
    statusNote: `All monitored ${providerLabel} services operating normally (latest RSS notice resolved)`,
    recentIncidents,
  };
}

function parseAppleStatus(rawText) {
  const start = rawText.indexOf('{');
  const end = rawText.lastIndexOf('}');
  if (start === -1 || end <= start) {
    return { status: 'unreachable', statusNote: 'Unexpected Apple status response', recentIncidents: [] };
  }
  try {
    const json = JSON.parse(rawText.slice(start, end + 1));
    const services = Array.isArray(json?.services) ? json.services : [];
    const activeEvents = [];
    for (const svc of services) {
      for (const ev of Array.isArray(svc?.events) ? svc.events : []) {
        if (String(ev?.eventStatus ?? '').toLowerCase() === 'ongoing') {
          activeEvents.push({
            serviceName: svc.serviceName || 'Apple Service',
            statusType: String(ev.statusType || 'Issue'),
            startDate: typeof ev.startDate === 'string' ? ev.startDate : undefined,
          });
        }
      }
    }
    if (activeEvents.length === 0) {
      return {
        status: 'operational',
        statusNote: `All ${services.length} Apple services operational`,
        recentIncidents: [],
      };
    }
    const hasOutage = activeEvents.some((e) => e.statusType.toLowerCase().includes('outage'));
    const title = activeEvents.slice(0, 3).map((e) => `${e.serviceName} (${e.statusType})`).join(', ');
    return {
      status: hasOutage ? 'outage' : 'degraded',
      statusNote: `Active Apple service alerts: ${title}`,
      activeIncidentTitle: title,
      activeIncidentStartedAt: activeEvents[0]?.startDate,
      recentIncidents: activeEvents.slice(0, 5).map((e, i) => ({
        externalId: `apple-${i}-${e.serviceName}`,
        title: `${e.serviceName} — ${e.statusType}`,
        status: 'active',
        impact: hasOutage ? 'major' : 'minor',
        startedAt: e.startDate || new Date().toISOString(),
        resolvedAt: null,
        blastRadius: e.serviceName,
      })),
    };
  } catch {
    return { status: 'unreachable', statusNote: 'Could not parse Apple status payload', recentIncidents: [] };
  }
}

function parseGoogleIncidents(json, productLabel) {
  if (!Array.isArray(json)) {
    return { status: 'unreachable', statusNote: `Unexpected ${productLabel} feed`, recentIncidents: [] };
  }
  const active = json.filter((inc) => {
    if (!inc || inc.end) return false;
    const status = String(inc?.most_recent_update?.status ?? '').toUpperCase();
    return status !== 'AVAILABLE' && status !== 'RESOLVED';
  });

  const recentIncidents = json.slice(0, 6).map((inc, idx) => {
    const isResolved = Boolean(inc?.end);
    const affectedProducts = Array.isArray(inc?.affected_products)
      ? inc.affected_products.map((p) => p?.title).filter(Boolean)
      : [];
    return {
      externalId: String(inc?.id || `google-${idx}`),
      title: String(inc?.external_desc || inc?.service_name || `${productLabel} incident`).trim(),
      status: isResolved ? 'resolved' : 'active',
      impact: String(inc?.severity || 'medium'),
      startedAt: inc?.begin || inc?.created || new Date().toISOString(),
      resolvedAt: inc?.end || null,
      blastRadius: affectedProducts.length > 0 ? affectedProducts.slice(0, 5).join(', ') : inc?.service_name,
      incidentUrl: typeof inc?.uri === 'string' && inc.uri.startsWith('http') ? inc.uri : undefined,
    };
  });

  if (active.length === 0) {
    return { status: 'operational', statusNote: `All ${productLabel} services operational`, recentIncidents };
  }
  const hasHigh = active.some((i) => String(i.severity ?? '').toLowerCase() === 'high');
  const first = active[0];
  const firstTitle = String(first.external_desc || first.service_name || 'Active service disruption').trim();
  return {
    status: hasHigh ? 'outage' : 'degraded',
    statusNote: `${active.length} active ${productLabel} incident${active.length > 1 ? 's' : ''}: ${firstTitle}`,
    activeIncidentTitle: firstTitle,
    activeIncidentStartedAt: first.begin || first.created,
    recentIncidents,
  };
}

function parseSlackStatus(json) {
  const st = String(json?.status ?? '').toLowerCase();
  const activeIncidents = Array.isArray(json?.active_incidents) ? json.active_incidents : [];
  const realIssues = activeIncidents.filter((inc) => String(inc?.type ?? '').toLowerCase() !== 'notice');
  if (st === 'ok' || realIssues.length === 0) {
    return { status: 'operational', statusNote: 'Slack messaging, huddles, and APIs operational', recentIncidents: [] };
  }
  const hasOutage = realIssues.some((inc) => String(inc?.type ?? '').toLowerCase() === 'outage');
  const title = String(realIssues[0]?.title || 'Active Slack incident').trim();
  return {
    status: hasOutage ? 'outage' : 'degraded',
    statusNote: title,
    activeIncidentTitle: title,
    activeIncidentStartedAt: realIssues[0]?.date_created,
    recentIncidents: realIssues.slice(0, 5).map((inc, i) => ({
      externalId: String(inc?.id || `slack-${i}`),
      title: String(inc?.title || 'Slack disruption'),
      status: 'active',
      impact: String(inc?.type || 'incident'),
      startedAt: inc?.date_created || new Date().toISOString(),
      resolvedAt: null,
      blastRadius: Array.isArray(inc?.services) ? inc.services.join(', ') : undefined,
      incidentUrl: typeof inc?.url === 'string' ? inc.url : undefined,
    })),
  };
}

function parseStripeStatus(json) {
  const ls = String(json?.largestatus ?? '').toLowerCase();
  const msg = String(json?.message ?? '').trim();
  if (ls === 'up') {
    return { status: 'operational', statusNote: msg || 'All Stripe payment systems online', recentIncidents: [] };
  }
  if (ls === 'degraded') {
    return { status: 'degraded', statusNote: msg || 'Degraded Stripe performance', activeIncidentTitle: msg || 'Degraded Stripe performance', recentIncidents: [] };
  }
  if (ls === 'down') {
    return { status: 'outage', statusNote: msg || 'Stripe service disruption', activeIncidentTitle: msg || 'Stripe service disruption', recentIncidents: [] };
  }
  return { status: 'unreachable', statusNote: 'Unexpected Stripe status response', recentIncidents: [] };
}

function parseSecEdgar8K(json, targetItem) {
  const hits = Array.isArray(json?.hits?.hits) ? json.hits.hits : [];
  const filings = [];
  const seen = new Set();
  for (const hit of hits) {
    const src = hit?._source;
    if (!src) continue;
    const items = Array.isArray(src.items) ? src.items.map(String) : [];
    if (!items.includes(targetItem)) continue;
    const adsh = String(src.adsh || '').trim();
    if (!adsh || seen.has(adsh)) continue;
    seen.add(adsh);

    const cikRaw = Array.isArray(src.ciks) && src.ciks[0] ? String(src.ciks[0]) : '';
    const cikNumeric = cikRaw.replace(/^0+/, '') || '0';
    const adshClean = adsh.replace(/-/g, '');
    const idParts = String(hit?._id || '').split(':');
    const docFile = idParts[1] || '';
    const filingUrl = docFile
      ? `https://www.sec.gov/Archives/edgar/data/${cikNumeric}/${adshClean}/${docFile}`
      : `https://www.sec.gov/Archives/edgar/data/${cikNumeric}/${adshClean}/`;

    const displayName = Array.isArray(src.display_names) && src.display_names[0] ? String(src.display_names[0]) : 'Public Issuer';
    const tickerMatch = displayName.match(/\(([A-Z0-9.-]{1,10})\)\s*\(CIK/i);
    const companyName = displayName.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
    const stateCode = Array.isArray(src.biz_states) && src.biz_states[0] ? String(src.biz_states[0]) : null;
    const location = Array.isArray(src.biz_locations) && src.biz_locations[0] ? String(src.biz_locations[0]) : null;

    filings.push({
      id: `sec-8k-${adsh}`,
      companyName: companyName || 'U.S. Public Issuer',
      ticker: tickerMatch ? tickerMatch[1].toUpperCase() : null,
      cik: cikRaw || cikNumeric,
      stateCode,
      location,
      form: String(src.form || '8-K'),
      items,
      itemLabel:
        targetItem === '1.05'
          ? 'Item 1.05 · Material Cybersecurity Incident'
          : 'Item 5.04 · Employee Benefit Plan Blackout',
      filedAt: String(src.file_date || new Date().toISOString().slice(0, 10)),
      periodEnding: src.period_ending ? String(src.period_ending) : null,
      accessionNumber: adsh,
      filingUrl,
    });
  }
  return filings;
}

// ---------------------------------------------------------------------------
// Grid, Water, SWPC, NWS, EONET, USGS, IODA, FAA pollers
// ---------------------------------------------------------------------------

function parseERCOT(json) {
  const rows = Array.isArray(json?.data) ? json.data : [];
  if (rows.length === 0) return null;
  const actuals = rows.filter((r) => Number(r.forecast) === 0 && Number.isFinite(Number(r.demand)) && Number(r.demand) > 0);
  const latest = actuals[actuals.length - 1] ?? rows[rows.length - 1];
  const demandMw = Number(latest?.demand);
  const capacityMw = Number(latest?.capacity);
  if (!Number.isFinite(demandMw) || demandMw <= 0) return null;
  const reserveMarginPct = Number.isFinite(capacityMw) && capacityMw > 0 ? Math.round(((capacityMw - demandMw) / capacityMw) * 1000) / 10 : null;
  return {
    demandMw: Math.round(demandMw),
    capacityMw: Number.isFinite(capacityMw) && capacityMw > 0 ? Math.round(capacityMw) : null,
    forecastMw: null,
    reserveMarginPct,
    observedAt: typeof json?.lastUpdated === 'string' ? json.lastUpdated : new Date().toISOString(),
  };
}

function parseCAISO(csvText) {
  const lines = csvText.trim().split(/\r?\n/);
  if (lines.length < 2) return null;
  for (let i = lines.length - 1; i >= 1; i--) {
    const cols = lines[i].split(',').map((s) => s.trim());
    const current = Number(cols[3]);
    if (Number.isFinite(current) && current > 0) {
      const hourAhead = Number(cols[2]);
      return {
        demandMw: Math.round(current),
        capacityMw: null,
        forecastMw: Number.isFinite(hourAhead) && hourAhead > 0 ? Math.round(hourAhead) : null,
        reserveMarginPct: null,
        observedAt: `Today ${cols[0]} PT`,
      };
    }
  }
  return null;
}

function parseNYISO(csvText) {
  const lines = csvText.trim().split(/\r?\n/);
  if (lines.length < 2) return null;
  let latestStamp = '';
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',').map((s) => s.replace(/^"|"$/g, '').trim());
    const load = Number(cols[4]);
    if (!cols[0] || !Number.isFinite(load)) continue;
    latestStamp = cols[0];
    rows.push({ stamp: cols[0], load });
  }
  if (!latestStamp) return null;
  const totalMw = rows.filter((r) => r.stamp === latestStamp).reduce((sum, r) => sum + r.load, 0);
  if (totalMw <= 0) return null;
  return { demandMw: Math.round(totalMw), capacityMw: null, forecastMw: null, reserveMarginPct: null, observedAt: `${latestStamp} ET` };
}

function parseSPP(csvText) {
  const lines = csvText.trim().split(/\r?\n/);
  if (lines.length < 2) return null;
  const headers = lines[0].split(',').map((h) => h.trim());
  const loadIdx = headers.findIndex((h) => h.toLowerCase() === 'load');
  const windIdx = headers.findIndex((h) => h.toLowerCase() === 'wind');
  const gasIdx = headers.findIndex((h) => h.toLowerCase().includes('natural gas'));
  const coalIdx = headers.findIndex((h) => h.toLowerCase() === 'coal');
  const nuclearIdx = headers.findIndex((h) => h.toLowerCase() === 'nuclear');
  for (let i = lines.length - 1; i >= 1; i--) {
    const cols = lines[i].split(',').map((c) => c.trim());
    const loadVal = loadIdx >= 0 ? Number(cols[loadIdx]) : NaN;
    if (Number.isFinite(loadVal) && loadVal > 0) {
      const parts = [];
      if (windIdx >= 0 && Number.isFinite(Number(cols[windIdx]))) parts.push(`Wind ${Math.round(Number(cols[windIdx])).toLocaleString()} MW`);
      if (gasIdx >= 0 && Number.isFinite(Number(cols[gasIdx]))) parts.push(`Gas ${Math.round(Number(cols[gasIdx])).toLocaleString()} MW`);
      if (coalIdx >= 0 && Number.isFinite(Number(cols[coalIdx]))) parts.push(`Coal ${Math.round(Number(cols[coalIdx])).toLocaleString()} MW`);
      if (nuclearIdx >= 0 && Number.isFinite(Number(cols[nuclearIdx]))) parts.push(`Nuclear ${Math.round(Number(cols[nuclearIdx])).toLocaleString()} MW`);
      return {
        demandMw: Math.round(loadVal),
        capacityMw: null,
        forecastMw: null,
        reserveMarginPct: null,
        fuelSummary: parts.join(' · ') || undefined,
        observedAt: cols[0] || new Date().toISOString(),
      };
    }
  }
  return null;
}

function parseSWPC(json) {
  const current = json?.['0'];
  if (!current) {
    return {
      observedAt: null,
      reachable: false,
      radioBlackout: { scale: 0, text: 'unavailable' },
      solarRadiation: { scale: 0, text: 'unavailable' },
      geomagneticStorm: { scale: 0, text: 'unavailable' },
      sourceUrl: 'https://www.swpc.noaa.gov/noaa-scales-explanation',
    };
  }
  return {
    observedAt: current.DateStamp && current.TimeStamp ? `${current.DateStamp} ${current.TimeStamp} UTC` : new Date().toISOString(),
    reachable: true,
    radioBlackout: { scale: Number(current.R?.Scale ?? 0) || 0, text: String(current.R?.Text ?? 'none') },
    solarRadiation: { scale: Number(current.S?.Scale ?? 0) || 0, text: String(current.S?.Text ?? 'none') },
    geomagneticStorm: { scale: Number(current.G?.Scale ?? 0) || 0, text: String(current.G?.Text ?? 'none') },
    sourceUrl: 'https://www.swpc.noaa.gov/noaa-scales-explanation',
  };
}

async function pollSingleService(spec) {
  const t0 = Date.now();
  const checkedAt = new Date().toISOString();
  try {
    const res = await fetchWithTimeout(
      spec.apiUrl,
      { Accept: 'application/json, application/rss+xml, application/xml, text/xml, text/plain, */*' },
      7000
    );
    const latencyMs = Math.max(8, Date.now() - t0);
    if (!res.ok) {
      return {
        spec,
        recentIncidents: [],
        service: {
          id: spec.id,
          name: spec.name,
          category: spec.category,
          status: 'unreachable',
          feedFormat: spec.format,
          upstreamProviders: spec.upstreamProviders || [],
          latencyMs,
          statusNote: `Official feed returned HTTP ${res.status}`,
          statusUrl: spec.statusUrl,
          lastCheckedAt: checkedAt,
          reachable: false,
          isCustomFeed: spec.isCustomFeed,
        },
      };
    }

    let parsed;
    if (spec.format === 'apple') {
      parsed = parseAppleStatus(await res.text());
    } else if (spec.format === 'rss') {
      parsed = parseRssStatusFeed(await res.text(), spec.name);
    } else {
      const json = await res.json();
      if (spec.format === 'google-incidents') parsed = parseGoogleIncidents(json, spec.name);
      else if (spec.format === 'slack') parsed = parseSlackStatus(json);
      else if (spec.format === 'stripe') parsed = parseStripeStatus(json);
      else parsed = parseStatuspageSummary(json);
    }

    return {
      spec,
      recentIncidents: parsed.recentIncidents || [],
      service: {
        id: spec.id,
        name: spec.name,
        category: spec.category,
        status: parsed.status,
        feedFormat: spec.format,
        upstreamProviders: spec.upstreamProviders || [],
        latencyMs,
        activeIncidentTitle: parsed.activeIncidentTitle,
        activeIncidentStartedAt: parsed.activeIncidentStartedAt,
        statusNote: parsed.statusNote,
        statusUrl: spec.statusUrl,
        lastCheckedAt: checkedAt,
        reachable: parsed.status !== 'unreachable',
        isCustomFeed: spec.isCustomFeed,
      },
    };
  } catch {
    return {
      spec,
      recentIncidents: [],
      service: {
        id: spec.id,
        name: spec.name,
        category: spec.category,
        status: 'unreachable',
        feedFormat: spec.format,
        upstreamProviders: spec.upstreamProviders || [],
        latencyMs: null,
        statusNote: 'Official status feed timed out or unreachable',
        statusUrl: spec.statusUrl,
        lastCheckedAt: checkedAt,
        reachable: false,
        isCustomFeed: spec.isCustomFeed,
      },
    };
  }
}

async function pollAllServices() {
  const results = [];
  const batchSize = 12;
  for (let i = 0; i < allServiceSpecs.length; i += batchSize) {
    const chunk = allServiceSpecs.slice(i, i + batchSize);
    const settled = await Promise.all(chunk.map((spec) => pollSingleService(spec)));
    results.push(...settled);
  }
  return results;
}

async function fetchNWSAlerts() {
  try {
    const res = await fetchWithTimeout(
      'https://api.weather.gov/alerts/active?status=actual&message_type=alert&severity=Extreme,Severe',
      { Accept: 'application/geo+json' }
    );
    if (!res.ok) return { ok: false, incidents: [], broadcasts: [] };
    const data = await res.json();
    const features = Array.isArray(data?.features) ? data.features : [];
    const incidents = [];
    const broadcasts = [];

    for (const feat of features.slice(0, 45)) {
      const props = feat?.properties;
      if (!props) continue;
      const ugcList = Array.isArray(props.geocode?.UGC) ? props.geocode.UGC : [];
      let stateCode =
        ugcList.map((u) => extractUSStateCode(u)).find(Boolean) ||
        extractUSStateCode(props.areaDesc || '') ||
        null;

      let lat = null;
      let lng = null;
      if (feat.geometry?.type === 'Polygon' && Array.isArray(feat.geometry.coordinates?.[0]?.[0])) {
        const ring = feat.geometry.coordinates[0];
        const avgLng = ring.reduce((acc, p) => acc + p[0], 0) / ring.length;
        const avgLat = ring.reduce((acc, p) => acc + p[1], 0) / ring.length;
        if (isWithinUSBounds(avgLat, avgLng)) {
          lat = avgLat;
          lng = avgLng;
        }
      }
      if ((lat === null || lng === null) && stateCode && stateByCode[stateCode]) {
        lat = stateByCode[stateCode].lat;
        lng = stateByCode[stateCode].lng;
      }
      if (lat === null || lng === null || !isWithinUSBounds(lat, lng)) continue;
      if (!stateCode || !stateByCode[stateCode]) stateCode = nearestUSState(lat, lng).code;
      const stateInfo = stateByCode[stateCode];
      if (!stateInfo) continue;

      const eventName = props.event || 'Severe Weather Alert';
      const lowerEvent = eventName.toLowerCase();
      const category =
        lowerEvent.includes('fire') || lowerEvent.includes('red flag')
          ? 'fires'
          : lowerEvent.includes('civil') || lowerEvent.includes('evacuation') || lowerEvent.includes('hazmat')
            ? 'eas'
            : 'weather';
      const sevLower = String(props.severity || '').toLowerCase();
      const severity = sevLower === 'extreme' ? 'critical' : sevLower === 'severe' ? 'high' : sevLower === 'moderate' ? 'elevated' : 'advisory';
      const safeUrl = typeof props.web === 'string' && props.web.startsWith('http') ? props.web : 'https://alerts.weather.gov/';
      const areaShort = String(props.areaDesc || stateInfo.name).split(';').slice(0, 2).join(', ');
      const incidentId = `nws-${String(props.id || feat.id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(-28)}`;

      incidents.push({
        id: incidentId,
        title: `${eventName} — ${stateInfo.code}`,
        category,
        severity,
        status: 'active',
        stateCode: stateInfo.code,
        stateName: stateInfo.name,
        location: areaShort,
        lat,
        lng,
        summary: props.headline || `${eventName} active across ${areaShort}.`,
        details: String(props.description || props.headline || '').slice(0, 560),
        source: props.senderName || 'NOAA National Weather Service',
        sourceUrl: safeUrl,
        updatedAt: props.sent || new Date().toISOString(),
        startedAt: props.onset || props.effective || new Date().toISOString(),
        advisoryAction: props.instruction ? String(props.instruction).slice(0, 300) : undefined,
        metrics: {
          Certainty: props.certainty || 'Observed',
          Urgency: props.urgency || 'Immediate',
          Severity: props.severity || 'Severe',
        },
      });

      const sameCode = Array.isArray(props.parameters?.SAME)
        ? props.parameters.SAME[0]
        : Array.isArray(props.parameters?.EAS)
          ? props.parameters.EAS[0]
          : lowerEvent.includes('tornado')
            ? 'TOR'
            : lowerEvent.includes('flood')
              ? 'FFW'
              : lowerEvent.includes('fire')
                ? 'FRW'
                : lowerEvent.includes('winter') || lowerEvent.includes('blizzard')
                  ? 'WSW'
                  : 'SVR';

      broadcasts.push({
        id: `eas-nws-${incidentId}`,
        eventCode: String(sameCode),
        headline: props.headline || `${eventName} for ${areaShort}`,
        originator: props.senderName || 'NOAA / NWS IPAWS',
        severity,
        stateCode: stateInfo.code,
        areaDesc: areaShort,
        channel: 'NOAA NWS / IPAWS CAP',
        issuedAt: props.sent || new Date().toISOString(),
        expiresAt: props.expires || new Date(Date.now() + 180 * 60_000).toISOString(),
        instruction: String(props.instruction || 'Follow official NOAA National Weather Service and local emergency management guidance.').slice(0, 260),
        sourceUrl: safeUrl,
      });
    }
    return { ok: true, incidents: incidents.slice(0, 28), broadcasts: broadcasts.slice(0, 14) };
  } catch {
    return { ok: false, incidents: [], broadcasts: [] };
  }
}

async function fetchEONETWildfires() {
  try {
    const res = await fetchWithTimeout('https://eonet.gsfc.nasa.gov/api/v3/events?category=wildfires&status=open&limit=60');
    if (!res.ok) return { ok: false, incidents: [] };
    const data = await res.json();
    const events = Array.isArray(data?.events) ? data.events : [];
    const incidents = [];
    for (const ev of events) {
      const geom = Array.isArray(ev.geometry) ? ev.geometry[ev.geometry.length - 1] : null;
      if (!geom || !Array.isArray(geom.coordinates) || geom.coordinates.length < 2) continue;
      const [lng, lat] = geom.coordinates;
      if (!isWithinUSBounds(lat, lng)) continue;
      const state = nearestUSState(lat, lng);
      const sourceUrl =
        Array.isArray(ev.sources) && typeof ev.sources[0]?.url === 'string' && ev.sources[0].url.startsWith('http')
          ? ev.sources[0].url
          : 'https://inciweb.wildfire.gov/';
      incidents.push({
        id: `eonet-${String(ev.id).replace(/[^a-zA-Z0-9_-]/g, '')}`,
        title: ev.title || `Active Wildfire — ${state.code}`,
        category: 'fires',
        severity: 'high',
        status: 'active',
        stateCode: state.code,
        stateName: state.name,
        location: `${state.name} (${lat.toFixed(2)}°N, ${Math.abs(lng).toFixed(2)}°W)`,
        lat,
        lng,
        summary: `NASA EONET satellite-confirmed open wildfire in ${state.name}.`,
        details: `Live wildfire event reported by NASA Earth Observatory Natural Event Tracker (${ev.id}).`,
        source: 'NASA EONET / NIFC',
        sourceUrl,
        updatedAt: geom.date || new Date().toISOString(),
        startedAt: ev.geometry?.[0]?.date || geom.date || new Date().toISOString(),
        metrics: { Detection: 'Satellite / NIFC', Coordinates: `${lat.toFixed(2)}, ${lng.toFixed(2)}` },
      });
    }
    return { ok: true, incidents: incidents.slice(0, 15) };
  } catch {
    return { ok: false, incidents: [] };
  }
}

async function fetchUSGSEarthquakes() {
  try {
    const res = await fetchWithTimeout('https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_day.geojson');
    if (!res.ok) return { ok: false, incidents: [] };
    const data = await res.json();
    const features = Array.isArray(data?.features) ? data.features : [];
    const incidents = [];
    for (const feat of features) {
      const coords = feat?.geometry?.coordinates;
      const props = feat?.properties;
      if (!Array.isArray(coords) || coords.length < 2 || !props) continue;
      const [lng, lat, depthKm] = coords;
      if (!isWithinUSBounds(lat, lng)) continue;
      const mag = Number(props.mag);
      if (!Number.isFinite(mag) || mag < 2.5) continue;
      const state = nearestUSState(lat, lng);
      const severity = mag >= 5.5 ? 'critical' : mag >= 4.5 ? 'high' : mag >= 3.5 ? 'elevated' : 'advisory';
      const ts = props.time ? new Date(props.time).toISOString() : new Date().toISOString();
      const sourceUrl = typeof props.url === 'string' && props.url.startsWith('http') ? props.url : 'https://earthquake.usgs.gov/earthquakes/map/';
      incidents.push({
        id: `usgs-eq-${String(feat.id || Math.random()).replace(/[^a-zA-Z0-9_-]/g, '')}`,
        title: `M${mag.toFixed(1)} Earthquake — ${props.place || state.name}`,
        category: 'seismic',
        severity,
        status: 'active',
        stateCode: state.code,
        stateName: state.name,
        location: props.place || state.name,
        lat,
        lng,
        summary: `Magnitude ${mag.toFixed(1)} earthquake detected at ${Number(depthKm || 0).toFixed(1)} km depth.`,
        details: `Verified USGS Earthquake Hazards Program seismic event (${props.status || 'reviewed'}).`,
        source: 'USGS Earthquake Hazards',
        sourceUrl,
        updatedAt: props.updated ? new Date(props.updated).toISOString() : ts,
        startedAt: ts,
        metrics: { Magnitude: `M${mag.toFixed(1)}`, Depth: `${Number(depthKm || 0).toFixed(1)} km`, Status: String(props.status || 'reviewed') },
      });
    }
    return { ok: true, incidents: incidents.slice(0, 14) };
  } catch {
    return { ok: false, incidents: [] };
  }
}

async function fetchIODAUSInternet() {
  try {
    const nowSec = Math.floor(Date.now() / 1000);
    const fromSec = nowSec - 24 * 3600;
    const res = await fetchWithTimeout(
      `https://api.ioda.inetintel.cc.gatech.edu/v2/outages/alerts?entityType=country&entityCode=US&from=${fromSec}&until=${nowSec}`
    );
    if (!res.ok) return { ok: false, incidents: [] };
    const json = await res.json();
    const alerts = Array.isArray(json?.data) ? json.data : [];
    const incidents = [];
    for (const al of alerts.slice(0, 6)) {
      const level = String(al.level || '').toLowerCase();
      if (level !== 'critical' && level !== 'warning') continue;
      const ts = al.time ? new Date(Number(al.time) * 1000).toISOString() : new Date().toISOString();
      incidents.push({
        id: `ioda-us-${al.datasource || 'sig'}-${al.time || Date.now()}`,
        title: `U.S. Internet Routing Signal Alert (${String(al.datasource || 'IODA').toUpperCase()})`,
        category: 'internet',
        severity: level === 'critical' ? 'high' : 'elevated',
        status: 'active',
        stateCode: 'US',
        stateName: 'United States',
        location: 'United States National Routing Telemetry',
        lat: 39.8283,
        lng: -98.5795,
        summary: `Georgia Tech IODA detected a ${level} anomaly on ${al.datasource || 'network'} telemetry for the United States.`,
        details: 'Automated internet outage detection alert from Georgia Tech IODA monitoring BGP, active probing, and darknet signals for entity US.',
        source: 'Georgia Tech IODA',
        sourceUrl: 'https://ioda.inetintel.cc.gatech.edu/country/US',
        updatedAt: ts,
        startedAt: ts,
        metrics: { Datasource: String(al.datasource || 'IODA'), Level: capitalizeFirst(level), Value: al.value !== undefined ? String(al.value) : 'Observed' },
      });
    }
    return { ok: true, incidents };
  } catch {
    return { ok: false, incidents: [] };
  }
}

async function fetchSecEdgar8KFilings() {
  const now = new Date();
  const endDt = formatDateYYYYMMDD(now);
  const start105 = formatDateYYYYMMDD(new Date(now.getTime() - 90 * 86_400_000));
  const start504 = formatDateYYYYMMDD(new Date(now.getTime() - 45 * 86_400_000));
  try {
    const [res105, res504] = await Promise.all([
      fetchWithTimeout(
        `https://efts.sec.gov/LATEST/search-index?q=%22Item+1.05%22&forms=8-K&dateRange=custom&startdt=${start105}&enddt=${endDt}`,
        { Accept: 'application/json' },
        8500
      )
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      fetchWithTimeout(
        `https://efts.sec.gov/LATEST/search-index?q=%22Item+5.04%22&forms=8-K&dateRange=custom&startdt=${start504}&enddt=${endDt}`,
        { Accept: 'application/json' },
        8500
      )
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    ]);
    if (!res105 && !res504) return { ok: false, filings: [] };
    const list105 = parseSecEdgar8K(res105, '1.05').slice(0, 12);
    const list504 = parseSecEdgar8K(res504, '5.04').slice(0, 18);
    return { ok: true, filings: [...list105, ...list504].sort((a, b) => b.filedAt.localeCompare(a.filedAt)) };
  } catch {
    return { ok: false, filings: [] };
  }
}

async function fetchFAAAirports() {
  const nowIso = new Date().toISOString();
  const fallbackAirports = catalog.airports.map((ap) => ({
    ...ap,
    status: 'unknown',
    avgDelayMinutes: 0,
    reason: 'FAA feed temporarily unreachable',
    runwayNotes: 'Click FAA NAS link to check live airport status directly',
    updatedAt: nowIso,
  }));
  try {
    const res = await fetchWithTimeout('https://nasstatus.faa.gov/api/airport-status-information');
    if (!res.ok) return { ok: false, airports: fallbackAirports, incidents: [] };
    const xml = await res.text();
    if (!xml.includes('<AIRPORT_STATUS_INFORMATION')) return { ok: false, airports: fallbackAirports, incidents: [] };

    const updatedMap = new Map();
    for (const ap of catalog.airports) {
      updatedMap.set(ap.code, {
        ...ap,
        status: 'open',
        avgDelayMinutes: 0,
        reason: 'Normal NAS operations',
        runwayNotes: 'Primary runways open · Normal arrival/departure spacing',
        updatedAt: nowIso,
      });
    }
    const faaIncidents = [];
    const parseBlocks = (tag, statusType) => {
      const regex = new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`, 'g');
      let match;
      while ((match = regex.exec(xml)) !== null) {
        const block = match[1];
        const arptMatch = block.match(/<ARPT>([A-Z]{3})<\/ARPT>/);
        if (!arptMatch) continue;
        const code = arptMatch[1];
        const existing = updatedMap.get(code);
        if (!existing) continue;
        const reasonMatch = block.match(/<Reason>([^<]+)<\/Reason>/i);
        const avgMatch = block.match(/<Avg>([^<]+)<\/Avg>/i) || block.match(/<Min>([^<]+)<\/Min>/i);
        const reason = capitalizeFirst(reasonMatch ? reasonMatch[1].trim() : 'FAA Traffic Management Initiative');
        let mins = 0;
        if (avgMatch) {
          const hrsM = avgMatch[1].match(/(\d+)\s*hour/i);
          const minM = avgMatch[1].match(/(\d+)\s*minute/i);
          mins = (hrsM ? Number(hrsM[1]) * 60 : 0) + (minM ? Number(minM[1]) : 0);
        }
        const runwayNote =
          statusType === 'closed'
            ? `FAA NOTAM closure active · ${reason}`
            : statusType === 'ground-stop'
              ? `FAA Ground Stop in effect · ${reason}`
              : statusType === 'ground-delay'
                ? `FAA Ground Delay Program (${mins || 'active'} min avg) · ${reason}`
                : `Arrival/departure delays reported · ${reason}`;
        updatedMap.set(code, { ...existing, status: statusType, avgDelayMinutes: Math.max(existing.avgDelayMinutes, mins), reason, runwayNotes: runwayNote, updatedAt: nowIso });
        const st = stateByCode[existing.stateCode];
        faaIncidents.push({
          id: `faa-${code.toLowerCase()}-${statusType}`,
          title: `${code} FAA ${statusType === 'closed' ? 'Closure Notice' : statusType === 'ground-stop' ? 'Ground Stop' : statusType === 'ground-delay' ? 'Ground Delay Program' : 'Flight Delays'}`,
          category: 'airports',
          severity: statusType === 'closed' || statusType === 'ground-stop' ? 'critical' : statusType === 'ground-delay' ? 'high' : 'elevated',
          status: 'active',
          stateCode: existing.stateCode,
          stateName: st?.name || existing.stateCode,
          location: `${existing.name} (${code})`,
          lat: existing.lat,
          lng: existing.lng,
          summary: `${reason}${mins ? ` · Avg delay ${mins} min` : ''}.`,
          details: `Verified live FAA National Airspace System (NAS) advisory for ${existing.name} (${code}): ${runwayNote}.`,
          source: 'FAA NAS Status',
          sourceUrl: 'https://nasstatus.faa.gov/',
          updatedAt: nowIso,
          startedAt: nowIso,
          advisoryAction: 'Verify flight departure/arrival times directly with your airline.',
          metrics: { Airport: code, Status: statusType.replace('-', ' ').toUpperCase(), 'Avg Delay': mins ? `${mins} min` : 'Per NOTAM' },
        });
      }
    };
    parseBlocks('Delay', 'delays');
    parseBlocks('Ground_Delay', 'ground-delay');
    parseBlocks('Ground_Stop', 'ground-stop');
    parseBlocks('Airport', 'closed');
    return { ok: true, airports: Array.from(updatedMap.values()), incidents: faaIncidents };
  } catch {
    return { ok: false, airports: fallbackAirports, incidents: [] };
  }
}

async function fetchLivePowerGrids() {
  const nyDate = getEasternDateYYYYMMDD();
  const [ercotRes, caisoRes, nyisoRes, sppRes] = await Promise.all([
    fetchWithTimeout('https://www.ercot.com/api/1/services/read/dashboards/supply-demand.json').then((r) => (r.ok ? r.json() : null)).then(parseERCOT).catch(() => null),
    fetchWithTimeout('https://www.caiso.com/outlook/current/demand.csv').then((r) => (r.ok ? r.text() : '')).then((t) => (t ? parseCAISO(t) : null)).catch(() => null),
    fetchWithTimeout(`https://mis.nyiso.com/public/csv/pal/${nyDate}pal.csv`).then((r) => (r.ok ? r.text() : '')).then((t) => (t ? parseNYISO(t) : null)).catch(() => null),
    fetchWithTimeout('https://marketplace.spp.org/chart-api/gen-mix/asFile').then((r) => (r.ok ? r.text() : '')).then((t) => (t ? parseSPP(t) : null)).catch(() => null),
  ]);
  const liveMap = new Map([['ercot', ercotRes], ['caiso', caisoRes], ['nyiso', nyisoRes], ['spp', sppRes]]);
  let reachableCount = 0;
  const grids = catalog.powerGrids.map((spec) => {
    const parsed = spec.hasLiveFeed ? liveMap.get(spec.id) : null;
    if (parsed && parsed.demandMw !== null) {
      reachableCount += 1;
      return { ...spec, reachable: true, ...parsed };
    }
    return { ...spec, reachable: false, demandMw: null, capacityMw: null, forecastMw: null, reserveMarginPct: null, observedAt: null };
  });
  return { reachableCount, grids };
}

async function fetchUSGSWaterGauges() {
  const ids = catalog.waterGauges.map((s) => `USGS-${s.siteId}`).join(',');
  const empty = catalog.waterGauges.map((s) => ({ ...s, dischargeCfs: null, gageHeightFt: null, observedAt: null, reachable: false }));
  try {
    const res = await fetchWithTimeout(
      `https://api.waterdata.usgs.gov/ogcapi/v0/collections/latest-continuous/items?f=json&monitoring_location_id=${ids}&parameter_code=00060,00065&limit=40`
    );
    if (!res.ok) return { ok: false, gauges: empty };
    const json = await res.json();
    const map = new Map();
    for (const feat of Array.isArray(json?.features) ? json.features : []) {
      const props = feat?.properties;
      if (!props) continue;
      const siteId = String(props.monitoring_location_id || '').replace(/^USGS-/, '');
      const param = String(props.parameter_code || '');
      const val = Number(props.value);
      if (!siteId || !Number.isFinite(val)) continue;
      const entry = map.get(siteId) || { dischargeCfs: null, gageHeightFt: null, observedAt: null };
      if (param === '00060') entry.dischargeCfs = Math.round(val);
      if (param === '00065') entry.gageHeightFt = Math.round(val * 100) / 100;
      if (typeof props.time === 'string' && (!entry.observedAt || props.time > entry.observedAt)) entry.observedAt = props.time;
      map.set(siteId, entry);
    }
    let anyReachable = false;
    const gauges = catalog.waterGauges.map((s) => {
      const m = map.get(s.siteId);
      if (m && (m.dischargeCfs !== null || m.gageHeightFt !== null)) {
        anyReachable = true;
        return { ...s, ...m, reachable: true };
      }
      return { ...s, dischargeCfs: null, gageHeightFt: null, observedAt: null, reachable: false };
    });
    return { ok: anyReachable, gauges };
  } catch {
    return { ok: false, gauges: empty };
  }
}

async function fetchSWPC() {
  try {
    const res = await fetchWithTimeout('https://services.swpc.noaa.gov/products/noaa-scales.json');
    if (!res.ok) return parseSWPC(null);
    return parseSWPC(await res.json());
  } catch {
    return parseSWPC(null);
  }
}

// ---------------------------------------------------------------------------
// Upstream Dependency Clustering & Newsroom Archive Sync
// ---------------------------------------------------------------------------

const BACKBONE_NAME_BY_ID = {
  aws: 'AWS',
  azure: 'Azure',
  gcp: 'GCP',
  cloudflare: 'Cloudflare',
  akamai: 'Akamai',
};

function detectUpstreamClusters(services) {
  const disrupted = services.filter((s) => s.reachable && (s.status === 'outage' || s.status === 'degraded'));
  if (disrupted.length === 0) return [];
  const disruptedBackbones = new Set();
  for (const s of disrupted) {
    const b = BACKBONE_NAME_BY_ID[s.id];
    if (b) disruptedBackbones.add(b);
  }
  const byProvider = new Map();
  for (const svc of disrupted) {
    const providers = new Set(svc.upstreamProviders || []);
    const selfBackbone = BACKBONE_NAME_BY_ID[svc.id];
    if (selfBackbone) providers.add(selfBackbone);
    for (const provider of providers) {
      const list = byProvider.get(provider) || [];
      list.push(svc);
      byProvider.set(provider, list);
    }
  }
  const alerts = [];
  for (const [provider, list] of byProvider.entries()) {
    const backboneDisrupted = disruptedBackbones.has(provider);
    if (list.length < 2) continue;
    const names = list.slice(0, 4).map((s) => s.name).join(', ');
    const more = list.length > 4 ? ` +${list.length - 4} more` : '';
    const summary = backboneDisrupted
      ? `${provider} backbone is currently disrupted alongside ${list.length - 1} dependent service(s): ${names}${more}.`
      : `${list.length} currently disrupted services share ${provider} as a documented upstream provider (${names}${more}). Verify ${provider} status before attributing cause.`;
    alerts.push({
      provider,
      backboneDisrupted,
      affectedServices: list.map((s) => ({ id: s.id, name: s.name, status: s.status, category: s.category })),
      summary,
    });
  }
  return alerts.sort((a, b) => {
    if (a.backboneDisrupted !== b.backboneDisrupted) return a.backboneDisrupted ? -1 : 1;
    return b.affectedServices.length - a.affectedServices.length;
  });
}

function syncNewsroomIncidents(previousIncidents, serviceResults, iodaIncidents, nowIso) {
  const map = new Map();
  for (const inc of Array.isArray(previousIncidents) ? previousIncidents : []) {
    if (inc && inc.id) map.set(inc.id, { ...inc });
  }

  for (const item of serviceResults) {
    const { service, spec, recentIncidents } = item;
    for (const rec of recentIncidents) {
      const id = `auto-${service.id}-${String(rec.externalId).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48)}`;
      const existing = map.get(id);
      const sourceLinks = [{ label: `${service.name} Status Page`, url: service.statusUrl, type: 'status-page' }];
      if (rec.incidentUrl && rec.incidentUrl !== service.statusUrl) {
        sourceLinks.push({ label: `${service.name} Incident Notice`, url: rec.incidentUrl, type: 'official-statement' });
      }
      const isResolved = rec.status === 'resolved' || Boolean(rec.resolvedAt);
      const isMajor = rec.impact === 'major' || rec.impact === 'critical' || rec.impact === 'high' || service.status === 'outage';

      if (existing) {
        existing.title = rec.title || existing.title;
        if (rec.blastRadius) existing.blastRadius = rec.blastRadius;
        if (isResolved && existing.verificationStatus !== 'resolved') {
          existing.verificationStatus = 'resolved';
          existing.resolvedAt = rec.resolvedAt || nowIso;
        }
        existing.updatedAt = nowIso;
      } else {
        map.set(id, {
          id,
          serviceId: service.id,
          entityName: service.name,
          title: rec.title,
          category: service.category,
          verificationStatus: isResolved ? 'resolved' : isMajor ? 'confirmed' : 'acknowledged',
          origin: spec.format === 'rss' ? 'rss-feed' : 'status-feed',
          firstDetectedAt: rec.startedAt || nowIso,
          acknowledgedAt: rec.startedAt || nowIso,
          resolvedAt: isResolved ? rec.resolvedAt || nowIso : null,
          blastRadius: rec.blastRadius || 'Affected regions/components pending vendor detail',
          statedRootCause: 'Undisclosed',
          upstreamProviders: service.upstreamProviders || [],
          sourceLinks,
          updatedAt: nowIso,
        });
      }
    }

    if (service.reachable && (service.status === 'outage' || service.status === 'degraded')) {
      const hasActive = Array.from(map.values()).some((inc) => inc.serviceId === service.id && inc.verificationStatus !== 'resolved');
      if (!hasActive) {
        const id = `live-${service.id}-${(service.activeIncidentStartedAt || nowIso).slice(0, 10)}`;
        if (!map.has(id)) {
          map.set(id, {
            id,
            serviceId: service.id,
            entityName: service.name,
            title: service.activeIncidentTitle || service.statusNote,
            category: service.category,
            verificationStatus: service.status === 'outage' ? 'confirmed' : 'acknowledged',
            origin: spec.format === 'rss' ? 'rss-feed' : 'status-feed',
            firstDetectedAt: service.activeIncidentStartedAt || nowIso,
            acknowledgedAt: service.activeIncidentStartedAt || nowIso,
            resolvedAt: null,
            blastRadius: 'Affected regions/components pending vendor detail',
            statedRootCause: 'Undisclosed',
            upstreamProviders: service.upstreamProviders || [],
            sourceLinks: [{ label: `${service.name} Status Page`, url: service.statusUrl, type: 'status-page' }],
            updatedAt: nowIso,
          });
        }
      }
    } else if (service.reachable && service.status === 'operational') {
      for (const inc of map.values()) {
        if (
          inc.serviceId === service.id &&
          (inc.origin === 'status-feed' || inc.origin === 'rss-feed') &&
          inc.verificationStatus !== 'resolved'
        ) {
          inc.verificationStatus = 'resolved';
          inc.resolvedAt = inc.resolvedAt || nowIso;
          inc.updatedAt = nowIso;
        }
      }
    }
  }

  for (const al of iodaIncidents) {
    const id = `ioda-${al.id}`;
    if (!map.has(id)) {
      map.set(id, {
        id,
        entityName: 'U.S. Internet Routing (IODA)',
        title: al.title,
        category: 'telecom',
        verificationStatus: 'unverified-spike',
        origin: 'ioda-spike',
        firstDetectedAt: al.startedAt,
        acknowledgedAt: null,
        resolvedAt: null,
        blastRadius: al.location,
        statedRootCause: 'Undisclosed',
        upstreamProviders: [],
        sourceLinks: [{ label: 'Georgia Tech IODA (US)', url: al.sourceUrl, type: 'federal-feed' }],
        updatedAt: nowIso,
      });
    }
  }

  return Array.from(map.values())
    .sort((a, b) => Date.parse(b.firstDetectedAt) - Date.parse(a.firstDetectedAt))
    .slice(0, 350);
}

function sortUSIncidents(list) {
  const rank = { critical: 4, high: 3, elevated: 2, advisory: 1 };
  return [...list].sort((a, b) => {
    const diff = (rank[b.severity] || 0) - (rank[a.severity] || 0);
    if (diff !== 0) return diff;
    return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
  });
}

function computeSemanticSignature(snap) {
  if (!snap) return '';
  return JSON.stringify({
    services: (snap.services || []).map((s) => [s.id, s.status, s.statusNote, s.activeIncidentTitle || '', s.severityScore ?? 0]),
    incidents: (snap.incidents || []).map((i) => [i.id, i.severity, i.title]),
    newsroom: (snap.newsroomIncidents || []).map((n) => [n.id, n.verificationStatus, n.title, n.blastRadius, n.severityScore ?? 0]),
    wordingDiffs: (snap.wordingDiffs || []).slice(0, 20).map((d) => [d.entityId, d.field, d.currentText]),
    secFilings: (snap.secFilings || []).map((f) => f.id),
    airports: (snap.airports || []).map((a) => [a.code, a.status, a.avgDelayMinutes]),
    grids: (snap.powerGrids || []).map((g) => [g.id, g.demandMw]),
  });
}

// ---------------------------------------------------------------------------
// Main Execution
// ---------------------------------------------------------------------------

async function main() {
  const startedMs = Date.now();
  const nowIso = new Date().toISOString();

  const [nws, eonet, quakes, ioda, faa, grids, water, swpc, sec, serviceResults] = await Promise.all([
    fetchNWSAlerts(),
    fetchEONETWildfires(),
    fetchUSGSEarthquakes(),
    fetchIODAUSInternet(),
    fetchFAAAirports(),
    fetchLivePowerGrids(),
    fetchUSGSWaterGauges(),
    fetchSWPC(),
    fetchSecEdgar8KFilings(),
    pollAllServices(),
  ]);

  const rawServices = serviceResults.map((r) => r.service);
  const upstreamAlerts = detectUpstreamClusters(rawServices);
  const flaggedProviders = new Set(upstreamAlerts.map((a) => a.provider.toLowerCase()));
  const disruptedBackbones = new Set(upstreamAlerts.filter((a) => a.backboneDisrupted).map((a) => a.provider.toLowerCase()));

  const newsroomRaw = syncNewsroomIncidents(
    previousSnapshot?.newsroomIncidents,
    serviceResults,
    ioda.incidents,
    nowIso
  );

  // Compute repeat counts for severity scoring
  const repeatCounts = {};
  for (const inc of newsroomRaw) {
    const key = (inc.serviceId || inc.entityName).toLowerCase().trim();
    repeatCounts[key] = (repeatCounts[key] || 0) + 1;
  }

  // Detect vendor wording diffs compared to the previously committed snapshot
  const wordingDiffs = detectSnapshotWordingDiffs(previousSnapshot, rawServices, newsroomRaw, nowIso);
  const latestDiffByEntity = new Map();
  for (const diff of wordingDiffs) {
    if (!latestDiffByEntity.has(diff.entityId)) {
      latestDiffByEntity.set(diff.entityId, diff);
    }
  }

  // Attach severity scores (0-100) and latest wording diffs to services & incidents
  const nowMs = Date.now();
  const services = rawServices.map((svc) => {
    const { score, tier } = calculateServiceSeverityScore(svc, {
      flaggedProviders,
      disruptedBackbones,
      nowMs,
    });
    return {
      ...svc,
      severityScore: score,
      severityTier: tier,
      latestWordingDiff: latestDiffByEntity.get(svc.id) || null,
    };
  });

  const newsroomIncidents = newsroomRaw.map((inc) => {
    const key = (inc.serviceId || inc.entityName).toLowerCase().trim();
    const { score, tier } = calculateIncidentSeverityScore(inc, {
      flaggedProviders,
      repeatCount: repeatCounts[key] || 1,
      nowMs,
    });
    return {
      ...inc,
      severityScore: score,
      severityTier: tier,
      latestWordingDiff: latestDiffByEntity.get(inc.serviceId || inc.id) || null,
    };
  });

  const allUSIncidents = sortUSIncidents([
    ...faa.incidents,
    ...nws.incidents,
    ...eonet.incidents,
    ...quakes.incidents,
    ...ioda.incidents,
  ]);

  const snapshot = {
    timestamp: nowIso,
    generatedBy: 'scripts/fetch_outages.js',
    hydrated: true,
    liveSources: {
      nws: nws.ok,
      faa: faa.ok,
      eonet: eonet.ok,
      usgsWater: water.ok,
      usgsQuakes: quakes.ok,
      ioda: ioda.ok,
      swpc: swpc.reachable,
      secEdgar: sec.ok,
      liveGridsReachable: grids.reachableCount,
      liveGridsTotal: catalog.powerGrids.filter((g) => g.hasLiveFeed).length,
      servicesReachable: services.filter((s) => s.reachable).length,
      servicesTotal: services.length,
    },
    incidents: allUSIncidents,
    services,
    customFeeds,
    upstreamAlerts,
    newsroomIncidents,
    wordingDiffs,
    secFilings: sec.filings,
    powerGrids: grids.grids,
    waterGauges: water.gauges,
    airports: faa.airports,
    easBroadcasts: nws.broadcasts,
    spaceWeather: swpc,
  };

  if (SKIP_IF_UNCHANGED && previousSnapshot) {
    if (computeSemanticSignature(previousSnapshot) === computeSemanticSignature(snapshot)) {
      console.log('[fetch_outages] No semantic status changes detected; skipping write.');
      return;
    }
  }

  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  const tmpPath = `${OUTPUT_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(snapshot, null, 2) + '\n', 'utf8');
  fs.renameSync(tmpPath, OUTPUT_PATH);

  const disruptedCount = services.filter((s) => s.reachable && s.status !== 'operational').length;
  const maxSeverity = Math.max(0, ...services.map((s) => s.severityScore || 0));
  const elapsedSec = ((Date.now() - startedMs) / 1000).toFixed(1);

  console.log(
    `[fetch_outages] Wrote public/data/outages.json in ${elapsedSec}s — ` +
      `${snapshot.liveSources.servicesReachable}/${services.length} feeds reachable, ` +
      `${disruptedCount} disrupted (max severity ${maxSeverity}/100), ` +
      `${newsroomIncidents.length} newsroom records, ` +
      `${wordingDiffs.length} wording diffs, ` +
      `${sec.filings.length} SEC 8-K filings.`
  );
}

main().catch((err) => {
  console.error('[fetch_outages] Fatal error:', err);
  process.exit(1);
});
