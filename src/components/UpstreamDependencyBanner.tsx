import React from 'react';
import { GitFork } from 'lucide-react';
import type { UpstreamDependencyAlert } from '../types/infrastructure';

interface UpstreamDependencyBannerProps {
  alerts: UpstreamDependencyAlert[];
}

export const UpstreamDependencyBanner: React.FC<UpstreamDependencyBannerProps> = ({ alerts }) => {
  if (alerts.length === 0) return null;

  return (
    <div
      data-testid="upstream-dependency-banner"
      className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-2.5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <GitFork className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
          <h2 className="text-xs font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300">
            Shared Upstream Dependency Flag ({alerts.length} cluster{alerts.length === 1 ? '' : 's'})
          </h2>
        </div>
        <span className="text-[11px] text-amber-700/90 dark:text-amber-300/80">
          Correlation check — verify backbone status before attributing cause
        </span>
      </div>

      <div className="divide-y divide-amber-500/20">
        {alerts.map((alert) => (
          <div key={alert.provider} className="pt-2 first:pt-0 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-xs">
            <div className="space-y-0.5">
              <div className="font-semibold text-slate-900 dark:text-white">
                Shared Provider: {alert.provider}
                {alert.backboneDisrupted ? ' (Backbone Reporting Active Disruption)' : ''}
              </div>
              <p className="text-slate-700 dark:text-slate-300">{alert.summary}</p>
            </div>
            <span className="font-mono-tabular text-[11px] font-semibold text-amber-800 dark:text-amber-300 whitespace-nowrap shrink-0">
              {alert.affectedServices.length} services affected
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};
