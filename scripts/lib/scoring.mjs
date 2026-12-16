// Pure ESM severity scoring and wording-diff engine shared by
// scripts/fetch_outages.js (Node.js CI/cron) and unit tests.

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'are', 'was', 'were',
  'have', 'has', 'had', 'been', 'will', 'all', 'our', 'some', 'into', 'onto',
  'across', 'currently', 'being', 'there', 'their', 'about', 'after', 'before',
]);

/**
 * Maps numeric severity score (0-100) to a concise tier.
 * @param {number} score
 * @returns {'critical' | 'high' | 'elevated' | 'low' | 'normal'}
 */
export function scoreToTier(score) {
  if (score >= 80) return 'critical';
  if (score >= 55) return 'high';
  if (score >= 30) return 'elevated';
  if (score >= 1) return 'low';
  return 'normal';
}

const CATEGORY_WEIGHT = {
  cloud: 18,
  telecom: 18,
  banking: 16,
  government: 15,
  healthcare: 15,
  'ai-social': 10,
};

const HEALTH_WEIGHT = {
  outage: 56,
  degraded: 32,
  unreachable: 22,
  maintenance: 12,
  operational: 0,
};

/**
 * Deterministic 0-100 severity score for a tracked service.
 * Operational services always score 0.
 * @param {{ status: string, category: string, upstreamProviders?: string[], activeIncidentStartedAt?: string }} service
 * @param {{ flaggedProviders?: Set<string>, disruptedBackbones?: Set<string>, nowMs?: number }} [opts]
 */
export function calculateServiceSeverityScore(service, opts = {}) {
  const status = service.status || 'operational';
  if (status === 'operational') {
    return { score: 0, tier: 'normal' };
  }

  const nowMs = opts.nowMs ?? Date.now();
  const flaggedProviders = opts.flaggedProviders ?? new Set();
  const disruptedBackbones = opts.disruptedBackbones ?? new Set();

  let score = HEALTH_WEIGHT[status] ?? 20;
  score += CATEGORY_WEIGHT[service.category] ?? 10;

  // Shared upstream / backbone cascade multiplier
  const upstreams = Array.isArray(service.upstreamProviders) ? service.upstreamProviders : [];
  const inFlaggedCluster = upstreams.some((p) => flaggedProviders.has(String(p).toLowerCase()));
  const backboneDown = upstreams.some((p) => disruptedBackbones.has(String(p).toLowerCase()));
  if (backboneDown) {
    score += 14;
  } else if (inFlaggedCluster) {
    score += 8;
  }

  // Duration escalation
  if (service.activeIncidentStartedAt) {
    const startMs = Date.parse(service.activeIncidentStartedAt);
    if (Number.isFinite(startMs)) {
      const elapsedHrs = Math.max(0, (nowMs - startMs) / 3_600_000);
      if (elapsedHrs >= 24) score += 14;
      else if (elapsedHrs >= 6) score += 9;
      else if (elapsedHrs >= 1) score += 4;
    }
  }

  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  return { score: clamped, tier: scoreToTier(clamped) };
}

/**
 * Deterministic 0-100 severity score for a Newsroom incident.
 * @param {{
 *   verificationStatus: string,
 *   category: string,
 *   origin: string,
 *   secItem?: string,
 *   firstDetectedAt: string,
 *   resolvedAt: string | null,
 *   upstreamProviders?: string[],
 *   title?: string,
 * }} incident
 * @param {{ flaggedProviders?: Set<string>, repeatCount?: number, nowMs?: number }} [opts]
 */
