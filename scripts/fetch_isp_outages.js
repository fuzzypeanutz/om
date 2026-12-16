#!/usr/bin/env node
import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';

export const PINNED_ISPS = [
  { name: 'Spectrum (Charter)', type: 'Cable', asns: [20115, 10796, 20001, 11427, 11351, 33363] },
  { name: 'Xfinity (Comcast)', type: 'Cable', asns: [7922] },
  { name: 'AT&T (Fiber / Internet / Wireless)', type: 'Fiber/Wireless', asns: [7018, 20057, 6389] },
  { name: 'Verizon (Fios / 5G / Frontier)', type: 'Fiber/Wireless', asns: [701, 6167, 22394, 5650] },
  { name: 'T-Mobile (5G Home / Wireless)', type: '5G/Wireless', asns: [21928] },
  { name: 'Cox Communications', type: 'Cable', asns: [22773] },
  { name: 'Optimum (Altice / Suddenlink)', type: 'Cable', asns: [6128, 19108] },
  { name: 'Starlink (SpaceX)', type: 'Satellite', asns: [14593] },
  { name: 'Mediacom (Xtream)', type: 'Cable', asns: [30036] },
  { name: 'Brightspeed', type: 'Fiber/DSL', asns: [19901] },
  { name: 'Quantum Fiber / CenturyLink', type: 'Fiber/DSL', asns: [209] },
  { name: 'Kinetic (Windstream)', type: 'Fiber/DSL', asns: [7029] },
  { name: 'Sparklight (Cable One)', type: 'Cable', asns: [11492] },
  { name: 'Astound Broadband (RCN)', type: 'Cable', asns: [6079] },
  { name: 'Breezeline', type: 'Cable', asns: [11776] },
  { name: 'WOW! (WideOpenWest)', type: 'Cable', asns: [12083] },
  { name: 'Google Fiber (GFiber)', type: 'Fiber', asns: [16591] },
  { name: 'TDS Telecom', type: 'Fiber/DSL', asns: [4181] },
  { name: 'Fidium Fiber (Consolidated)', type: 'Fiber', asns: [12042, 13977] },
  { name: 'Viasat', type: 'Satellite', asns: [7155] },
  { name: 'Hughesnet', type: 'Satellite', asns: [63062] },
];

// 1. Fetch active U.S. outage alerts from Georgia Tech IODA v2 (No API key required)
export async function fetchIodaAlerts() {
  const now = Math.floor(Date.now() / 1000);
  const twoHoursAgo = now - 7200;
  const url = `https://api.ioda.inetintel.cc.gatech.edu/v2/outages/alerts?from=${twoHoursAgo}&until=${now}&entityType=asn`;

  try {
    const res = await fetch(url);
    if (!res.ok) return [];
    const json = await res.json();
    // Filter to U.S. ASNs with active/critical alerts
    return (json.data || []).filter(
      (alert) => alert.entity?.attrs?.country === 'US' && alert.level !== 'normal'
    );
  } catch (err) {
    console.error('IODA fetch error:', err.message);
    return [];
  }
}

// 2. Fetch active U.S. traffic anomalies from Cloudflare Radar (Optional free token)
export async function fetchCloudflareRadar() {
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!token) return [];

  const url =
    'https://api.cloudflare.com/client/v4/radar/traffic_anomalies?dateRange=1d&location=US&status=VERIFIED';
  try {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return [];
    const json = await res.json();
    return json.result?.trafficAnomalies || [];
  } catch (err) {
    console.error('Cloudflare Radar fetch error:', err.message);
    return [];
  }
}

export function buildIspOutagesSnapshot(iodaAlerts, cfAnomalies, updatedAt = new Date().toISOString()) {
  const iodaByAsn = new Map();
  for (const a of iodaAlerts || []) {
    const asn = Number(a.entity?.code);
    if (asn) iodaByAsn.set(asn, a);
  }

  const cfByAsn = new Map();
  for (const c of cfAnomalies || []) {
    const asn = Number(c.asnDetails?.asn);
    if (asn) cfByAsn.set(asn, c);
  }

  const pinnedAsnSet = new Set();

  // Build pinned top 21 U.S. ISP status list
  const pinnedIsps = PINNED_ISPS.map((isp) => {
    isp.asns.forEach((a) => pinnedAsnSet.add(a));

    const matchedIoda = isp.asns.map((a) => iodaByAsn.get(a)).filter(Boolean);
    const matchedCf = isp.asns.map((a) => cfByAsn.get(a)).filter(Boolean);

    let status = 'Operational';
    if (matchedIoda.length > 0 && matchedCf.length > 0) {
      status = 'Confirmed Outage';
    } else if (matchedIoda.length > 0 || matchedCf.length > 0) {
      status = 'Unverified Spike';
    }

    return {
      name: isp.name,
      type: isp.type,
      asns: isp.asns,
      status,
      sources: {
        ioda: matchedIoda.length > 0,
        cloudflareRadar: matchedCf.length > 0,
      },
      details: matchedCf[0]?.description || matchedIoda[0]?.datasource || null,
    };
  });

  // Catch any OTHER smaller/regional U.S. ISP currently flagging
  const regionalAlerts = [];
  for (const [asn, alert] of iodaByAsn.entries()) {
    if (!pinnedAsnSet.has(asn)) {
      regionalAlerts.push({
        name: alert.entity?.name || `AS${asn}`,
        asn,
        status: cfByAsn.has(asn) ? 'Confirmed Outage' : 'Unverified Spike',
        source: cfByAsn.has(asn) ? 'IODA + Cloudflare Radar' : 'IODA',
        detectedAt: new Date(alert.time * 1000).toISOString(),
      });
    }
  }

  return {
    updatedAt,
    pinnedIsps,
    regionalAlerts,
  };
}

export async function run() {
  const [iodaAlerts, cfAnomalies] = await Promise.all([
    fetchIodaAlerts(),
    fetchCloudflareRadar(),
  ]);

  const output = buildIspOutagesSnapshot(iodaAlerts, cfAnomalies);

  const outPath = path.join(process.cwd(), 'public', 'data', 'isp_outages.json');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(output, null, 2) + '\n');
  console.log(
    `Saved ${output.pinnedIsps.length} pinned ISPs and ${output.regionalAlerts.length} regional alerts.`
  );
}

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMain) {
  run().catch((err) => {
    console.error('ISP outage fetch failed:', err);
    process.exitCode = 1;
  });
}
