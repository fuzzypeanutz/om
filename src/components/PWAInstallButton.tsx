import React from 'react';
import { Check, MonitorDown } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { canInstall, isInstalled, installApp } = usePWAInstall();

  if (isInstalled) {
    return (
      <span className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border border-emerald-500/25 whitespace-nowrap shrink-0">
        <Check className="w-3.5 h-3.5" />
        Desktop App
      </span>
    );
  }

  if (!canInstall) return null;

  return (
    <button
      type="button"
      onClick={() => {
        installApp().catch(() => {});
      }}
      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-700 dark:text-cyan-300 border border-cyan-500/35 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
    >
      <MonitorDown className="w-3.5 h-3.5" />
      Install Windows App
    </button>
  );
};
