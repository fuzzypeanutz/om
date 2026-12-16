import React from 'react';
import {
  Bell,
  BellRing,
  Check,
  MapPin,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { US_STATES } from '../data/usStates';
import type {
  AlertHistoryEntry,
  AlertPreferences,
  IncidentCategory,
  Severity,
} from '../types/infrastructure';
import { ALL_CATEGORIES, CATEGORY_META, formatRelativeTime } from '../utils/monitoring';

interface AreaAlertsViewProps {
  preferences: AlertPreferences;
  onChangePreferences: React.Dispatch<React.SetStateAction<AlertPreferences>>;
  notificationPermission: NotificationPermission;
  onRequestPermission: () => Promise<NotificationPermission>;
  onTestAlert: () => void;
  alertHistory: AlertHistoryEntry[];
  onAcknowledgeAlert: (id: string) => void;
  onClearHistory: () => void;
}

export const AreaAlertsView: React.FC<AreaAlertsViewProps> = ({
  preferences,
  onChangePreferences,
  notificationPermission,
  onRequestPermission,
  onTestAlert,
  alertHistory,
  onAcknowledgeAlert,
  onClearHistory,
}) => {
  const toggleCategory = (cat: IncidentCategory) => {
    onChangePreferences((prev) => {
      const exists = prev.categories.includes(cat);
      return {
        ...prev,
        categories: exists
          ? prev.categories.filter((c) => c !== cat)
          : [...prev.categories, cat],
      };
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            Area Push Notifications & Custom Alert Rules
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Configure real-time Windows / browser push notifications for critical U.S. events in your state and ZIP radius
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onTestAlert}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 text-slate-950 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <BellRing className="w-3.5 h-3.5" />
            Send Test Area Alert
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Configuration Panel */}
        <div className="xl:col-span-7 space-y-5">
          {/* Desktop Push Permission */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B111E] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Bell className="w-4 h-4 text-cyan-500" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Windows / Browser Push Notifications
                </h2>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Permission status:{' '}
                <span className="font-semibold text-slate-800 dark:text-slate-200 capitalize">
                  {notificationPermission}
                </span>
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {notificationPermission !== 'granted' ? (
                <button
                  type="button"
                  onClick={() => {
                    onRequestPermission().catch(() => {});
                  }}
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-slate-900 dark:bg-white text-white dark:text-slate-950 hover:opacity-90 whitespace-nowrap cursor-pointer"
                >
                  Enable Push Alerts
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    onChangePreferences((p) => ({ ...p, pushEnabled: !p.pushEnabled }))
                  }
                  className={`px-3.5 py-2 rounded-xl text-xs font-semibold border whitespace-nowrap cursor-pointer ${
                    preferences.pushEnabled
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {preferences.pushEnabled ? 'Push Active' : 'Push Paused'}
                </button>
              )}

              <button
                type="button"
                onClick={() =>
                  onChangePreferences((p) => ({ ...p, soundEnabled: !p.soundEnabled }))
                }
                aria-label="Toggle alert sound chime"
                className="p-2 rounded-xl border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                {preferences.soundEnabled ? (
                  <Volume2 className="w-4 h-4 text-cyan-500" />
                ) : (
                  <VolumeX className="w-4 h-4 text-slate-400" />
                )}
              </button>
            </div>
          </div>

          {/* Geographic Area Settings */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B111E] p-5 space-y-4">
            <div className="flex items-center gap-2">
              <MapPin className="w-4 h-4 text-cyan-500" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Monitored U.S. Location & Threshold
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="pref-state" className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                  U.S. State
                </label>
                <select
                  id="pref-state"
                  value={preferences.stateCode}
                  onChange={(e) => {
                    const nextState = e.target.value;
                    onChangePreferences((p) => ({
                      ...p,
                      stateCode: nextState,
                      zipCode: nextState !== p.stateCode ? '' : p.zipCode,
                    }));
                  }}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-cyan-500"
                >
                  <option value="ALL">All 50 States + DC</option>
                  {US_STATES.map((st) => (
                    <option key={st.code} value={st.code}>
                      {st.name} ({st.code})
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="pref-zip" className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                  ZIP Code (Optional)
                </label>
                <input
                  id="pref-zip"
                  type="text"
                  maxLength={5}
                  value={preferences.zipCode}
                  onChange={(e) =>
                    onChangePreferences((p) => ({
                      ...p,
                      zipCode: e.target.value.replace(/\D/g, '').slice(0, 5),
                    }))
                  }
                  placeholder="e.g. 94105"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs font-mono-tabular text-slate-900 dark:text-slate-100 focus:outline-none focus:border-cyan-500"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="pref-severity" className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                  Minimum Severity
                </label>
                <select
                  id="pref-severity"
                  value={preferences.minSeverity}
                  onChange={(e) =>
                    onChangePreferences((p) => ({
                      ...p,
                      minSeverity: e.target.value as Severity,
                    }))
                  }
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-cyan-500"
                >
                  <option value="critical">Critical Only</option>
                  <option value="high">High & Critical</option>
                  <option value="elevated">Elevated & Above</option>
                  <option value="advisory">All Advisories</option>
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="pref-radius" className="font-medium text-slate-600 dark:text-slate-300">
                  Alert Radius
                </label>
                <span className="font-mono-tabular font-semibold text-cyan-600 dark:text-cyan-400">
                  {preferences.radiusMiles} miles
                </span>
              </div>
              <input
                id="pref-radius"
                type="range"
                min={15}
                max={250}
                step={5}
                value={preferences.radiusMiles}
                onChange={(e) =>
                  onChangePreferences((p) => ({ ...p, radiusMiles: Number(e.target.value) }))
                }
                className="w-full accent-cyan-500 cursor-pointer"
              />
            </div>

            {/* Quiet Hours */}
            <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={preferences.quietHoursEnabled}
                  onChange={(e) =>
                    onChangePreferences((p) => ({ ...p, quietHoursEnabled: e.target.checked }))
                  }
                  className="rounded accent-cyan-500"
                />
                Quiet Hours (Critical EAS/life-safety alerts still break through)
              </label>

              {preferences.quietHoursEnabled && (
                <div className="flex items-center gap-2 text-xs">
                  <input
                    type="time"
                    aria-label="Quiet hours start"
                    value={preferences.quietStart}
                    onChange={(e) =>
                      onChangePreferences((p) => ({ ...p, quietStart: e.target.value }))
                    }
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 py-1 font-mono-tabular text-slate-900 dark:text-slate-100"
                  />
                  <span className="text-slate-400">to</span>
                  <input
                    type="time"
                    aria-label="Quiet hours end"
                    value={preferences.quietEnd}
                    onChange={(e) =>
                      onChangePreferences((p) => ({ ...p, quietEnd: e.target.value }))
                    }
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 py-1 font-mono-tabular text-slate-900 dark:text-slate-100"
                  />
                </div>
              )}
            </div>
          </div>

          {/* Monitored Categories */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B111E] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Subscribed Incident Categories ({preferences.categories.length}/{ALL_CATEGORIES.length})
              </h2>
              <button
                type="button"
                onClick={() =>
                  onChangePreferences((p) => ({
                    ...p,
                    categories:
                      p.categories.length === ALL_CATEGORIES.length ? ['eas', 'weather', 'fires'] : ALL_CATEGORIES,
                  }))
                }
                className="text-xs font-medium text-cyan-600 dark:text-cyan-400 hover:underline cursor-pointer"
              >
                {preferences.categories.length === ALL_CATEGORIES.length ? 'Essentials Only' : 'Select All'}
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {ALL_CATEGORIES.map((cat) => {
                const active = preferences.categories.includes(cat);
                const meta = CATEGORY_META[cat];
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => toggleCategory(cat)}
                    className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-medium transition-colors text-left cursor-pointer ${
                      active
                        ? 'bg-cyan-500/12 border-cyan-500/40 text-slate-900 dark:text-white'
                        : 'border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: meta.colorHex, opacity: active ? 1 : 0.35 }}
                    />
                    <span className="truncate">{meta.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Alert Delivery Log */}
        <div className="xl:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B111E] overflow-hidden flex flex-col max-h-[680px]">
          <div className="px-4 py-3 border-b border-slate-200/80 dark:border-slate-800/80 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Delivered Alert History
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {alertHistory.length} local notifications logged
              </p>
            </div>
            {alertHistory.length > 0 && (
              <button
                type="button"
                onClick={onClearHistory}
                className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-rose-500 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear
              </button>
            )}
          </div>

          <div className="overflow-y-auto divide-y divide-slate-200/70 dark:divide-slate-800/70">
            {alertHistory.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                No area alerts triggered yet. Click &ldquo;Send Test Area Alert&rdquo; to verify desktop notification delivery.
              </div>
            ) : (
              alertHistory.map((item) => (
                <div key={item.id} className="p-4 space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-rose-500">
                        {item.severity} · {item.stateCode}
                      </span>
                      <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
                        {item.title}
                      </h3>
                    </div>
                    <span className="font-mono-tabular text-[11px] text-slate-400 shrink-0">
                      {formatRelativeTime(item.timestamp)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400">{item.summary}</p>
                  <div className="flex items-center justify-between pt-1">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      {item.location}
                    </span>
                    {!item.acknowledged ? (
                      <button
                        type="button"
                        onClick={() => onAcknowledgeAlert(item.id)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-cyan-600 dark:text-cyan-400 hover:underline cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" /> Acknowledge
                      </button>
                    ) : (
                      <span className="text-[11px] text-emerald-500 font-medium">Acknowledged</span>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
