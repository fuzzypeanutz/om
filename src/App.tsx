import React, { useEffect, useState } from 'react';
import {
  Activity,
  Bell,
  Eye,
  Lock,
  Map,
  Moon,
  Newspaper,
  Plane,
  RefreshCw,
  Search,
  Sun,
  Wifi,
  X,
  Zap,
} from 'lucide-react';
import { AreaAlertsView } from './components/AreaAlertsView';
import { AviationHazardsView } from './components/AviationHazardsView';
import { ExportForXModal } from './components/ExportForXModal';
import { IncidentDetailDrawer } from './components/IncidentDetailDrawer';
import { InfrastructureView } from './components/InfrastructureView';
import { NewsroomDeskView } from './components/NewsroomDeskView';
import { OutageMonitorView } from './components/OutageMonitorView';
import { OverviewView } from './components/OverviewView';
import { PWAInstallButton } from './components/PWAInstallButton';
import { UsIspsView } from './components/UsIspsView';
import { useIspOutages } from './hooks/useIspOutages';
import { useLiveMonitoring } from './hooks/useLiveMonitoring';
import type {
  ActiveView,
  IncidentCategory,
  NewsroomIncident,
  Severity,
  USIncident,
} from './types/infrastructure';
import { getPublicPath, isReporterAdminRoute } from './utils/accessMode';
import { ALL_CATEGORIES } from './utils/monitoring';

const THEME_STORAGE_KEY = 'gridpulse_us_theme_v1';

function getNavItems(
  isAdminRoute: boolean
): { id: ActiveView; label: string; shortLabel: string; icon: React.ReactNode }[] {
  return [
    { id: 'overview', label: 'Command Map', shortLabel: 'Map', icon: <Map className="w-4 h-4" /> },
    {
      id: 'newsroom',
      label: isAdminRoute ? 'Reporter Desk' : 'Incident Log',
      shortLabel: isAdminRoute ? 'Desk' : 'Log',
      icon: <Newspaper className="w-4 h-4" />,
    },
    { id: 'outages', label: 'Outage Monitor', shortLabel: 'Outages', icon: <Activity className="w-4 h-4" /> },
    { id: 'isps', label: 'U.S. ISPs', shortLabel: 'ISPs', icon: <Wifi className="w-4 h-4" /> },
    { id: 'infrastructure', label: 'Power & Water', shortLabel: 'Grids', icon: <Zap className="w-4 h-4" /> },
    { id: 'aviation-hazards', label: 'Aviation & Hazards', shortLabel: 'Hazards', icon: <Plane className="w-4 h-4" /> },
    { id: 'alerts', label: 'Area Alerts', shortLabel: 'Alerts', icon: <Bell className="w-4 h-4" /> },
  ];
}

function readIsAdminFromWindow(): boolean {
  if (typeof window === 'undefined') return false;
  return isReporterAdminRoute(window.location.pathname, window.location.hash);
}

