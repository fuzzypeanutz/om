export type IncidentCategory =
  | 'weather'
  | 'airports'
  | 'fires'
  | 'seismic'
  | 'internet'
  | 'eas';

export type OutageServiceCategory =
  | 'cloud'
  | 'banking'
  | 'telecom'
  | 'government'
  | 'healthcare'
  | 'ai-social';

export type Severity = 'critical' | 'high' | 'elevated' | 'advisory';

export type SeverityTier = 'critical' | 'high' | 'elevated' | 'low' | 'normal';

export type ServiceHealth = 'operational' | 'degraded' | 'outage' | 'maintenance' | 'unreachable';

export type StatusFeedFormat =
  | 'statuspage'
  | 'apple'
  | 'google-incidents'
  | 'slack'
  | 'stripe'
  | 'rss';

export type VerificationStatus =
  | 'unverified-spike'
  | 'acknowledged'
  | 'confirmed'
  | 'resolved';

export type SourceLinkType =
  | 'status-page'
  | 'sec-filing'
  | 'official-statement'
  | 'federal-feed';

export interface SourceLink {
  label: string;
  url: string;
  type: SourceLinkType;
}

export interface WordingDiffEntry {
  id: string;
  entityId: string;
  entityName: string;
  field: 'statusNote' | 'incidentTitle' | 'blastRadius';
  previousText: string;
  currentText: string;
  addedTerms: string[];
  removedTerms: string[];
  detectedAt: string;
  sourceUrl: string;
}

export interface USIncident {
  id: string;
  title: string;
  category: IncidentCategory;
  severity: Severity;
  status: 'active' | 'monitoring';
  stateCode: string;
  stateName: string;
  location: string;
  lat: number;
  lng: number;
  summary: string;
  details: string;
  source: string;
  sourceUrl: string;
  updatedAt: string;
  startedAt: string;
  advisoryAction?: string;
  metrics?: Record<string, string>;
}

export interface TrackedService {
  id: string;
  name: string;
  category: OutageServiceCategory;
  status: ServiceHealth;
  feedFormat: StatusFeedFormat;
  upstreamProviders: string[];
  latencyMs: number | null;
  severityScore?: number;
  severityTier?: SeverityTier;
  latestWordingDiff?: WordingDiffEntry | null;
  activeIncidentTitle?: string;
  activeIncidentStartedAt?: string;
  statusNote: string;
  statusUrl: string;
  lastCheckedAt: string;
  reachable: boolean;
  isCustomFeed?: boolean;
}

export interface CustomFeedSpec {
  id: string;
  name: string;
  category: OutageServiceCategory;
  apiUrl: string;
  statusUrl: string;
  format: 'rss' | 'statuspage';
  upstreamProviders: string[];
  addedAt: string;
}

export interface UpstreamDependencyAlert {
  provider: string;
  backboneDisrupted: boolean;
  affectedServices: Array<{
    id: string;
    name: string;
    status: ServiceHealth;
    category: OutageServiceCategory;
  }>;
  summary: string;
}

export interface SecEdgarFiling {
  id: string;
  companyName: string;
  ticker: string | null;
  cik: string;
  stateCode: string | null;
  location: string | null;
  form: string;
  items: string[];
  itemLabel: string;
  filedAt: string;
  periodEnding: string | null;
  accessionNumber: string;
  filingUrl: string;
}

export interface NewsroomIncident {
  id: string;
  serviceId?: string;
  entityName: string;
  title: string;
  category: OutageServiceCategory;
  verificationStatus: VerificationStatus;
  origin: 'status-feed' | 'rss-feed' | 'sec-8k' | 'ioda-spike' | 'manual-spike' | 'api-spike';
  severityScore?: number;
  severityTier?: SeverityTier;
  latestWordingDiff?: WordingDiffEntry | null;
  firstDetectedAt: string;
  acknowledgedAt: string | null;
  resolvedAt: string | null;
  blastRadius: string;
  statedRootCause: string;
  upstreamProviders: string[];
  sourceLinks: SourceLink[];
  notes?: string;
  secItem?: '1.05' | '5.04';
  updatedAt: string;
}

