import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  US_FAA_HUB_CATALOG,
  US_POWER_GRID_CATALOG,
  USGS_WATER_STATION_CATALOG,
  VERIFIED_SERVICE_FEEDS,
} from '../data/verifiedCatalog';
import type {
  AlertHistoryEntry,
  AlertPreferences,
  CustomFeedSpec,
  DashboardSnapshot,
  IncidentCategory,
  NewsroomIncident,
  OutageServiceCategory,
  SourceLink,
  USIncident,
  VerificationStatus,
} from '../types/infrastructure';
import {
  ALL_CATEGORIES,
  DEFAULT_ALERT_PREFERENCES,
  matchesAlertRules,
} from '../utils/monitoring';

const STATIC_DATA_URL = '/data/outages.json';
const POLL_INTERVAL_MS = 60_000;

const PREFS_STORAGE_KEY = 'gridpulse_us_alert_prefs_v2';
const HISTORY_STORAGE_KEY = 'gridpulse_us_alert_history_v2';
const LOCAL_DESK_STORAGE_KEY = 'gridpulse_us_local_desk_overlay_v1';

interface LocalDeskOverlay {
  localIncidents: NewsroomIncident[];
  patches: Record<string, Partial<NewsroomIncident>>;
  customFeeds: CustomFeedSpec[];
}

const EMPTY_OVERLAY: LocalDeskOverlay = {
  localIncidents: [],
  patches: {},
  customFeeds: [],
};

function loadPreferences(): AlertPreferences {
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_ALERT_PREFERENCES;
    const parsed = JSON.parse(raw);
    const validCategories = Array.isArray(parsed.categories)
      ? (parsed.categories.filter((c: unknown): c is IncidentCategory =>
          ALL_CATEGORIES.includes(c as IncidentCategory)
        ) as IncidentCategory[])
      : ALL_CATEGORIES;

    return {
      ...DEFAULT_ALERT_PREFERENCES,
      ...parsed,
      categories: validCategories.length > 0 ? validCategories : ALL_CATEGORIES,
    };
  } catch {
    return DEFAULT_ALERT_PREFERENCES;
  }
}

function loadAlertHistory(): AlertHistoryEntry[] {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function loadLocalOverlay(): LocalDeskOverlay {
  try {
    const raw = localStorage.getItem(LOCAL_DESK_STORAGE_KEY);
    if (!raw) return EMPTY_OVERLAY;
    const parsed = JSON.parse(raw) as Partial<LocalDeskOverlay>;
    return {
      localIncidents: Array.isArray(parsed.localIncidents) ? parsed.localIncidents : [],
      patches: parsed.patches && typeof parsed.patches === 'object' ? parsed.patches : {},
      customFeeds: Array.isArray(parsed.customFeeds) ? parsed.customFeeds : [],
    };
  } catch {
    return EMPTY_OVERLAY;
  }
}

function createInitialSnapshot(): DashboardSnapshot {
  const nowIso = new Date().toISOString();
  return {
    timestamp: nowIso,
    hydrated: false,
    liveSources: {
      nws: false,
      faa: false,
      eonet: false,
      usgsWater: false,
      usgsQuakes: false,
      ioda: false,
      swpc: false,
      secEdgar: false,
      liveGridsReachable: 0,
      liveGridsTotal: US_POWER_GRID_CATALOG.filter((g) => g.hasLiveFeed).length,
      servicesReachable: 0,
      servicesTotal: VERIFIED_SERVICE_FEEDS.length,
    },
    incidents: [],
    services: VERIFIED_SERVICE_FEEDS.map((spec) => ({
      id: spec.id,
      name: spec.name,
      category: spec.category,
      status: 'unreachable',
      feedFormat: spec.format,
      upstreamProviders: spec.upstreamProviders,
      latencyMs: null,
      severityScore: 0,
      severityTier: 'normal',
      statusNote: 'Loading static snapshot from /data/outages.json…',
      statusUrl: spec.statusUrl,
      lastCheckedAt: nowIso,
      reachable: false,
    })),
    customFeeds: [],
    upstreamAlerts: [],
    newsroomIncidents: [],
    wordingDiffs: [],
    secFilings: [],
    powerGrids: US_POWER_GRID_CATALOG.map((g) => ({
      ...g,
      reachable: false,
      demandMw: null,
      capacityMw: null,
      forecastMw: null,
      reserveMarginPct: null,
      observedAt: null,
    })),
    waterGauges: USGS_WATER_STATION_CATALOG.map((w) => ({
      ...w,
      dischargeCfs: null,
      gageHeightFt: null,
      observedAt: null,
      reachable: false,
    })),
    airports: US_FAA_HUB_CATALOG.map((ap) => ({
      ...ap,
      status: 'unknown',
      avgDelayMinutes: 0,
      reason: 'Loading static snapshot…',
      runwayNotes: 'Reading FAA NAS status from /data/outages.json.',
      updatedAt: nowIso,
    })),
    easBroadcasts: [],
    spaceWeather: {
      observedAt: null,
      reachable: false,
      radioBlackout: { scale: 0, text: 'loading' },
      solarRadiation: { scale: 0, text: 'loading' },
      geomagneticStorm: { scale: 0, text: 'loading' },
      sourceUrl: 'https://www.swpc.noaa.gov/noaa-scales-explanation',
    },
  };
}

function playAlertTone() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.setValueAtTime(660, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.32);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.34);
  } catch {
    // AudioContext may be blocked before user gesture
  }
}