export default function App() {
  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(readIsAdminFromWindow);

  useEffect(() => {
    const syncRoute = () => setIsAdminRoute(readIsAdminFromWindow());
    window.addEventListener('popstate', syncRoute);
    window.addEventListener('hashchange', syncRoute);
    return () => {
      window.removeEventListener('popstate', syncRoute);
      window.removeEventListener('hashchange', syncRoute);
    };
  }, []);

  const readOnly = !isAdminRoute;

  const {
    snapshot,
    rawSnapshot,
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
  } = useLiveMonitoring({ reporterMode: isAdminRoute });

  const { ispSnapshot, ispHydrated, ispError, refreshIsps } = useIspOutages();

  const [activeView, setActiveView] = useState<ActiveView>(() =>
    readIsAdminFromWindow() ? 'newsroom' : 'overview'
  );
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      return saved ? saved === 'dark' : true;
    } catch {
      return true;
    }
  });
  const [selectedState, setSelectedState] = useState<string | null>(null);
  const [selectedIncident, setSelectedIncident] = useState<USIncident | null>(null);
  const [exportModalState, setExportModalState] = useState<{
    incident: NewsroomIncident;
    mode: 'post' | 'thread';
  } | null>(null);
  const [activeLayers, setActiveLayers] = useState<IncidentCategory[]>(ALL_CATEGORIES);
  const [severityFilter, setSeverityFilter] = useState<Severity | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    if (readOnly) {
      setExportModalState(null);
    }
  }, [readOnly]);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(THEME_STORAGE_KEY, darkMode ? 'dark' : 'light');
    } catch {
      // ignore storage failure
    }
  }, [darkMode]);

  const handleToggleLayer = (cat: IncidentCategory) => {
    setActiveLayers((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]
    );
  };

  const handleResetLayers = () => {
    setActiveLayers(ALL_CATEGORIES);
    setSeverityFilter('all');
  };

  const handleExitAdminToPublic = () => {
    window.history.pushState({}, '', getPublicPath());
    setIsAdminRoute(false);
    setExportModalState(null);
    setActiveView('overview');
  };

  const navItems = getNavItems(isAdminRoute);
  const unreadAlerts = alertHistory.filter((a) => !a.acknowledged).length;
  const activeDeskCount = snapshot.newsroomIncidents.filter(
    (i) => i.verificationStatus !== 'resolved'
  ).length;
  const ispFlaggedCount =
    ispSnapshot.pinnedIsps.filter((isp) => isp.status !== 'Operational').length +
    ispSnapshot.regionalAlerts.length;

  return (
    <div className="min-h-screen bg-slate-100 dark:bg-[#070B14] text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 h-15 border-b border-slate-200 dark:border-slate-800/90 bg-white/90 dark:bg-[#0B111E]/92 backdrop-blur-md px-4 lg:px-6 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-cyan-400 to-sky-600 flex items-center justify-center shadow-sm shadow-cyan-500/20 shrink-0">
            <Activity className="w-4 h-4 text-slate-950 stroke-[2.5]" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-display font-bold text-base tracking-tight text-slate-900 dark:text-white truncate">
                GridPulse US
              </span>
              <span className="hidden sm:inline-flex items-center gap-1.5 text-[11px] font-mono-tabular font-medium text-cyan-600 dark:text-cyan-400">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    connected ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'
                  }`}
                />
                {connected ? 'LIVE' : 'SYNC'}
              </span>
              {isAdminRoute && (
                <span
                  data-testid="reporter-mode-badge"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-amber-500/40 bg-amber-500/15 text-[10px] font-mono-tabular font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300"
                >
                  <Lock className="w-2.5 h-2.5" />
                  Reporter Admin · Local-Only
                </span>
              )}
            </div>
            <p className="hidden md:block text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {isAdminRoute
                ? 'Local-Only Reporter Desk — Triage, Raw Snapshot Inspector & X Publishing Tools'
                : 'Verified U.S. Critical Infrastructure & Official Outage Monitor'}
            </p>
          </div>
        </div>

        {/* Center / Right Controls */}
        <div className="flex items-center gap-2">
          {isAdminRoute && (
            <button
              type="button"
              onClick={handleExitAdminToPublic}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-cyan-500/50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5 text-cyan-500" />
              <span className="hidden sm:inline">Public View</span>
            </button>
          )}

          <div className="relative hidden sm:block">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search U.S. incidents, filings, feeds..."
              aria-label="Search United States incidents"
              className="pl-8 pr-3 py-1.5 w-48 md:w-64 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/80 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-cyan-500"
            />
          </div>

          <PWAInstallButton />

          <button
            type="button"
            onClick={() => {
              Promise.all([manualRefresh(), refreshIsps()]).catch(() => {});
            }}
            aria-label="Refresh live U.S. feeds"
            title="Refresh live feeds"
            className="p-2 rounded-xl border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin text-cyan-500' : ''}`} />
          </button>

          <button
            type="button"
            onClick={() => setDarkMode((d) => !d)}
            aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            className="p-2 rounded-xl border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            {darkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-slate-700" />}
          </button>
        </div>
      </header>

      {/* Main Layout */}
      <div className="flex-1 flex min-h-0">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:flex w-56 shrink-0 flex-col border-r border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B111E] p-3 justify-between">
          <nav className="space-y-1" aria-label="Primary navigation">
            {navItems.map((item) => {
              const isActive = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveView(item.id)}
                  className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    isActive
                      ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border border-cyan-500/35'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-900 border border-transparent'
                  }`}
                >
                  <span className="inline-flex items-center gap-2.5">
                    {item.icon}
                    <span>{item.label}</span>
                  </span>
                  {item.id === 'newsroom' && activeDeskCount > 0 && (
                    <span className="font-mono-tabular text-[10px] font-bold text-amber-600 dark:text-amber-400">
                      {activeDeskCount}
                    </span>
                  )}
                  {item.id === 'isps' && ispFlaggedCount > 0 && (
                    <span className="font-mono-tabular text-[10px] font-bold text-yellow-600 dark:text-yellow-300">
                      {ispFlaggedCount}
                    </span>
                  )}
                  {item.id === 'alerts' && unreadAlerts > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full text-[10px] font-mono-tabular bg-rose-500 text-white">
                      {unreadAlerts}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Compact Area Monitor Card */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3 space-y-1.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              My Alert Area
            </div>
            <div className="text-xs font-semibold text-slate-900 dark:text-white">
              {preferences.stateCode === 'ALL'
                ? 'Nationwide (U.S.)'
                : `${preferences.stateCode}${preferences.zipCode ? ` · ${preferences.zipCode}` : ''}`}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              {preferences.radiusMiles} mi · Min: {preferences.minSeverity}
            </div>
            <button
              type="button"
              onClick={() => setActiveView('alerts')}
              className="text-[11px] font-semibold text-cyan-600 dark:text-cyan-400 hover:underline cursor-pointer"
            >
              Configure alerts
            </button>
          </div>
        </aside>

        {/* Main Content Viewport */}
        <main className="flex-1 min-w-0 p-4 lg:p-6 pb-20 lg:pb-8 max-w-[1640px] mx-auto w-full flex flex-col">
          <div className="flex-1">
          {activeView === 'overview' && (
            <OverviewView
              snapshot={snapshot}
              selectedState={selectedState}
              onSelectState={setSelectedState}
              selectedIncident={selectedIncident}
              onSelectIncident={setSelectedIncident}
              activeLayers={activeLayers}
              onToggleLayer={handleToggleLayer}
              onResetLayers={handleResetLayers}
              severityFilter={severityFilter}
              onSeverityChange={setSeverityFilter}
              searchQuery={searchQuery}
              onNavigate={setActiveView}
              darkMode={darkMode}
              readOnly={readOnly}
            />
          )}

          {activeView === 'newsroom' && (
            <NewsroomDeskView
              newsroomIncidents={snapshot.newsroomIncidents}
              wordingDiffs={snapshot.wordingDiffs}
              secFilings={snapshot.secFilings}
              upstreamAlerts={snapshot.upstreamAlerts}
              services={snapshot.services}
              hydrated={snapshot.hydrated}
              globalSearch={searchQuery}
              readOnly={readOnly}
              rawSnapshot={isAdminRoute ? rawSnapshot : undefined}
              localEditsCount={isAdminRoute ? localEditsCount : 0}
              onResetLocalEdits={isAdminRoute ? resetLocalOverlay : undefined}
              onLogSpike={isAdminRoute ? logSpikeAlert : undefined}
              onUpdateIncident={isAdminRoute ? updateNewsroomIncident : undefined}
              onLogSecFiling={isAdminRoute ? logSecFilingToDesk : undefined}
              onAddCustomFeed={isAdminRoute ? addCustomFeed : undefined}
              onExportForX={
                isAdminRoute
                  ? (inc) => setExportModalState({ incident: inc, mode: 'post' })
                  : undefined
              }
              onGenerateThreadUpdate={
                isAdminRoute
                  ? (inc) => setExportModalState({ incident: inc, mode: 'thread' })
                  : undefined
              }
            />
          )}

          {activeView === 'outages' && (
            <OutageMonitorView
              services={snapshot.services}
              upstreamAlerts={snapshot.upstreamAlerts}
              newsroomIncidents={snapshot.newsroomIncidents}
              hydrated={snapshot.hydrated}
              globalSearch={searchQuery}
              readOnly={readOnly}
              onLogSpike={isAdminRoute ? logSpikeAlert : undefined}
              onRemoveCustomFeed={isAdminRoute ? removeCustomFeed : undefined}
              onExportForX={
                isAdminRoute
                  ? (inc) => setExportModalState({ incident: inc, mode: 'post' })
                  : undefined
              }
              onOpenNewsroom={() => setActiveView('newsroom')}
            />
          )}

          {activeView === 'isps' && (
            <UsIspsView
              snapshot={ispSnapshot}
              hydrated={ispHydrated}
              error={ispError}
              globalSearch={searchQuery}
            />
          )}

          {activeView === 'infrastructure' && (
            <InfrastructureView
              powerGrids={snapshot.powerGrids}
              waterGauges={snapshot.waterGauges}
              hydrated={snapshot.hydrated}
            />
          )}

          {activeView === 'aviation-hazards' && (
            <AviationHazardsView
              airports={snapshot.airports}
              incidents={snapshot.incidents}
              easBroadcasts={snapshot.easBroadcasts}
              spaceWeather={snapshot.spaceWeather}
              hydrated={snapshot.hydrated}
              onSelectIncident={setSelectedIncident}
            />
          )}

          {activeView === 'alerts' && (
            <AreaAlertsView
              preferences={preferences}
              onChangePreferences={setPreferences}
              notificationPermission={notificationPermission}
              onRequestPermission={requestPushPermission}
              onTestAlert={triggerTestAreaAlert}
              alertHistory={alertHistory}
              onAcknowledgeAlert={acknowledgeAlert}
              onClearHistory={clearAlertHistory}
            />
          )}
          </div>

          {readOnly && (
            <footer
              data-testid="public-footer"
              className="mt-10 pt-4 border-t border-slate-200/80 dark:border-slate-800/80 flex items-center justify-center text-xs text-slate-500 dark:text-slate-400"
            >
              <span>
                Follow me on X:{' '}
                <a
                  href="https://x.com/fuzzypeanutz"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-cyan-600 dark:text-cyan-400 hover:text-cyan-500 dark:hover:text-cyan-300 hover:underline transition-colors"
                >
                  @fuzzypeanutz
                </a>
              </span>
            </footer>
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#0B111E]/95 backdrop-blur-md grid grid-cols-7 px-1 py-1.5"
      >
        {navItems.map((item) => {
          const isActive = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveView(item.id)}
              className={`flex flex-col items-center justify-center gap-0.5 py-1 rounded-lg text-[10px] font-semibold cursor-pointer ${
                isActive
                  ? 'text-cyan-600 dark:text-cyan-400'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {item.icon}
              <span>{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>

      {/* Area Alert Toast Banner */}
      {toastAlert && (
        <div
          role="alert"
          className="fixed bottom-16 lg:bottom-5 right-4 z-40 max-w-sm rounded-2xl border border-rose-500/45 bg-white dark:bg-[#0F172A] shadow-2xl p-4 space-y-1.5"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-rose-500">
                Area Alert · {toastAlert.severity}
              </span>
              <h3 className="text-xs font-bold text-slate-900 dark:text-white">
                {toastAlert.title}
              </h3>
            </div>
            <button
              type="button"
              onClick={dismissToast}
              aria-label="Dismiss alert toast"
              className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300">{toastAlert.summary}</p>
          <div className="flex items-center justify-between pt-1">
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              {toastAlert.location}
            </span>
            <button
              type="button"
              onClick={() => acknowledgeAlert(toastAlert.id)}
              className="text-xs font-semibold text-cyan-600 dark:text-cyan-400 hover:underline cursor-pointer"
            >
              Acknowledge
            </button>
          </div>
        </div>
      )}

      {/* Incident Detail Slide-Over (X export button strictly omitted in public read-only mode) */}
      <IncidentDetailDrawer
        incident={selectedIncident}
        onClose={() => setSelectedIncident(null)}
        onExportForX={
          isAdminRoute
            ? (inc) => setExportModalState({ incident: inc, mode: 'post' })
            : undefined
        }
      />

      {/* Reporter-Only Export for X / Generate Thread Update Modal (/admin only) */}
      {isAdminRoute && (
        <ExportForXModal
          incident={exportModalState?.incident ?? null}
          initialMode={exportModalState?.mode ?? 'post'}
          onClose={() => setExportModalState(null)}
        />
      )}
    </div>
  );
}