export function calculateIncidentSeverityScore(incident, opts = {}) {
  const nowMs = opts.nowMs ?? Date.now();
  const flaggedProviders = opts.flaggedProviders ?? new Set();
  const repeatCount = opts.repeatCount ?? 1;

  // Base score from incident type / verification status
  let score = 0;
  if (incident.secItem === '1.05') {
    score = 72; // Material cybersecurity incident disclosure
  } else if (incident.secItem === '5.04') {
    score = 52; // Benefit plan blackout disclosure
  } else {
    const lowerTitle = String(incident.title || '').toLowerCase();
    const isMajor =
      lowerTitle.includes('outage') ||
      lowerTitle.includes('major') ||
      lowerTitle.includes('disruption') ||
      lowerTitle.includes('down') ||
      lowerTitle.includes('unavailable') ||
      lowerTitle.includes('blackout');
    score = isMajor ? 52 : 34;
    score += CATEGORY_WEIGHT[incident.category] ?? 10;
  }

  // Verification status adjustment
  if (incident.verificationStatus === 'confirmed') score += 14;
  else if (incident.verificationStatus === 'acknowledged') score += 8;
  else if (incident.verificationStatus === 'unverified-spike') score += 4;
  else if (incident.verificationStatus === 'resolved') score = Math.round(score * 0.55);

  // Upstream cluster boost
  const upstreams = Array.isArray(incident.upstreamProviders) ? incident.upstreamProviders : [];
  if (upstreams.some((p) => flaggedProviders.has(String(p).toLowerCase()))) {
    score += 8;
  }

  // Repeat entity escalation
  if (repeatCount >= 3) score += 6;
  else if (repeatCount >= 2) score += 3;

  // Duration escalation
  const startMs = Date.parse(incident.firstDetectedAt);
  const endMs = incident.resolvedAt ? Date.parse(incident.resolvedAt) : nowMs;
  if (Number.isFinite(startMs) && Number.isFinite(endMs)) {
    const elapsedHrs = Math.max(0, (endMs - startMs) / 3_600_000);
    if (elapsedHrs >= 24) score += 12;
    else if (elapsedHrs >= 6) score += 7;
    else if (elapsedHrs >= 1) score += 3;
  }

  const clamped = Math.max(5, Math.min(100, Math.round(score)));
  return { score: clamped, tier: scoreToTier(clamped) };
}

/**
 * Normalizes status wording for diff comparison (collapses whitespace, trims).
 * @param {string} text
 */
