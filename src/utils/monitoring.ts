import type {
  AlertPreferences,
  IncidentCategory,
  Severity,
  USIncident,
} from '../types/infrastructure';
import { STATE_BY_CODE, US_STATES } from '../data/usStates';

export const SEVERITY_RANK: Record<Severity, number> = {
  critical: 4,
  high: 3,
  elevated: 2,
  advisory: 1,
};

export const CATEGORY_META: Record<
  IncidentCategory,
  { label: string; shortLabel: string; colorHex: string }
> = {
  weather: { label: 'Severe Weather', shortLabel: 'Weather', colorHex: '#38BDF8' },
  airports: { label: 'FAA Aviation', shortLabel: 'FAA', colorHex: '#FB923C' },
  fires: { label: 'Wildfires (NASA)', shortLabel: 'Wildfire', colorHex: '#F43F5E' },
  seismic: { label: 'Seismic (USGS)', shortLabel: 'Seismic', colorHex: '#F59E0B' },
  internet: { label: 'U.S. Internet (IODA)', shortLabel: 'Internet', colorHex: '#22D3EE' },
  eas: { label: 'EAS / IPAWS', shortLabel: 'EAS', colorHex: '#EF4444' },
};

export const ALL_CATEGORIES: IncidentCategory[] = Object.keys(CATEGORY_META) as IncidentCategory[];

export const DEFAULT_ALERT_PREFERENCES: AlertPreferences = {
  stateCode: 'CA',
  zipCode: '',
  radiusMiles: 75,
  minSeverity: 'high',
  categories: ALL_CATEGORIES,
  pushEnabled: false,
  soundEnabled: true,
  quietHoursEnabled: false,
  quietStart: '23:00',
  quietEnd: '06:30',
};

export function isWithinUSBounds(lat: number, lng: number): boolean {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  const inConus = lat >= 24.39 && lat <= 49.39 && lng >= -125.0 && lng <= -66.88;
  const inAlaska = lat >= 51.2 && lat <= 71.5 && lng >= -179.2 && lng <= -129.9;
  const inHawaii = lat >= 18.9 && lat <= 22.3 && lng >= -160.3 && lng <= -154.7;
  return inConus || inAlaska || inHawaii;
}

export function nearestUSState(lat: number, lng: number): { code: string; name: string } {
  let best = US_STATES[0];
  let minDist = Infinity;
  for (const st of US_STATES) {
    const dLat = st.lat - lat;
    const dLng = st.lng - lng;
    const distSq = dLat * dLat + dLng * dLng;
    if (distSq < minDist) {
      minDist = distSq;
      best = st;
    }
  }
  return { code: best.code, name: best.name };
}

export function extractUSStateCode(text: string): string | null {
  if (!text) return null;
  const ugcMatch = text.match(/\b([A-Z]{2})[CZ]\d{3}\b/);
  if (ugcMatch && STATE_BY_CODE[ugcMatch[1]]) {
    return ugcMatch[1];
  }
  const abbrevMatch = text.match(/(?:,\s*|\()([A-Z]{2})(?:\b|\))/);
  if (abbrevMatch && STATE_BY_CODE[abbrevMatch[1]]) {
    return abbrevMatch[1];
  }
  return null;
}

export function matchesAlertRules(
  incident: USIncident,
  prefs: AlertPreferences,
  currentTimeHHMM?: string
): boolean {
  if (!prefs.categories.includes(incident.category)) {
    return false;
  }

  if (SEVERITY_RANK[incident.severity] < SEVERITY_RANK[prefs.minSeverity]) {
    return false;
  }

  const stateMatches =
    prefs.stateCode === 'ALL' ||
    incident.stateCode === prefs.stateCode ||
    (incident.stateCode === 'US' && incident.severity === 'critical');

  if (!stateMatches) {
    return false;
  }

  if (prefs.quietHoursEnabled && currentTimeHHMM && incident.severity !== 'critical') {
    if (isTimeInQuietWindow(currentTimeHHMM, prefs.quietStart, prefs.quietEnd)) {
      return false;
    }
  }

  return true;
}

export function isTimeInQuietWindow(timeHHMM: string, startHHMM: string, endHHMM: string): boolean {
  const toMinutes = (hhmm: string) => {
    const [h, m] = hhmm.split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
  };
  const t = toMinutes(timeHHMM);
  const start = toMinutes(startHHMM);
  const end = toMinutes(endHHMM);

  if (start === end) return false;
  if (start < end) {
    return t >= start && t < end;
  }
  return t >= start || t < end;
}

export function sortIncidents(incidents: USIncident[]): USIncident[] {
  return [...incidents].sort((a, b) => {
    const sevDiff = SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity];
    if (sevDiff !== 0) return sevDiff;
    return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
  });
}

