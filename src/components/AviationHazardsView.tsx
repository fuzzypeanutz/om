import React, { useMemo, useState } from 'react';
import {
  Activity,
  CloudLightning,
  ExternalLink,
  Flame,
  Plane,
  Radio,
  Sun,
  Wifi,
} from 'lucide-react';
import type {
  AirportStatus,
  EASBroadcast,
  SpaceWeatherStatus,
  USIncident,
} from '../types/infrastructure';
import { CATEGORY_META, formatRelativeTime } from '../utils/monitoring';

interface AviationHazardsViewProps {
  airports: AirportStatus[];
  incidents: USIncident[];
  easBroadcasts: EASBroadcast[];
  spaceWeather: SpaceWeatherStatus;
  hydrated: boolean;
  onSelectIncident: (incident: USIncident) => void;
}

const AIRPORT_STATUS_STYLE: Record<AirportStatus['status'], { label: string; badge: string }> = {
  open: {
    label: 'Normal',
    badge: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
  },
  delays: {
    label: 'Delays',
    badge: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
  },
  'ground-delay': {
    label: 'Ground Delay',
    badge: 'bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-500/30',
  },
  'ground-stop': {
    label: 'Ground Stop',
    badge: 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/35',
  },
  closed: {
    label: 'Closed',
    badge: 'bg-rose-600/20 text-rose-600 dark:text-rose-300 border-rose-500/40',
  },
  unknown: {
    label: 'Unavailable',
    badge: 'bg-slate-500/15 text-slate-600 dark:text-slate-400 border-slate-500/30',
  },
};

function scaleTone(scale: number): string {
  if (scale >= 3) return 'text-rose-600 dark:text-rose-400';
  if (scale >= 1) return 'text-amber-600 dark:text-amber-400';
  return 'text-emerald-600 dark:text-emerald-400';
}