export function normalizeWording(text) {
  return String(text || '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Tokenizes meaningful wording terms (length >= 3, excluding boilerplate stop words).
 * @param {string} text
 * @returns {Set<string>}
 */
function extractMeaningfulTerms(text) {
  const words = normalizeWording(text)
    .toLowerCase()
    .replace(/[^a-z0-9\-/]+/g, ' ')
    .split(' ')
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
  return new Set(words);
}

/**
 * Compares previous vs current official wording and returns added/removed keywords.
 * @param {string} previousText
 * @param {string} currentText
 */
export function diffWordingText(previousText, currentText) {
  const prevNorm = normalizeWording(previousText);
  const currNorm = normalizeWording(currentText);

  if (!prevNorm || !currNorm || prevNorm.toLowerCase() === currNorm.toLowerCase()) {
    return { changed: false, addedTerms: [], removedTerms: [] };
  }

  const prevTerms = extractMeaningfulTerms(prevNorm);
  const currTerms = extractMeaningfulTerms(currNorm);

  const addedTerms = [...currTerms].filter((t) => !prevTerms.has(t)).slice(0, 8);
  const removedTerms = [...prevTerms].filter((t) => !currTerms.has(t)).slice(0, 8);

  return {
    changed: true,
    addedTerms,
    removedTerms,
  };
}

/**
 * Detects official wording diffs between the previously committed snapshot and
 * newly polled services & incidents. Ignores unreachable/placeholder transitions.
 * @param {any} previousSnapshot
 * @param {any[]} nextServices
 * @param {any[]} nextIncidents
 * @param {string} detectedAtIso
 */
export function detectSnapshotWordingDiffs(
  previousSnapshot,
  nextServices,
  nextIncidents,
  detectedAtIso
) {
  const prevServicesById = new Map();
  const prevIncidentsById = new Map();

  if (previousSnapshot && Array.isArray(previousSnapshot.services)) {
    for (const svc of previousSnapshot.services) {
      if (svc && svc.id && svc.reachable) {
        prevServicesById.set(svc.id, svc);
      }
    }
  }
  if (previousSnapshot && Array.isArray(previousSnapshot.newsroomIncidents)) {
    for (const inc of previousSnapshot.newsroomIncidents) {
      if (inc && inc.id) {
        prevIncidentsById.set(inc.id, inc);
      }
    }
  }

  const newDiffs = [];

  for (const svc of nextServices) {
    if (!svc.reachable) continue;
    const prev = prevServicesById.get(svc.id);
    if (!prev) continue;

    // Compare statusNote changes (ignoring generic loading placeholders)
    const noteDiff = diffWordingText(prev.statusNote, svc.statusNote);
    if (
      noteDiff.changed &&
      !String(prev.statusNote || '').toLowerCase().includes('connecting to official') &&
      !String(svc.statusNote || '').toLowerCase().includes('connecting to official')
    ) {
      newDiffs.push({
        id: `diff-svc-note-${svc.id}-${Date.parse(detectedAtIso) || Date.now()}`,
        entityId: svc.id,
        entityName: svc.name,
        field: 'statusNote',
        previousText: normalizeWording(prev.statusNote),
        currentText: normalizeWording(svc.statusNote),
        addedTerms: noteDiff.addedTerms,
        removedTerms: noteDiff.removedTerms,
        detectedAt: detectedAtIso,
        sourceUrl: svc.statusUrl,
      });
    }

    // Compare activeIncidentTitle wording revisions when an incident stays active
    if (prev.activeIncidentTitle && svc.activeIncidentTitle) {
      const titleDiff = diffWordingText(prev.activeIncidentTitle, svc.activeIncidentTitle);
      if (titleDiff.changed) {
        newDiffs.push({
          id: `diff-svc-title-${svc.id}-${Date.parse(detectedAtIso) || Date.now()}`,
          entityId: svc.id,
          entityName: svc.name,
          field: 'incidentTitle',
          previousText: normalizeWording(prev.activeIncidentTitle),
          currentText: normalizeWording(svc.activeIncidentTitle),
          addedTerms: titleDiff.addedTerms,
          removedTerms: titleDiff.removedTerms,
          detectedAt: detectedAtIso,
          sourceUrl: svc.statusUrl,
        });
      }
    }
  }

  for (const inc of nextIncidents) {
    const prev = prevIncidentsById.get(inc.id);
    if (!prev) continue;

    const titleDiff = diffWordingText(prev.title, inc.title);
    if (titleDiff.changed) {
      newDiffs.push({
        id: `diff-inc-title-${inc.id}-${Date.parse(detectedAtIso) || Date.now()}`,
        entityId: inc.serviceId || inc.id,
        entityName: inc.entityName,
        field: 'incidentTitle',
        previousText: normalizeWording(prev.title),
        currentText: normalizeWording(inc.title),
        addedTerms: titleDiff.addedTerms,
        removedTerms: titleDiff.removedTerms,
        detectedAt: detectedAtIso,
        sourceUrl: inc.sourceLinks?.[0]?.url || '',
      });
    }

    const blastDiff = diffWordingText(prev.blastRadius, inc.blastRadius);
    if (blastDiff.changed) {
      newDiffs.push({
        id: `diff-inc-blast-${inc.id}-${Date.parse(detectedAtIso) || Date.now()}`,
        entityId: inc.serviceId || inc.id,
        entityName: inc.entityName,
        field: 'blastRadius',
        previousText: normalizeWording(prev.blastRadius),
        currentText: normalizeWording(inc.blastRadius),
        addedTerms: blastDiff.addedTerms,
        removedTerms: blastDiff.removedTerms,
        detectedAt: detectedAtIso,
        sourceUrl: inc.sourceLinks?.[0]?.url || '',
      });
    }
  }

  const priorDiffs = Array.isArray(previousSnapshot?.wordingDiffs)
    ? previousSnapshot.wordingDiffs
    : [];

  // Deduplicate identical consecutive diffs for the same entity/field/currentText
  const combined = [...newDiffs, ...priorDiffs];
  const seen = new Set();
  const deduped = [];
  for (const entry of combined) {
    const key = `${entry.entityId}|${entry.field}|${entry.previousText}|${entry.currentText}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(entry);
    if (deduped.length >= 60) break;
  }

  return deduped;
}
