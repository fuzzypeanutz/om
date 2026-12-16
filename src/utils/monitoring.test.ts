import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  clampMapPan,
  computePinchTransform,
  computeWheelZoom,
  DEFAULT_ALERT_PREFERENCES,
  extractUSStateCode,
  isTimeInQuietWindow,
  isWithinUSBounds,
  matchesAlertRules,
  MAP_MAX_ZOOM,
  MAP_MIN_ZOOM,
  sortIncidents,
} from './monitoring';
import {
  parseAppleStatus,
  parseCAISODemandCsv,
  parseERCOTSupplyDemand,
  parseGoogleIncidents,
  parseNYISOLoadCsv,
  parseRssStatusFeed,
  parseSecEdgar8K,
  parseSlackStatus,
  parseSPPGenMixCsv,
  parseStatuspageSummary,
  parseStripeStatus,
  parseSWPCScales,
  parseUSGSWaterOgc,
} from './liveParsers';
import {
  detectUpstreamClusters,
  filterNewsroomArchive,
  generateThreadUpdate,
  generateXExport,
} from './newsroom';
import { isReporterAdminRoute } from './accessMode';
import {
  US_FAA_HUB_CATALOG,
  US_POWER_GRID_CATALOG,
  USGS_WATER_STATION_CATALOG,
  VERIFIED_SERVICE_FEEDS,
} from '../data/verifiedCatalog';
import {
  calculateIncidentSeverityScore,
  calculateServiceSeverityScore,
  detectSnapshotWordingDiffs,
  diffWordingText,
  scoreToTier,
} from '../../scripts/lib/scoring.mjs';
import {
  buildIspOutagesSnapshot,
  PINNED_ISPS,
} from '../../scripts/fetch_isp_outages.js';
import type { NewsroomIncident, TrackedService, USIncident } from '../types/infrastructure';

describe('U.S. bounds and state extraction', () => {
  it('accepts CONUS, Alaska, and Hawaii while rejecting foreign coordinates', () => {
    assert.equal(isWithinUSBounds(37.7749, -122.4194), true);
    assert.equal(isWithinUSBounds(61.2181, -149.9003), true);
    assert.equal(isWithinUSBounds(21.3069, -157.8583), true);
    assert.equal(isWithinUSBounds(51.5072, -0.1276), false);
    assert.equal(isWithinUSBounds(35.6762, 139.6503), false);
  });

  it('extracts U.S. state codes from NWS UGC codes and text', () => {
    assert.equal(extractUSStateCode('CAZ006'), 'CA');
    assert.equal(extractUSStateCode('Dallas, TX'), 'TX');
    assert.equal(extractUSStateCode('Unknown region'), null);
  });
});

describe('Alert matching, quiet hours, and sorting', () => {
  const sampleIncident: USIncident = {
    id: 'inc-test-1',
    title: 'Severe Thunderstorm Warning',
    category: 'weather',
    severity: 'high',
    status: 'active',
    stateCode: 'CA',
    stateName: 'California',
    location: 'San Francisco, CA',
    lat: 37.77,
    lng: -122.42,
    summary: 'Severe weather warning issued by NOAA NWS.',
    details: 'Damaging winds possible.',
    source: 'NOAA NWS',
    sourceUrl: 'https://alerts.weather.gov/',
    updatedAt: '2026-06-01T12:00:00Z',
    startedAt: '2026-06-01T11:30:00Z',
  };

  it('matches alerts for selected state and suppresses non-critical during quiet hours', () => {
    const prefs = {
      ...DEFAULT_ALERT_PREFERENCES,
      stateCode: 'CA',
      quietHoursEnabled: true,
      quietStart: '23:00',
      quietEnd: '06:30',
    };
    assert.equal(matchesAlertRules(sampleIncident, prefs, '14:00'), true);
    assert.equal(matchesAlertRules(sampleIncident, prefs, '01:15'), false);
    assert.equal(matchesAlertRules({ ...sampleIncident, severity: 'critical' }, prefs, '01:15'), true);
    assert.equal(matchesAlertRules({ ...sampleIncident, stateCode: 'TX' }, prefs, '14:00'), false);
  });

  it('handles overnight and daytime quiet windows correctly', () => {
    assert.equal(isTimeInQuietWindow('23:30', '23:00', '06:30'), true);
    assert.equal(isTimeInQuietWindow('05:45', '23:00', '06:30'), true);
    assert.equal(isTimeInQuietWindow('12:00', '23:00', '06:30'), false);
    assert.equal(isTimeInQuietWindow('13:30', '13:00', '14:00'), true);
  });

  it('sorts incidents by severity descending then updatedAt descending', () => {
    const sorted = sortIncidents([
      { ...sampleIncident, id: 'a', severity: 'elevated', updatedAt: '2026-06-01T15:00:00Z' },
      { ...sampleIncident, id: 'b', severity: 'critical', updatedAt: '2026-06-01T11:00:00Z' },
      { ...sampleIncident, id: 'c', severity: 'critical', updatedAt: '2026-06-01T14:00:00Z' },
    ]);
    assert.equal(sorted[0].id, 'c');
    assert.equal(sorted[1].id, 'b');
    assert.equal(sorted[2].id, 'a');
  });
});

