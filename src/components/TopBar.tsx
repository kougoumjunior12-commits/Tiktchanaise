import { useState } from 'react';
import { Shield } from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';
import type { ViewTab } from '../types';

interface TopBarProps {
  activeTab: ViewTab;
  onSelectTab: (tab: ViewTab) => void;
  onLaunchDailyLesson: () => void;
  jourSecurite: number;
}

const NAV_ITEMS: { id: ViewTab; label: string }[] = [
  { id: 'dialogue', label: 'Dialogue' },
  { id: 'cyber', label: 'Professeur IA' },
  { id: 'code', label: 'Code & Projets' },
  { id: 'hardware', label: 'Pont Matériel' },
  { id: 'directeur', label: 'Administration' },
];

export function TopBar({
  activeTab,
  onSelectTab,
  onLaunchDailyLesson,
  jourSecurite,
}: TopBarProps) {
  const [imgError, setImgError] = useState(false);

  return (
    <header className="h-16 px-3 sm:px-6 bg-[#0E131D] border-b border-slate-800/90 flex items-center justify-between gap-3 sm:gap-6 lg:gap-8 shrink-0">
      {/* Zone 1: Single-line Brand Wordmark */}
      <button
        type="button"
        onClick={() => onSelectTab('dialogue')}
        className="flex items-center gap-3 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 rounded-md"
      >
        <div className="w-8 h-8 rounded-md overflow-hidden border border-slate-700/80 bg-[#151D2B] flex items-center justify-center shrink-0">
          {!imgError ? (
            <img
              src="/src/assets/images/yama_emblem_1795382336260.jpg"
              alt="Emblème YAMA"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
              onError={() => setImgError(true)}
            />
          ) : (
            <Shield className="w-4 h-4 text-amber-400" aria-hidden="true" />
          )}
        </div>
        <div className="flex items-baseline gap-2">
          <span className="font-display text-xl font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0">
            YAMA
          </span>
          <span className="hidden sm:inline text-xs font-medium text-amber-400 whitespace-nowrap">
            Professeur IA
          </span>
        </div>
      </button>

      {/* Zone 2: Concise single-line navigation links */}
      <nav
        aria-label="Navigation principale"
        className="hidden md:flex items-center gap-6"
      >
        {NAV_ITEMS.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`relative py-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 rounded-sm ${
                isActive
                  ? 'text-amber-400'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              {item.label}
              {isActive && (
                <span className="absolute inset-x-0 -bottom-[17px] h-[2px] bg-amber-500" />
              )}
            </button>
          );
        })}
      </nav>

      {/* Zone 3: Install App & Primary action */}
      <div className="flex items-center gap-2 sm:gap-3 shrink-0">
        <PWAInstallButton />
        <button
          type="button"
          onClick={onLaunchDailyLesson}
          className="px-3 sm:px-4 py-2 bg-amber-500 hover:bg-amber-400 active:bg-amber-600 text-[#0B0F17] text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
        >
          Mes cours · J{jourSecurite}
        </button>
      </div>
    </header>
  );
}