export function filterIncidents(
  incidents: USIncident[],
  opts: {
    categories?: IncidentCategory[];
    stateCode?: string | null;
    severity?: Severity | 'all';
    query?: string;
  }
): USIncident[] {
  const q = (opts.query ?? '').trim().toLowerCase();
  return sortIncidents(
    incidents.filter((inc) => {
      if (opts.categories && opts.categories.length > 0 && !opts.categories.includes(inc.category)) {
        return false;
      }
      if (opts.stateCode && opts.stateCode !== 'ALL' && inc.stateCode !== opts.stateCode && inc.stateCode !== 'US') {
        return false;
      }
      if (opts.severity && opts.severity !== 'all' && inc.severity !== opts.severity) {
        return false;
      }
      if (q) {
        const haystack = `${inc.title} ${inc.location} ${inc.stateName} ${inc.stateCode} ${inc.summary} ${inc.source} ${inc.category}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    })
  );
}

export function formatRelativeTime(isoString: string, nowMs: number = Date.now()): string {
  const parsed = new Date(isoString).getTime();
  if (!Number.isFinite(parsed)) return isoString;
  const diffMs = Math.max(0, nowMs - parsed);
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

export const MAP_MIN_ZOOM = 1;
export const MAP_MAX_ZOOM = 6;

export function clampMapPan(
  pan: { x: number; y: number },
  zoom: number,
  mapWidth: number,
  mapHeight: number
): { x: number; y: number } {
  const safeZoom = Math.max(MAP_MIN_ZOOM, Math.min(MAP_MAX_ZOOM, zoom));
  if (safeZoom <= 1.001) {
    return { x: 0, y: 0 };
  }
  const maxPanX = mapWidth * 0.56 * safeZoom;
  const maxPanY = mapHeight * 0.56 * safeZoom;
  return {
    x: Math.max(-maxPanX, Math.min(maxPanX, pan.x)),
    y: Math.max(-maxPanY, Math.min(maxPanY, pan.y)),
  };
}

export function computeWheelZoom(params: {
  currentZoom: number;
  currentPan: { x: number; y: number };
  deltaY: number;
  cursorSvgX: number;
  cursorSvgY: number;
  mapWidth: number;
  mapHeight: number;
}): { zoom: number; pan: { x: number; y: number } } {
  const { currentZoom, currentPan, deltaY, cursorSvgX, cursorSvgY, mapWidth, mapHeight } = params;
  const factor = deltaY < 0 ? 1.18 : 1 / 1.18;
  const nextZoom = Number(
    Math.max(MAP_MIN_ZOOM, Math.min(MAP_MAX_ZOOM, currentZoom * factor)).toFixed(3)
  );

  if (nextZoom <= 1.001) {
    return { zoom: 1, pan: { x: 0, y: 0 } };
  }

  const cx = mapWidth / 2;
  const cy = mapHeight / 2;
  const worldOffsetX = (cursorSvgX - cx - currentPan.x) / currentZoom;
  const worldOffsetY = (cursorSvgY - cy - currentPan.y) / currentZoom;

  const rawPan = {
    x: cursorSvgX - cx - worldOffsetX * nextZoom,
    y: cursorSvgY - cy - worldOffsetY * nextZoom,
  };

  return {
    zoom: nextZoom,
    pan: clampMapPan(rawPan, nextZoom, mapWidth, mapHeight),
  };
}

export function computePinchTransform(params: {
  startZoom: number;
  startPan: { x: number; y: number };
  startDistance: number;
  currentDistance: number;
  startMidpointSvg: { x: number; y: number };
  currentMidpointSvg: { x: number; y: number };
  mapWidth: number;
  mapHeight: number;
}): { zoom: number; pan: { x: number; y: number } } {
  const {
    startZoom,
    startPan,
    startDistance,
    currentDistance,
    startMidpointSvg,
    currentMidpointSvg,
    mapWidth,
    mapHeight,
  } = params;

  const safeStartZoom = Math.max(MAP_MIN_ZOOM, Math.min(MAP_MAX_ZOOM, startZoom));
  const safeStartDist = Math.max(1, startDistance);
  const safeCurrentDist = Math.max(1, currentDistance);
  const scaleRatio = safeCurrentDist / safeStartDist;

  const nextZoom = Number(
    Math.max(MAP_MIN_ZOOM, Math.min(MAP_MAX_ZOOM, safeStartZoom * scaleRatio)).toFixed(3)
  );

  if (nextZoom <= 1.001) {
    return { zoom: 1, pan: { x: 0, y: 0 } };
  }

  const cx = mapWidth / 2;
  const cy = mapHeight / 2;
  const worldOffsetX = (startMidpointSvg.x - cx - startPan.x) / safeStartZoom;
  const worldOffsetY = (startMidpointSvg.y - cy - startPan.y) / safeStartZoom;

  const rawPan = {
    x: currentMidpointSvg.x - cx - worldOffsetX * nextZoom,
    y: currentMidpointSvg.y - cy - worldOffsetY * nextZoom,
  };

  return {
    zoom: nextZoom,
    pan: clampMapPan(rawPan, nextZoom, mapWidth, mapHeight),
  };
}