describe('Map wheel zoom and expanded perimeter panning', () => {
  it('allows panning all the way to California coast and perimeter when zoomed in', () => {
    const atOne = clampMapPan({ x: 300, y: -200 }, 1, 960, 560);
    assert.deepEqual(atOne, { x: 0, y: 0 });

    const zoomed = clampMapPan({ x: 1150, y: 400 }, 3, 960, 560);
    assert.equal(zoomed.x, 1150);
    assert.equal(zoomed.y, 400);

    const extreme = clampMapPan({ x: 99999, y: -99999 }, 3, 960, 560);
    assert.ok(extreme.x < 1700 && extreme.x > 1600);
    assert.ok(extreme.y > -1000 && extreme.y < -900);
  });

  it('anchors scroll-wheel zoom smoothly around cursor coordinates within bounds', () => {
    const zoomedIn = computeWheelZoom({
      currentZoom: 1,
      currentPan: { x: 0, y: 0 },
      deltaY: -120,
      cursorSvgX: 140,
      cursorSvgY: 280,
      mapWidth: 960,
      mapHeight: 560,
    });
    assert.ok(zoomedIn.zoom > 1.1 && zoomedIn.zoom <= MAP_MAX_ZOOM);
    assert.ok(zoomedIn.pan.x > 50);

    const zoomedOut = computeWheelZoom({
      currentZoom: 1.05,
      currentPan: { x: 40, y: -20 },
      deltaY: 120,
      cursorSvgX: 480,
      cursorSvgY: 280,
      mapWidth: 960,
      mapHeight: 560,
    });
    assert.equal(zoomedOut.zoom, MAP_MIN_ZOOM);
    assert.deepEqual(zoomedOut.pan, { x: 0, y: 0 });
  });

  it('supports immediate two-finger pinch-to-zoom and two-finger pan from 1x to max zoom', () => {
    // Immediate pinch-out from default 1x anchored on California (x=140, y=280)
    const pinchedIn = computePinchTransform({
      startZoom: 1,
      startPan: { x: 0, y: 0 },
      startDistance: 100,
      currentDistance: 200,
      startMidpointSvg: { x: 140, y: 280 },
      currentMidpointSvg: { x: 140, y: 280 },
      mapWidth: 960,
      mapHeight: 560,
    });
    assert.equal(pinchedIn.zoom, 2);
    assert.equal(pinchedIn.pan.x, 340);
    assert.equal(pinchedIn.pan.y, 0);

    // Pure two-finger pan while zoomed in (constant distance, moving midpoint)
    const twoFingerPanned = computePinchTransform({
      startZoom: 2,
      startPan: { x: 100, y: -40 },
      startDistance: 150,
      currentDistance: 150,
      startMidpointSvg: { x: 480, y: 280 },
      currentMidpointSvg: { x: 540, y: 230 },
      mapWidth: 960,
      mapHeight: 560,
    });
    assert.equal(twoFingerPanned.zoom, 2);
    assert.equal(twoFingerPanned.pan.x, 160);
    assert.equal(twoFingerPanned.pan.y, -90);

    // Pinch back out to 1x resets pan cleanly to origin
    const snappedTo1x = computePinchTransform({
      startZoom: 2,
      startPan: { x: 340, y: 50 },
      startDistance: 200,
      currentDistance: 80,
      startMidpointSvg: { x: 300, y: 280 },
      currentMidpointSvg: { x: 300, y: 280 },
      mapWidth: 960,
      mapHeight: 560,
    });
    assert.equal(snappedTo1x.zoom, 1);
    assert.deepEqual(snappedTo1x.pan, { x: 0, y: 0 });

    // Clamps cleanly at MAP_MAX_ZOOM
    const maxClamped = computePinchTransform({
      startZoom: 3,
      startPan: { x: 0, y: 0 },
      startDistance: 50,
      currentDistance: 500,
      startMidpointSvg: { x: 480, y: 280 },
      currentMidpointSvg: { x: 480, y: 280 },
      mapWidth: 960,
      mapHeight: 560,
    });
    assert.equal(maxClamped.zoom, MAP_MAX_ZOOM);
  });
});