export const AviationHazardsView: React.FC<AviationHazardsViewProps> = ({
  airports,
  incidents,
  easBroadcasts,
  spaceWeather,
  hydrated,
  onSelectIncident,
}) => {
  const [onlyImpactedAirports, setOnlyImpactedAirports] = useState(false);

  const visibleAirports = useMemo(() => {
    const rank: Record<AirportStatus['status'], number> = {
      closed: 5,
      'ground-stop': 4,
      'ground-delay': 3,
      delays: 2,
      open: 1,
      unknown: 0,
    };
    const sorted = [...airports].sort(
      (a, b) => rank[b.status] - rank[a.status] || b.avgDelayMinutes - a.avgDelayMinutes
    );
    return onlyImpactedAirports
      ? sorted.filter((a) => a.status !== 'open' && a.status !== 'unknown')
      : sorted;
  }, [airports, onlyImpactedAirports]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">
          U.S. Aviation, Severe Weather, Wildfires, Seismic, Space Weather & EAS
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          100% live feeds from FAA National Airspace System, NOAA NWS, NOAA SWPC, NASA EONET, USGS Earthquakes, and Georgia Tech IODA
        </p>
      </div>

      {/* NOAA Space Weather Scales Strip */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B111E] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <Sun className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              NOAA Space Weather Conditions (Grid & Radio Risk)
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {spaceWeather.reachable && spaceWeather.observedAt
                ? `Observed ${spaceWeather.observedAt}`
                : hydrated
                  ? 'NOAA SWPC feed temporarily unavailable'
                  : 'Syncing NOAA SWPC scales…'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs">
          <div className="flex items-center gap-2">
            <span className="text-slate-500 dark:text-slate-400">Radio Blackout:</span>
            <span className={`font-mono-tabular font-bold ${scaleTone(spaceWeather.radioBlackout.scale)}`}>
              R{spaceWeather.radioBlackout.scale} ({spaceWeather.radioBlackout.text})
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-slate-500 dark:text-slate-400">Solar Radiation:</span>
            <span className={`font-mono-tabular font-bold ${scaleTone(spaceWeather.solarRadiation.scale)}`}>
              S{spaceWeather.solarRadiation.scale} ({spaceWeather.solarRadiation.text})
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-slate-500 dark:text-slate-400">Geomagnetic:</span>
            <span className={`font-mono-tabular font-bold ${scaleTone(spaceWeather.geomagneticStorm.scale)}`}>
              G{spaceWeather.geomagneticStorm.scale} ({spaceWeather.geomagneticStorm.text})
            </span>
          </div>
          <a
            href={spaceWeather.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-medium text-cyan-600 dark:text-cyan-400 hover:underline whitespace-nowrap"
          >
            <span>NOAA SWPC</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </section>

      {/* FAA Airport Status Table */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Plane className="w-4 h-4 text-orange-400" />
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-200">
              FAA U.S. Airport Status & Closures
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setOnlyImpactedAirports((v) => !v)}
            className={`px-3 py-1 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              onlyImpactedAirports
                ? 'bg-orange-500/15 border-orange-500/40 text-orange-700 dark:text-orange-300'
                : 'bg-white dark:bg-[#0B111E] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            {onlyImpactedAirports ? 'Showing Impacted Only' : 'Filter Impacted Only'}
          </button>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B111E] overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[760px]">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4 font-semibold">Airport</th>
                <th className="py-3 px-4 font-semibold">Status</th>
                <th className="py-3 px-4 font-semibold">Avg Delay</th>
                <th className="py-3 px-4 font-semibold">Reason & FAA NAS Details</th>
                <th className="py-3 px-4 font-semibold text-right">Source</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/70 text-xs">
              {visibleAirports.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-500 dark:text-slate-400">
                    All monitored major U.S. airports are currently reporting normal FAA operations.
                  </td>
                </tr>
              ) : (
                visibleAirports.map((ap) => {
                  const st = AIRPORT_STATUS_STYLE[ap.status];
                  return (
                    <tr key={ap.code} className="hover:bg-slate-50/70 dark:hover:bg-slate-900/40">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <span className="font-mono-tabular font-bold text-slate-900 dark:text-white">
                            {ap.code}
                          </span>
                          <span className="text-slate-700 dark:text-slate-200 font-medium">
                            {ap.name}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {ap.city}, {ap.stateCode}
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className={`inline-flex px-2 py-0.5 rounded border text-[11px] font-semibold ${st.badge}`}>
                          {st.label}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono-tabular whitespace-nowrap text-slate-800 dark:text-slate-200">
                        {ap.status === 'unknown' ? '—' : ap.avgDelayMinutes > 0 ? `${ap.avgDelayMinutes} min` : '0 min'}
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-400">
                        <div className="font-medium text-slate-800 dark:text-slate-200">{ap.reason}</div>
                        <div className="text-[11px] mt-0.5">{ap.runwayNotes}</div>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <a
                          href={ap.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-medium text-cyan-600 dark:text-cyan-400 hover:underline"
                        >
                          <span>FAA NAS</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Active Verified U.S. Hazards */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <Flame className="w-4 h-4 text-rose-500" />
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-200">
            Active Verified U.S. Hazards (Weather, Wildfires, Seismic & Internet)
          </h2>
        </div>

        {!hydrated ? (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B111E] p-8 text-center text-xs text-slate-500 dark:text-slate-400">
            Loading live hazard streams from NOAA NWS, NASA EONET, USGS Earthquakes, and Georgia Tech IODA…
          </div>
        ) : incidents.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B111E] p-8 text-center text-xs text-slate-500 dark:text-slate-400">
            No active Severe/Extreme weather warnings, U.S. wildfires, significant earthquakes, or IODA internet alerts are currently reported.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {incidents.map((inc) => {
              const meta = CATEGORY_META[inc.category];
              return (
                <div
                  key={inc.id}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B111E] p-4 flex flex-col gap-2.5"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                      {inc.category === 'weather' ? (
                        <CloudLightning className="w-3.5 h-3.5 text-sky-400" />
                      ) : inc.category === 'fires' ? (
                        <Flame className="w-3.5 h-3.5 text-rose-500" />
                      ) : inc.category === 'internet' ? (
                        <Wifi className="w-3.5 h-3.5 text-cyan-400" />
                      ) : inc.category === 'airports' ? (
                        <Plane className="w-3.5 h-3.5 text-orange-400" />
                      ) : (
                        <Activity className="w-3.5 h-3.5 text-amber-500" />
                      )}
                      {meta.label} · {inc.stateCode}
                    </span>
                    <span className="font-mono-tabular text-[11px] text-slate-400">
                      {formatRelativeTime(inc.updatedAt)}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => onSelectIncident(inc)}
                    className="text-left cursor-pointer group"
                  >
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white group-hover:text-cyan-600 dark:group-hover:text-cyan-400 transition-colors">
                      {inc.title}
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 line-clamp-2">
                      {inc.summary}
                    </p>
                  </button>

                  <div className="mt-auto pt-2.5 border-t border-slate-200/80 dark:border-slate-800/80 flex items-center justify-between gap-2 text-xs">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {inc.location}
                    </span>
                    <a
                      href={inc.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-cyan-600 dark:text-cyan-400 hover:underline whitespace-nowrap shrink-0"
                    >
                      <span>{inc.source}</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Emergency Broadcasts (NOAA NWS / IPAWS) */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <Radio className="w-4 h-4 text-rose-500" />
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-200">
            Emergency Broadcast System (NOAA NWS / IPAWS Live Feed)
          </h2>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B111E] divide-y divide-slate-200/70 dark:divide-slate-800/70">
          {!hydrated ? (
            <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
              Syncing live NOAA NWS / IPAWS emergency broadcast stream…
            </div>
          ) : easBroadcasts.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
              No active Extreme or Severe NOAA NWS emergency broadcasts are currently active in the United States.
            </div>
          ) : (
            easBroadcasts.map((eas) => (
              <div key={eas.id} className="p-4 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono-tabular text-xs font-bold px-2 py-0.5 rounded bg-rose-500/15 text-rose-600 dark:text-rose-400">
                      {eas.eventCode}
                    </span>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      {eas.headline}
                    </h3>
                  </div>
                  <a
                    href={eas.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-medium text-cyan-600 dark:text-cyan-400 hover:underline whitespace-nowrap"
                  >
                    <span>{eas.originator}</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  {eas.instruction}
                </p>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                  <span>Area: {eas.areaDesc} ({eas.stateCode})</span>
                  <span>Channel: {eas.channel}</span>
                  <span className="font-mono-tabular">Issued {formatRelativeTime(eas.issuedAt)}</span>
                </div>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
};