export interface CreateSpikePayload {
  serviceId?: string;
  entityName: string;
  title: string;
  category: OutageServiceCategory;
  blastRadius: string;
  upstreamProviders?: string[];
  sourceUrl?: string;
  sourceLabel?: string;
  notes?: string;
}

export interface UpdateIncidentPayload {
  verificationStatus?: VerificationStatus;
  title?: string;
  blastRadius?: string;
  statedRootCause?: string;
  sourceLinks?: SourceLink[];
  notes?: string;
}

export interface CreateCustomFeedPayload {
  name: string;
  category: OutageServiceCategory;
  apiUrl: string;
  statusUrl?: string;
  format: 'rss' | 'statuspage';
  upstreamProviders: string[];
}

export interface UseLiveMonitoringOptions {
  reporterMode?: boolean;
}

export function useLiveMonitoring(options: UseLiveMonitoringOptions = {}) {
  const reporterMode = Boolean(options.reporterMode);

  const [baseSnapshot, setBaseSnapshot] = useState<DashboardSnapshot>(createInitialSnapshot);
  const [overlay, setOverlay] = useState<LocalDeskOverlay>(() =>
    reporterMode ? loadLocalOverlay() : EMPTY_OVERLAY
  );
  const [connected, setConnected] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [preferences, setPreferences] = useState<AlertPreferences>(loadPreferences);
  const [alertHistory, setAlertHistory] = useState<AlertHistoryEntry[]>(loadAlertHistory);
  const [toastAlert, setToastAlert] = useState<AlertHistoryEntry | null>(null);
  const [notificationPermission, setNotificationPermission] = useState<NotificationPermission>(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'default'
  );

  const seenIncidentIdsRef = useRef<Set<string>>(new Set());
  const hasSeededRef = useRef(false);
  const prefsRef = useRef(preferences);
  prefsRef.current = preferences;
  const baseSnapshotRef = useRef(baseSnapshot);
  baseSnapshotRef.current = baseSnapshot;

  // Load local reporter overlay ONLY when entering /admin reporter mode; clear from memory on public view
  useEffect(() => {
    if (reporterMode) {
      setOverlay(loadLocalOverlay());
    } else {
      setOverlay(EMPTY_OVERLAY);
    }
  }, [reporterMode]);

  useEffect(() => {
    try {
      localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(preferences));
    } catch {
      // ignore storage quota
    }
  }, [preferences]);

  useEffect(() => {
    try {
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(alertHistory.slice(0, 40)));
    } catch {
      // ignore storage quota
    }
  }, [alertHistory]);

  // Persist local reporter scratchpad ONLY in /admin reporter mode (never in public view)
  useEffect(() => {
    if (!reporterMode) return;
    try {
      localStorage.setItem(LOCAL_DESK_STORAGE_KEY, JSON.stringify(overlay));
    } catch {
      // ignore storage quota
    }
  }, [overlay, reporterMode]);

  const dispatchAreaAlert = useCallback((entry: AlertHistoryEntry) => {
    setAlertHistory((prev) => [entry, ...prev].slice(0, 40));
    setToastAlert(entry);

    if (prefsRef.current.soundEnabled) {
      playAlertTone();
    }

    if (
      prefsRef.current.pushEnabled &&
      typeof Notification !== 'undefined' &&
      Notification.permission === 'granted'
    ) {
      try {
        new Notification(`GridPulse US · ${entry.severity.toUpperCase()}`, {
          body: `${entry.title} (${entry.location}) — ${entry.summary}`,
          icon: '/pwa-192x192.png',
          tag: entry.id,
        });
      } catch {
        // Ignore notification errors in restricted iframes
      }
    }
  }, []);

  const evaluateIncomingIncidents = useCallback(
    (incoming: USIncident[], hydrated: boolean) => {
      if (!hydrated) return;
      if (!hasSeededRef.current) {
        for (const inc of incoming) {
          seenIncidentIdsRef.current.add(inc.id);
        }
        hasSeededRef.current = true;
        return;
      }

      const now = new Date();
      const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

      for (const inc of incoming) {
        if (seenIncidentIdsRef.current.has(inc.id)) continue;
        seenIncidentIdsRef.current.add(inc.id);

        if (matchesAlertRules(inc, prefsRef.current, hhmm)) {
          dispatchAreaAlert({
            id: `alert-${inc.id}-${Date.now()}`,
            title: inc.title,
            category: inc.category,
            severity: inc.severity,
            stateCode: inc.stateCode,
            location: inc.location,
            summary: inc.summary,
            timestamp: new Date().toISOString(),
            acknowledged: false,
          });
        }
      }
    },
    [dispatchAreaAlert]
  );

  // Exclusive read-only GET fetch from /data/outages.json (zero external API or write calls)
  const fetchStaticSnapshot = useCallback(async () => {
    try {
      const res = await fetch(STATIC_DATA_URL, { cache: 'no-store' });
      if (!res.ok) {
        setConnected(false);
        return null;
      }
      const data = (await res.json()) as DashboardSnapshot;
      const normalized: DashboardSnapshot = {
        ...data,
        wordingDiffs: Array.isArray(data.wordingDiffs) ? data.wordingDiffs : [],
        newsroomIncidents: Array.isArray(data.newsroomIncidents) ? data.newsroomIncidents : [],
        secFilings: Array.isArray(data.secFilings) ? data.secFilings : [],
        upstreamAlerts: Array.isArray(data.upstreamAlerts) ? data.upstreamAlerts : [],
        customFeeds: Array.isArray(data.customFeeds) ? data.customFeeds : [],
      };
      setBaseSnapshot(normalized);
      setConnected(true);
      evaluateIncomingIncidents(normalized.incidents, normalized.hydrated);
      return normalized;
    } catch {
      setConnected(false);
      return null;
    }
  }, [evaluateIncomingIncidents]);

  useEffect(() => {
    let active = true;
    const run = () => {
      if (!active) return;
      fetchStaticSnapshot().catch(() => {});
    };

    run();
    const timer = setInterval(run, POLL_INTERVAL_MS);

    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [fetchStaticSnapshot]);

  const manualRefresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      await fetchStaticSnapshot();
    } finally {
      setIsRefreshing(false);
    }
  }, [fetchStaticSnapshot]);

  // Public view strictly receives unmodified verified data from /data/outages.json.
  // Reporter Mode (/admin) merges local-only browser triage scratchpad on top.
  const snapshot = useMemo<DashboardSnapshot>(() => {
    if (!reporterMode) {
      return baseSnapshot;
    }

    const mergedById = new Map<string, NewsroomIncident>();
    for (const inc of baseSnapshot.newsroomIncidents) {
      const patch = overlay.patches[inc.id];
      mergedById.set(inc.id, patch ? { ...inc, ...patch } : inc);
    }
    for (const localInc of overlay.localIncidents) {
      const patch = overlay.patches[localInc.id];
      mergedById.set(localInc.id, patch ? { ...localInc, ...patch } : localInc);
    }
    const mergedIncidents = Array.from(mergedById.values()).sort(
      (a, b) => Date.parse(b.firstDetectedAt) - Date.parse(a.firstDetectedAt)
    );

    const existingFeedIds = new Set(baseSnapshot.customFeeds.map((f) => f.id));
    const mergedCustomFeeds = [
      ...baseSnapshot.customFeeds,
      ...overlay.customFeeds.filter((f) => !existingFeedIds.has(f.id)),
    ];

    return {
      ...baseSnapshot,
      newsroomIncidents: mergedIncidents,
      customFeeds: mergedCustomFeeds,
    };
  }, [baseSnapshot, overlay, reporterMode]);

  const localEditsCount = useMemo(() => {
    if (!reporterMode) return 0;
    return (
      overlay.localIncidents.length +
      Object.keys(overlay.patches).length +
      overlay.customFeeds.length
    );
  }, [overlay, reporterMode]);

  const resetLocalOverlay = useCallback(() => {
    if (!reporterMode) return;
    setOverlay(EMPTY_OVERLAY);
    try {
      localStorage.removeItem(LOCAL_DESK_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
  }, [reporterMode]);

  const logSpikeAlert = useCallback(
    async (payload: CreateSpikePayload): Promise<NewsroomIncident> => {
      if (!reporterMode) {
        throw new Error('Read-only public mode: write operations are disabled.');
      }
      const nowIso = new Date().toISOString();
      const matchedService = payload.serviceId
        ? baseSnapshotRef.current.services.find((s) => s.id === payload.serviceId)
        : undefined;

      const sourceLinks: SourceLink[] = [];
      const safeUrl = payload.sourceUrl?.trim();
      if (safeUrl && (safeUrl.startsWith('https://') || safeUrl.startsWith('http://'))) {
        sourceLinks.push({
          label: payload.sourceLabel?.trim() || `${payload.entityName} Reference`,
          url: safeUrl,
          type: 'status-page',
        });
      } else if (matchedService?.statusUrl) {
        sourceLinks.push({
          label: `${matchedService.name} Official Status`,
          url: matchedService.statusUrl,
          type: 'status-page',
        });
      }

      const incident: NewsroomIncident = {
        id: `local-spike-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        serviceId: matchedService?.id || payload.serviceId,
        entityName: payload.entityName.trim(),
        title: payload.title.trim(),
        category: payload.category,
        verificationStatus: 'unverified-spike',
        origin: 'manual-spike',
        severityScore: 48,
        severityTier: 'elevated',
        firstDetectedAt: nowIso,
        acknowledgedAt: null,
        resolvedAt: null,
        blastRadius: payload.blastRadius.trim() || 'Unspecified — monitoring reports',
        statedRootCause: 'Undisclosed',
        upstreamProviders:
          payload.upstreamProviders ?? matchedService?.upstreamProviders ?? [],
        sourceLinks,
        notes: payload.notes,
        updatedAt: nowIso,
      };

      setOverlay((prev) => ({
        ...prev,
        localIncidents: [incident, ...prev.localIncidents].slice(0, 120),
      }));
      return incident;
    },
    [reporterMode]
  );

  const updateNewsroomIncident = useCallback(
    async (id: string, patch: UpdateIncidentPayload): Promise<NewsroomIncident> => {
      if (!reporterMode) {
        throw new Error('Read-only public mode: write operations are disabled.');
      }
      const nowIso = new Date().toISOString();
      let resultIncident: NewsroomIncident | null = null;

      setOverlay((prev) => {
        const existingBase = baseSnapshotRef.current.newsroomIncidents.find((i) => i.id === id);
        const existingLocal = prev.localIncidents.find((i) => i.id === id);
        const current = {
          ...(existingBase || existingLocal),
          ...(prev.patches[id] || {}),
        } as NewsroomIncident;

        const nextPatch: Partial<NewsroomIncident> = {
          ...(prev.patches[id] || {}),
          ...patch,
          updatedAt: nowIso,
        };

        if (patch.verificationStatus === 'acknowledged' && !current.acknowledgedAt) {
          nextPatch.acknowledgedAt = nowIso;
          nextPatch.resolvedAt = null;
        } else if (patch.verificationStatus === 'confirmed') {
          if (!current.acknowledgedAt) nextPatch.acknowledgedAt = nowIso;
          nextPatch.resolvedAt = null;
        } else if (patch.verificationStatus === 'resolved') {
          if (!current.acknowledgedAt) nextPatch.acknowledgedAt = nowIso;
          nextPatch.resolvedAt = current.resolvedAt || nowIso;
        } else if (patch.verificationStatus === 'unverified-spike') {
          nextPatch.resolvedAt = null;
        }

        resultIncident = { ...current, ...nextPatch };

        return {
          ...prev,
          patches: {
            ...prev.patches,
            [id]: nextPatch,
          },
        };
      });

      return (
        resultIncident ??
        ({
          id,
          entityName: 'Incident',
          title: patch.title || 'Updated Incident',
          category: 'cloud',
          verificationStatus: patch.verificationStatus || 'acknowledged',
          origin: 'manual-spike',
          firstDetectedAt: nowIso,
          acknowledgedAt: nowIso,
          resolvedAt: null,
          blastRadius: patch.blastRadius || 'Unspecified',
          statedRootCause: patch.statedRootCause || 'Undisclosed',
          upstreamProviders: [],
          sourceLinks: patch.sourceLinks || [],
          updatedAt: nowIso,
        } as NewsroomIncident)
      );
    },
    [reporterMode]
  );

  const logSecFilingToDesk = useCallback(
    async (filingId: string): Promise<NewsroomIncident> => {
      if (!reporterMode) {
        throw new Error('Read-only public mode: write operations are disabled.');
      }
      const filing = baseSnapshotRef.current.secFilings.find((f) => f.id === filingId);
      if (!filing) {
        throw new Error('SEC filing not found in current static snapshot.');
      }
      const nowIso = new Date().toISOString();
      const secItem: '1.05' | '5.04' = filing.items.includes('1.05') ? '1.05' : '5.04';
      const incident: NewsroomIncident = {
        id: `sec-desk-${filing.accessionNumber}`,
        entityName: filing.ticker ? `${filing.companyName} ($${filing.ticker})` : filing.companyName,
        title:
          secItem === '1.05'
            ? `SEC Form 8-K Item 1.05 — Material Cybersecurity Incident`
            : `SEC Form 8-K Item 5.04 — Employee Benefit Plan Blackout`,
        category: 'banking',
        verificationStatus: 'confirmed',
        origin: 'sec-8k',
        severityScore: secItem === '1.05' ? 86 : 66,
        severityTier: secItem === '1.05' ? 'critical' : 'high',
        firstDetectedAt: `${filing.filedAt}T12:00:00Z`,
        acknowledgedAt: `${filing.filedAt}T12:00:00Z`,
        resolvedAt: null,
        blastRadius: filing.location || (filing.stateCode ? `Issuer HQ: ${filing.stateCode}` : 'Public Issuer Disclosure'),
        statedRootCause: 'Undisclosed',
        upstreamProviders: [],
        sourceLinks: [
          {
            label: `SEC EDGAR Form 8-K (${filing.accessionNumber})`,
            url: filing.filingUrl,
            type: 'sec-filing',
          },
        ],
        secItem,
        updatedAt: nowIso,
      };

      setOverlay((prev) => {
        const exists = prev.localIncidents.some((i) => i.id === incident.id);
        return {
          ...prev,
          localIncidents: exists
            ? prev.localIncidents
            : [incident, ...prev.localIncidents].slice(0, 120),
        };
      });
      return incident;
    },
    [reporterMode]
  );

  const addCustomFeed = useCallback(
    async (payload: CreateCustomFeedPayload): Promise<CustomFeedSpec> => {
      if (!reporterMode) {
        throw new Error('Read-only public mode: write operations are disabled.');
      }
      const cleanUrl = payload.apiUrl.trim();
      if (!cleanUrl.startsWith('https://')) {
        throw new Error('Official feed URL must start with https://');
      }
      const slug = payload.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 32);

      const spec: CustomFeedSpec = {
        id: `custom-${slug || 'feed'}-${Date.now().toString(36).slice(-4)}`,
        name: payload.name.trim(),
        category: payload.category,
        apiUrl: cleanUrl,
        statusUrl: payload.statusUrl?.trim() || cleanUrl,
        format: payload.format,
        upstreamProviders: payload.upstreamProviders,
        addedAt: new Date().toISOString(),
      };

      setOverlay((prev) => ({
        ...prev,
        customFeeds: [...prev.customFeeds, spec].slice(-40),
      }));
      return spec;
    },
    [reporterMode]
  );

  const removeCustomFeed = useCallback(
    async (id: string) => {
      if (!reporterMode) {
        throw new Error('Read-only public mode: write operations are disabled.');
      }
      setOverlay((prev) => ({
        ...prev,
        customFeeds: prev.customFeeds.filter((f) => f.id !== id),
      }));
    },
    [reporterMode]
  );

  const requestPushPermission = useCallback(async () => {
    if (typeof Notification === 'undefined') {
      return 'denied' as NotificationPermission;
    }
    const perm = await Notification.requestPermission();
    setNotificationPermission(perm);
    if (perm === 'granted') {
      setPreferences((prev) => ({ ...prev, pushEnabled: true }));
    }
    return perm;
  }, []);

  const triggerTestAreaAlert = useCallback(() => {
    const p = prefsRef.current;
    const areaLabel =
      p.stateCode === 'ALL'
        ? 'Nationwide (U.S.)'
        : p.zipCode
          ? `${p.stateCode} · ZIP ${p.zipCode}`
          : p.stateCode;
    dispatchAreaAlert({
      id: `test-alert-${Date.now()}`,
      title: `Test Critical Alert — ${areaLabel}`,
      category: 'eas',
      severity: 'critical',
      stateCode: p.stateCode,
      location: `${areaLabel} (${p.radiusMiles} mi radius)`,
      summary:
        'GridPulse US area alert delivery verified. Static snapshots from /data/outages.json refresh every 60 seconds.',
      timestamp: new Date().toISOString(),
      isTest: true,
      acknowledged: false,
    });
  }, [dispatchAreaAlert]);

  const acknowledgeAlert = useCallback((id: string) => {
    setAlertHistory((prev) => prev.map((a) => (a.id === id ? { ...a, acknowledged: true } : a)));
    setToastAlert((prev) => (prev?.id === id ? null : prev));
  }, []);

  const clearAlertHistory = useCallback(() => {
    setAlertHistory([]);
    setToastAlert(null);
  }, []);

  const dismissToast = useCallback(() => {
    setToastAlert(null);
  }, []);

  return {
    snapshot,
    rawSnapshot: baseSnapshot,
    localEditsCount,
    resetLocalOverlay,
    connected,
    isRefreshing,
    preferences,
    setPreferences,
    alertHistory,
    toastAlert,
    notificationPermission,
    manualRefresh,
    logSpikeAlert,
    updateNewsroomIncident,
    logSecFilingToDesk,
    addCustomFeed,
    removeCustomFeed,
    requestPushPermission,
    triggerTestAreaAlert,
    acknowledgeAlert,
    clearAlertHistory,
    dismissToast,
  };
}