describe('Verified live feed parsers', () => {
  it('parses ERCOT actual interval over future forecast intervals', () => {
    const parsed = parseERCOTSupplyDemand({
      lastUpdated: '2026-06-01 12:00:00',
      data: [
        { forecast: 0, demand: 52000, capacity: 72000 },
        { forecast: 0, demand: 54000, capacity: 72000 },
        { forecast: 1, demand: 68000, capacity: 73000 },
      ],
    });
    assert.ok(parsed);
    assert.equal(parsed.demandMw, 54000);
    assert.equal(parsed.capacityMw, 72000);
    assert.equal(parsed.reserveMarginPct, 25);
  });

  it('parses CAISO demand CSV for latest valid current demand', () => {
    const csv = [
      'Time,Day ahead forecast,Hour ahead forecast,Current demand',
      '08:00,24000,24200,24150',
      '08:05,24100,24300,24480',
      '08:10,24200,24400,',
    ].join('\n');
    const parsed = parseCAISODemandCsv(csv);
    assert.ok(parsed);
    assert.equal(parsed.demandMw, 24480);
    assert.equal(parsed.forecastMw, 24300);
  });

  it('sums NYISO zonal loads for the latest timestamp', () => {
    const csv = [
      'Time Stamp,Time Zone,Name,PTID,Load',
      '06/01/2026 12:00:00,EDT,CAPITL,61757,1200.4',
      '06/01/2026 12:00:00,EDT,N.Y.C.,61761,5100.6',
      '06/01/2026 12:05:00,EDT,CAPITL,61757,1300.2',
      '06/01/2026 12:05:00,EDT,N.Y.C.,61761,5200.3',
    ].join('\n');
    const parsed = parseNYISOLoadCsv(csv);
    assert.ok(parsed);
    assert.equal(parsed.demandMw, 6501);
  });

  it('parses SPP generation mix CSV load and fuel breakdown', () => {
    const csv = [
      'GMT MKT Interval,Coal,Natural Gas,Nuclear,Wind,Solar,Load',
      '2026-06-01T16:00:00Z,5000,9000,2000,14000,800,31200',
    ].join('\n');
    const parsed = parseSPPGenMixCsv(csv);
    assert.ok(parsed);
    assert.equal(parsed.demandMw, 31200);
    assert.ok(parsed.fuelSummary?.includes('Wind 14,000 MW'));
  });

  it('parses USGS Water OGC GeoJSON discharge and gage height', () => {
    const map = parseUSGSWaterOgc({
      features: [
        {
          properties: {
            monitoring_location_id: 'USGS-09380000',
            parameter_code: '00060',
            value: '11250.4',
            time: '2026-06-01T12:00:00Z',
          },
        },
        {
          properties: {
            monitoring_location_id: 'USGS-09380000',
            parameter_code: '00065',
            value: '6.428',
            time: '2026-06-01T12:15:00Z',
          },
        },
      ],
    });
    const entry = map.get('09380000');
    assert.ok(entry);
    assert.equal(entry.dischargeCfs, 11250);
    assert.equal(entry.gageHeightFt, 6.43);
    assert.equal(entry.observedAt, '2026-06-01T12:15:00Z');
  });

  it('parses vendor status formats (Statuspage, Apple JSONP, Google, Slack, Stripe, SWPC)', () => {
    const sp = parseStatuspageSummary({
      status: { indicator: 'minor', description: 'Partially Degraded Service' },
      incidents: [{ name: 'API Latency in US-East', status: 'investigating' }],
    });
    assert.equal(sp.status, 'degraded');
    assert.equal(sp.activeIncidentTitle, 'API Latency in US-East');

    const appleOk = parseAppleStatus('jsonCallback({"services":[{"serviceName":"iCloud","events":[]}]});');
    assert.equal(appleOk.status, 'operational');

    const appleOut = parseAppleStatus(
      'jsonCallback({"services":[{"serviceName":"iMessage","events":[{"eventStatus":"ongoing","statusType":"Outage"}]}]});'
    );
    assert.equal(appleOut.status, 'outage');

    const gOk = parseGoogleIncidents(
      [{ id: '1', end: '2026-05-01T00:00:00Z', most_recent_update: {} }],
      'Google Cloud'
    );
    assert.equal(gOk.status, 'operational');

    const gActive = parseGoogleIncidents(
      [{ id: '2', external_desc: 'Cloud Run elevated errors', severity: 'high', most_recent_update: {} }],
      'Google Cloud'
    );
    assert.equal(gActive.status, 'outage');

    const slackNotice = parseSlackStatus({
      status: 'active',
      active_incidents: [{ title: 'Planned update', type: 'notice', status: 'active' }],
    });
    assert.equal(slackNotice.status, 'operational');

    const slackOutage = parseSlackStatus({
      status: 'active',
      active_incidents: [{ title: 'Messaging outage', type: 'outage', status: 'active' }],
    });
    assert.equal(slackOutage.status, 'outage');

    assert.equal(parseStripeStatus({ largestatus: 'up', message: 'All systems online' }).status, 'operational');
    assert.equal(parseStripeStatus({ largestatus: 'down', message: 'Checkout down' }).status, 'outage');

    const swpc = parseSWPCScales({
      '0': {
        DateStamp: '2026-06-01',
        TimeStamp: '12:00:00',
        R: { Scale: '0', Text: 'none' },
        S: { Scale: '1', Text: 'minor' },
        G: { Scale: '2', Text: 'moderate' },
      },
    });
    assert.equal(swpc.reachable, true);
    assert.equal(swpc.geomagneticStorm.scale, 2);
  });

  it('parses official RSS status feeds for empty, active, and resolved notices', () => {
    const nowMs = Date.parse('2026-06-15T15:00:00Z');
    const emptyXml = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>AWS Status</title></channel></rss>`;
    const ok = parseRssStatusFeed(emptyXml, 'AWS', nowMs);
    assert.equal(ok.status, 'operational');

    const activeXml = `<?xml version="1.0" encoding="UTF-8"?>
      <rss version="2.0"><channel><title>AWS Status</title>
        <item>
          <title>Service disruption: Increased API Error Rates (US-EAST-1)</title>
          <link>https://health.aws.amazon.com/health/status</link>
          <pubDate>Mon, 15 Jun 2026 14:30:00 GMT</pubDate>
          <description>Investigating elevated error rates in US-EAST-1.</description>
        </item>
      </channel></rss>`;
    const active = parseRssStatusFeed(activeXml, 'AWS', nowMs);
    assert.equal(active.status, 'outage');
    assert.ok(active.activeIncidentTitle?.includes('US-EAST-1'));
    assert.equal(active.recentIncidents?.length, 1);

    const resolvedXml = `<?xml version="1.0" encoding="UTF-8"?>
      <rss version="2.0"><channel><title>Azure Status</title>
        <item>
          <title>Resolved: Virtual Machines Connectivity in East US</title>
          <link>https://azure.status.microsoft/en-us/status</link>
          <pubDate>Mon, 15 Jun 2026 12:00:00 GMT</pubDate>
        </item>
      </channel></rss>`;
    const resolved = parseRssStatusFeed(resolvedXml, 'Microsoft Azure', nowMs);
    assert.equal(resolved.status, 'operational');
    assert.ok(resolved.recentIncidents?.[0]?.resolvedAt);
  });

  it('strictly filters SEC EDGAR Form 8-K Items 1.05 and 5.04 and constructs canonical URLs', () => {
    const payload = {
      hits: {
        hits: [
          {
            _id: '0001193125-26-100001:d12345d8k.htm',
            _source: {
              form: '8-K',
              items: ['1.05', '9.01'],
              file_date: '2026-06-14',
              adsh: '0001193125-26-100001',
              ciks: ['0000320193'],
              display_names: ['ACME CORP (ACME) (CIK 0000320193)'],
            },
          },
          {
            _id: '0001193125-26-100002:falsehit.htm',
            _source: {
              form: '8-K',
              items: ['2.02', '9.01'],
              file_date: '2026-06-14',
              adsh: '0001193125-26-100002',
              ciks: ['0000001234'],
              display_names: ['NOISE INC (NOIS)'],
            },
          },
        ],
      },
    };
    const filings = parseSecEdgar8K(payload, '1.05');
    assert.equal(filings.length, 1);
    assert.ok(filings[0].items.includes('1.05'));
    assert.equal(filings[0].companyName, 'ACME CORP');
    assert.equal(filings[0].ticker, 'ACME');
    assert.equal(
      filings[0].filingUrl,
      'https://www.sec.gov/Archives/edgar/data/320193/000119312526100001/d12345d8k.htm'
    );
  });
});

describe('Newsroom upstream dependency detection, Export for X, and archive filters', () => {
  const makeService = (overrides: Partial<TrackedService>): TrackedService => ({
    id: 'svc-1',
    name: 'Test Service',
    category: 'banking',
    status: 'operational',
    latencyMs: 120,
    reachable: true,
    statusNote: 'Operational',
    statusUrl: 'https://status.example.com/',
    lastCheckedAt: '2026-06-15T15:00:00Z',
    feedFormat: 'statuspage',
    upstreamProviders: ['AWS'],
    ...overrides,
  });

  it('flags shared upstream cloud/CDN clusters when multiple failing services share a backbone', () => {
    const services: TrackedService[] = [
      makeService({ id: 'stripe', name: 'Stripe', status: 'degraded', upstreamProviders: ['AWS'] }),
      makeService({ id: 'plaid', name: 'Plaid', status: 'outage', upstreamProviders: ['AWS'] }),
      makeService({ id: 'cloudflare', name: 'Cloudflare', category: 'cloud', status: 'operational', upstreamProviders: [] }),
    ];
    const alerts = detectUpstreamClusters(services);
    assert.equal(alerts.length, 1);
    assert.equal(alerts[0].provider, 'AWS');
    assert.equal(alerts[0].affectedServices.length, 2);
  });

  it('generates strict zero-speculation two-block Export for X output', () => {
    const unverified: NewsroomIncident = {
      id: 'nr-1',
      entityName: 'Example Bank',
      title: 'Unverified login disruption reports',
      category: 'banking',
      verificationStatus: 'unverified-spike',
      origin: 'manual-spike',
      firstDetectedAt: '2026-06-15T14:00:00Z',
      acknowledgedAt: null,
      resolvedAt: null,
      blastRadius: 'US mobile & web banking',
      statedRootCause: 'Undisclosed',
      upstreamProviders: ['AWS'],
      sourceLinks: [
        { label: 'Example Bank Status', url: 'https://status.examplebank.com/', type: 'status-page' },
        { label: 'Duplicate Link', url: 'https://status.examplebank.com/', type: 'status-page' },
      ],
      updatedAt: '2026-06-15T14:05:00Z',
    };

    const exported = generateXExport(unverified, Date.parse('2026-06-15T14:30:00Z'));
    assert.equal(exported.charCount, exported.postBlock.length);
    assert.ok(exported.postBlock.includes('MONITORING (UNVERIFIED SPIKE)'));
    assert.ok(exported.postBlock.includes('no official confirmation yet'));
    assert.ok(!exported.postBlock.toLowerCase().includes('cyberattack'));
    assert.equal(exported.sourcesBlock.split('\n').filter((l) => l.includes('https://')).length, 1);

    const confirmed = generateXExport(
      { ...unverified, verificationStatus: 'confirmed', acknowledgedAt: '2026-06-15T14:10:00Z' },
      Date.parse('2026-06-15T14:30:00Z')
    );
    assert.ok(confirmed.postBlock.includes('CONFIRMED: Example Bank'));
    assert.ok(confirmed.postBlock.includes('Stated cause: Undisclosed.'));
  });

  it('filters archive for repeat outages (2+) and multi-day blackouts (24h+)', () => {
    const nowMs = Date.parse('2026-06-15T15:00:00Z');
    const items: NewsroomIncident[] = [
      {
        id: 'a1',
        entityName: 'RepeatCo',
        title: 'API outage #1',
        category: 'banking',
        verificationStatus: 'resolved',
        origin: 'status-feed',
        firstDetectedAt: '2026-06-10T10:00:00Z',
        acknowledgedAt: '2026-06-10T10:05:00Z',
        resolvedAt: '2026-06-10T12:00:00Z',
        blastRadius: 'US-East',
        statedRootCause: 'Undisclosed',
        upstreamProviders: ['AWS'],
        sourceLinks: [],
        updatedAt: '2026-06-10T12:00:00Z',
      },
      {
        id: 'a2',
        entityName: 'RepeatCo',
        title: 'API outage #2',
        category: 'banking',
        verificationStatus: 'resolved',
        origin: 'status-feed',
        firstDetectedAt: '2026-06-12T10:00:00Z',
        acknowledgedAt: '2026-06-12T10:05:00Z',
        resolvedAt: '2026-06-14T14:00:00Z',
        blastRadius: 'Nationwide',
        statedRootCause: 'Undisclosed',
        upstreamProviders: ['AWS'],
        sourceLinks: [],
        updatedAt: '2026-06-14T14:00:00Z',
      },
      {
        id: 'b1',
        entityName: 'OneOffCo',
        title: 'Brief latency',
        category: 'telecom',
        verificationStatus: 'resolved',
        origin: 'status-feed',
        firstDetectedAt: '2026-06-14T10:00:00Z',
        acknowledgedAt: '2026-06-14T10:05:00Z',
        resolvedAt: '2026-06-14T10:40:00Z',
        blastRadius: 'West Coast',
        statedRootCause: 'Undisclosed',
        upstreamProviders: [],
        sourceLinks: [],
        updatedAt: '2026-06-14T10:40:00Z',
      },
    ];

    const repeats = filterNewsroomArchive(items, {
      category: 'all',
      status: 'all',
      onlyRepeat: true,
      onlyMultiDay: false,
      query: '',
      dateWindow: '30d',
      nowMs,
    });
    assert.equal(repeats.length, 2);
    assert.ok(repeats.every((r) => r.entityName === 'RepeatCo'));

    const multiDay = filterNewsroomArchive(items, {
      category: 'all',
      status: 'all',
      onlyRepeat: false,
      onlyMultiDay: true,
      query: '',
      dateWindow: '30d',
      nowMs,
    });
    assert.equal(multiDay.length, 1);
    assert.equal(multiDay[0].id, 'a2');
  });
});

describe('Verified catalog integrity', () => {
  it('ensures all verified feeds cover all 6 watchlist categories with unique IDs and HTTPS links', () => {
    assert.ok(VERIFIED_SERVICE_FEEDS.length >= 75, `Expected >= 75 verified feeds, got ${VERIFIED_SERVICE_FEEDS.length}`);
    const ids = new Set<string>();
    const catCounts: Record<string, number> = {};
    for (const s of VERIFIED_SERVICE_FEEDS) {
      assert.ok(!ids.has(s.id), `Duplicate service id ${s.id}`);
      ids.add(s.id);
      catCounts[s.category] = (catCounts[s.category] || 0) + 1;
      assert.ok(s.apiUrl.startsWith('https://'), `Service ${s.id} missing HTTPS apiUrl`);
      assert.ok(s.statusUrl.startsWith('https://'), `Service ${s.id} missing HTTPS statusUrl`);
    }
    for (const cat of ['cloud', 'banking', 'telecom', 'government', 'healthcare', 'ai-social']) {
      assert.ok((catCounts[cat] ?? 0) >= 3, `Expected >= 3 verified feeds in ${cat}, got ${catCounts[cat] ?? 0}`);
    }
    assert.ok(VERIFIED_SERVICE_FEEDS.some((s) => s.id === 'aws' && s.format === 'rss'));
    assert.ok(VERIFIED_SERVICE_FEEDS.some((s) => s.id === 'azure' && s.format === 'rss'));

    for (const g of US_POWER_GRID_CATALOG) {
      assert.ok(g.sourceUrl.startsWith('https://'), `Grid ${g.id} missing HTTPS sourceUrl`);
    }
    for (const w of USGS_WATER_STATION_CATALOG) {
      assert.ok(w.sourceUrl.startsWith('https://'), `Water gauge ${w.siteId} missing HTTPS sourceUrl`);
    }
    for (const a of US_FAA_HUB_CATALOG) {
      assert.ok(a.sourceUrl.startsWith('https://'), `Airport ${a.code} missing HTTPS sourceUrl`);
    }
  });
});

describe('Static fetcher severity scoring and official wording diff engine', () => {
  it('scores operational services as 0 and escalates outages with upstream clusters and duration', () => {
    const ok = calculateServiceSeverityScore({ status: 'operational', category: 'cloud' });
    assert.deepEqual(ok, { score: 0, tier: 'normal' });

    const degraded = calculateServiceSeverityScore({ status: 'degraded', category: 'ai-social' });
    assert.equal(degraded.score, 42);
    assert.equal(degraded.tier, 'elevated');

    const nowMs = Date.parse('2026-06-15T18:00:00Z');
    const cascadingOutage = calculateServiceSeverityScore(
      {
        status: 'outage',
        category: 'banking',
        upstreamProviders: ['AWS'],
        activeIncidentStartedAt: '2026-06-15T10:00:00Z',
      },
      {
        disruptedBackbones: new Set(['aws']),
        nowMs,
      }
    );
    assert.ok(cascadingOutage.score >= 85 && cascadingOutage.score <= 100);
    assert.equal(cascadingOutage.tier, 'critical');
    assert.equal(scoreToTier(80), 'critical');
    assert.equal(scoreToTier(55), 'high');
    assert.equal(scoreToTier(30), 'elevated');
  });

  it('scores SEC 8-K Item 1.05 disclosures higher than resolved minor notices', () => {
    const nowMs = Date.parse('2026-06-15T18:00:00Z');
    const sec105 = calculateIncidentSeverityScore(
      {
        verificationStatus: 'confirmed',
        category: 'banking',
        origin: 'sec-edgar',
        secItem: '1.05',
        firstDetectedAt: '2026-06-15T16:00:00Z',
        resolvedAt: null,
        title: 'SEC Form 8-K Item 1.05 — Material Cybersecurity Incident',
      },
      { nowMs }
    );
    const resolvedMinor = calculateIncidentSeverityScore(
      {
        verificationStatus: 'resolved',
        category: 'ai-social',
        origin: 'status-feed',
        firstDetectedAt: '2026-06-15T16:00:00Z',
        resolvedAt: '2026-06-15T16:20:00Z',
        title: 'Brief elevated API latency',
      },
      { nowMs }
    );
    assert.ok(sec105.score > resolvedMinor.score);
    assert.equal(sec105.tier, 'critical');
  });

  it('detects meaningful official wording edits and ignores whitespace-only changes', () => {
    const same = diffWordingText('All Systems Operational', '  all systems   operational ');
    assert.equal(same.changed, false);

    const edited = diffWordingText(
      'Investigating elevated error rates in US-East',
      'Identified major database failover outage across US-East and US-West'
    );
    assert.equal(edited.changed, true);
    assert.ok(edited.addedTerms.includes('database'));
    assert.ok(edited.addedTerms.includes('outage'));
    assert.ok(edited.removedTerms.includes('investigating'));

    const prevSnapshot = {
      services: [
        {
          id: 'stripe',
          name: 'Stripe',
          reachable: true,
          statusNote: 'Investigating elevated API error rates',
          activeIncidentTitle: 'Elevated API latency',
          statusUrl: 'https://status.stripe.com/',
        },
      ],
      newsroomIncidents: [],
      wordingDiffs: [],
    };
    const nextServices = [
      {
        id: 'stripe',
        name: 'Stripe',
        reachable: true,
        statusNote: 'Confirmed payment processing outage across US checkout',
        activeIncidentTitle: 'Major payment processing outage',
        statusUrl: 'https://status.stripe.com/',
      },
    ];
    const diffs = detectSnapshotWordingDiffs(
      prevSnapshot,
      nextServices,
      [],
      '2026-06-15T18:05:00Z'
    );
    assert.equal(diffs.length, 2);
    assert.equal(diffs[0].entityId, 'stripe');
    assert.equal(diffs[0].field, 'statusNote');
    assert.equal(diffs[1].field, 'incidentTitle');
  });
});

describe('Read-only public route vs /admin Reporter Mode and Thread Updates', () => {
  it('strictly activates reporter mode only on /admin paths or #/admin hashes', () => {
    assert.equal(isReporterAdminRoute('/'), false);
    assert.equal(isReporterAdminRoute('/outages'), false);
    assert.equal(isReporterAdminRoute('/administrator'), false);
    assert.equal(isReporterAdminRoute('/admin-public'), false);
    assert.equal(isReporterAdminRoute('/admin'), true);
    assert.equal(isReporterAdminRoute('/admin/'), true);
    assert.equal(isReporterAdminRoute('/admin/desk'), true);
    assert.equal(isReporterAdminRoute('/', '#/admin'), true);
    assert.equal(isReporterAdminRoute('/', '#/admin/raw'), true);
    assert.equal(isReporterAdminRoute('/', '#/outages'), false);
  });

  it('generates concise zero-speculation thread updates including official wording diffs', () => {
    const inc: NewsroomIncident = {
      id: 'nr-thread-1',
      entityName: 'Cloudflare Edge & DNS',
      title: 'Workers event subscription delays',
      category: 'cloud',
      verificationStatus: 'acknowledged',
      origin: 'status-feed',
      firstDetectedAt: '2026-06-15T14:00:00Z',
      acknowledgedAt: '2026-06-15T14:05:00Z',
      resolvedAt: null,
      blastRadius: 'Cloudflare Workers (US-East)',
      statedRootCause: 'Undisclosed',
      upstreamProviders: [],
      sourceLinks: [
        { label: 'Cloudflare Status', url: 'https://www.cloudflarestatus.com/', type: 'status-page' },
      ],
      latestWordingDiff: {
        id: 'diff-1',
        entityId: 'cloudflare',
        entityName: 'Cloudflare Edge & DNS',
        field: 'statusNote',
        previousText: 'Investigating Workers delays',
        currentText: 'Identified routing issue affecting Workers event subscriptions',
        addedTerms: ['identified', 'routing'],
        removedTerms: ['investigating'],
        detectedAt: '2026-06-15T14:25:00Z',
        sourceUrl: 'https://www.cloudflarestatus.com/',
      },
      updatedAt: '2026-06-15T14:25:00Z',
    };

    const thread = generateThreadUpdate(inc, Date.parse('2026-06-15T14:30:00Z'));
    assert.ok(thread.postBlock.startsWith('UPDATE (14:30 UTC):'));
    assert.ok(thread.postBlock.includes('ACKNOWLEDGED'));
    assert.ok(thread.postBlock.includes('Latest vendor wording: "Identified routing issue affecting Workers event subscriptions".'));
    assert.ok(thread.postBlock.includes('Stated cause: Undisclosed.'));
    assert.ok(thread.sourcesBlock.includes('https://www.cloudflarestatus.com/'));
  });
});

describe('U.S. ISP outage snapshot builder (IODA v2 + Cloudflare Radar)', () => {
  it('defaults all 21 pinned U.S. ISPs to Operational when no alerts are active', () => {
    const snap = buildIspOutagesSnapshot([], [], '2026-06-15T18:00:00Z');
    assert.equal(PINNED_ISPS.length, 21);
    assert.equal(snap.updatedAt, '2026-06-15T18:00:00Z');
    assert.equal(snap.pinnedIsps.length, 21);
    assert.equal(snap.regionalAlerts.length, 0);
    assert.ok(snap.pinnedIsps.every((isp) => isp.status === 'Operational'));
    assert.ok(snap.pinnedIsps.every((isp) => !isp.sources.ioda && !isp.sources.cloudflareRadar));
  });

  it('classifies single-source anomalies as Unverified Spike and dual-source matches as Confirmed Outage', () => {
    const iodaAlerts = [
      {
        entity: { code: '7922', name: 'COMCAST-7922', attrs: { country: 'US' } },
        level: 'critical',
        datasource: 'bgp',
        time: 1781546400,
      },
      {
        entity: { code: '7018', name: 'ATT-INTERNET4', attrs: { country: 'US' } },
        level: 'warning',
        datasource: 'ping-slash24',
        time: 1781546500,
      },
    ];
    const cfAnomalies = [
      {
        asnDetails: { asn: 7922 },
        description: 'Major traffic drop observed on AS7922 in US',
      },
      {
        asnDetails: { asn: 14593 },
        description: 'Traffic anomaly detected on Starlink AS14593',
      },
    ];

    const snap = buildIspOutagesSnapshot(iodaAlerts, cfAnomalies, '2026-06-15T18:05:00Z');
    const xfinity = snap.pinnedIsps.find((i) => i.name.includes('Xfinity'));
    const att = snap.pinnedIsps.find((i) => i.name.includes('AT&T'));
    const starlink = snap.pinnedIsps.find((i) => i.name.includes('Starlink'));
    const spectrum = snap.pinnedIsps.find((i) => i.name.includes('Spectrum'));

    assert.equal(xfinity?.status, 'Confirmed Outage');
    assert.deepEqual(xfinity?.sources, { ioda: true, cloudflareRadar: true });
    assert.equal(xfinity?.details, 'Major traffic drop observed on AS7922 in US');

    assert.equal(att?.status, 'Unverified Spike');
    assert.deepEqual(att?.sources, { ioda: true, cloudflareRadar: false });
    assert.equal(att?.details, 'ping-slash24');

    assert.equal(starlink?.status, 'Unverified Spike');
    assert.deepEqual(starlink?.sources, { ioda: false, cloudflareRadar: true });

    assert.equal(spectrum?.status, 'Operational');
  });

  it('surfaces non-pinned U.S. ASNs in regionalAlerts with accurate status and timestamps', () => {
    const iodaAlerts = [
      {
        entity: { code: '399123', name: 'Midwest Fiber Co-op', attrs: { country: 'US' } },
        level: 'critical',
        datasource: 'bgp',
        time: 1781546400,
      },
      {
        entity: { code: '399456', name: 'Pacific Municipal Broadband', attrs: { country: 'US' } },
        level: 'warning',
        datasource: 'merit-nt',
        time: 1781546460,
      },
    ];
    const cfAnomalies = [{ asnDetails: { asn: 399123 }, description: 'Verified regional drop' }];

    const snap = buildIspOutagesSnapshot(iodaAlerts, cfAnomalies, '2026-06-15T18:10:00Z');
    assert.equal(snap.regionalAlerts.length, 2);

    const confirmed = snap.regionalAlerts.find((r) => r.asn === 399123);
    assert.equal(confirmed?.name, 'Midwest Fiber Co-op');
    assert.equal(confirmed?.status, 'Confirmed Outage');
    assert.equal(confirmed?.source, 'IODA + Cloudflare Radar');
    assert.equal(confirmed?.detectedAt, new Date(1781546400 * 1000).toISOString());

    const unverified = snap.regionalAlerts.find((r) => r.asn === 399456);
    assert.equal(unverified?.status, 'Unverified Spike');
    assert.equal(unverified?.source, 'IODA');
  });
});