export interface PowerGridRegion {
  id: string;
  isoCode: string;
  name: string;
  states: string[];
  hasLiveFeed: boolean;
  reachable: boolean;
  demandMw: number | null;
  capacityMw: number | null;
  forecastMw: number | null;
  reserveMarginPct: number | null;
  fuelSummary?: string;
  observedAt: string | null;
  sourceName: string;
  sourceUrl: string;
  lat: number;
  lng: number;
}

export interface WaterGaugeStation {
  siteId: string;
  name: string;
  basin: string;
  stateCode: string;
  dischargeCfs: number | null;
  gageHeightFt: number | null;
  observedAt: string | null;
  sourceName: string;
  sourceUrl: string;
  lat: number;
  lng: number;
  reachable: boolean;
}

export interface AirportStatus {
  code: string;
  name: string;
  city: string;
  stateCode: string;
  status: 'open' | 'delays' | 'ground-delay' | 'ground-stop' | 'closed' | 'unknown';
  avgDelayMinutes: number;
  reason: string;
  runwayNotes: string;
  sourceUrl: string;
  lat: number;
  lng: number;
  updatedAt: string;
}

export interface EASBroadcast {
  id: string;
  eventCode: string;
  headline: string;
  originator: string;
  severity: Severity;
  stateCode: string;
  areaDesc: string;
  channel: string;
  issuedAt: string;
  expiresAt: string;
  instruction: string;
  sourceUrl: string;
}

export interface SpaceWeatherStatus {
  observedAt: string | null;
  reachable: boolean;
  radioBlackout: { scale: number; text: string };
  solarRadiation: { scale: number; text: string };
  geomagneticStorm: { scale: number; text: string };
  sourceUrl: string;
}

export interface AlertPreferences {
  stateCode: string;
  zipCode: string;
  radiusMiles: number;
  minSeverity: Severity;
  categories: IncidentCategory[];
  pushEnabled: boolean;
  soundEnabled: boolean;
  quietHoursEnabled: boolean;
  quietStart: string;
  quietEnd: string;
}

export interface AlertHistoryEntry {
  id: string;
  title: string;
  category: IncidentCategory;
  severity: Severity;
  stateCode: string;
  location: string;
  summary: string;
  timestamp: string;
  isTest?: boolean;
  acknowledged: boolean;
}

export interface LiveSourcesMeta {
  nws: boolean;
  faa: boolean;
  eonet: boolean;
  usgsWater: boolean;
  usgsQuakes: boolean;
  ioda: boolean;
  swpc: boolean;
  secEdgar: boolean;
  liveGridsReachable: number;
  liveGridsTotal: number;
  servicesReachable: number;
  servicesTotal: number;
}

export interface DashboardSnapshot {
  timestamp: string;
  generatedBy?: string;
  hydrated: boolean;
  liveSources: LiveSourcesMeta;
  incidents: USIncident[];
  services: TrackedService[];
  customFeeds: CustomFeedSpec[];
  upstreamAlerts: UpstreamDependencyAlert[];
  newsroomIncidents: NewsroomIncident[];
  wordingDiffs: WordingDiffEntry[];
  secFilings: SecEdgarFiling[];
  powerGrids: PowerGridRegion[];
  waterGauges: WaterGaugeStation[];
  airports: AirportStatus[];
  easBroadcasts: EASBroadcast[];
  spaceWeather: SpaceWeatherStatus;
}

export type IspOutageStatus = 'Operational' | 'Unverified Spike' | 'Confirmed Outage';

export interface PinnedIspEntry {
  name: string;
  type: string;
  asns: number[];
  status: IspOutageStatus;
  sources: {
    ioda: boolean;
    cloudflareRadar: boolean;
  };
  details: string | null;
}

export interface RegionalIspAlert {
  name: string;
  asn: number;
  status: 'Unverified Spike' | 'Confirmed Outage';
  source: string;
  detectedAt: string;
}

export interface IspOutagesSnapshot {
  updatedAt: string | null;
  pinnedIsps: PinnedIspEntry[];
  regionalAlerts: RegionalIspAlert[];
}

export type ActiveView =
  | 'overview'
  | 'newsroom'
  | 'outages'
  | 'isps'
  | 'infrastructure'
  | 'aviation-hazards'
  | 'alerts';
