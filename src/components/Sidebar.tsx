import { Volume2, VolumeX, Square, Brain, ShieldCheck, Database, Code2, TrendingUp, Landmark } from 'lucide-react';
import type { ChatMode, SecurityLevel } from '../types';
import type { VoiceEngine } from '../utils/voice';

interface SidebarProps {
  jourSecurite: number;
  niveau: SecurityLevel;
  leconsValidees: number[];
  autoSpeak: boolean;
  onToggleAutoSpeak: () => void;
  voiceEngine: VoiceEngine;
  onChangeVoiceEngine: (engine: VoiceEngine) => void;
  speechRate: number;
  onChangeSpeechRate: (rate: number) => void;
  activeVoiceName: string | null;
  isSpeaking: boolean;
  onStopSpeaking: () => void;
  onQuickPrompt: (prompt: string, mode: ChatMode) => void;
}

export function Sidebar({
  jourSecurite,
  niveau,
  leconsValidees,
  autoSpeak,
  onToggleAutoSpeak,
  voiceEngine,
  onChangeVoiceEngine,
  speechRate,
  onChangeSpeechRate,
  activeVoiceName,
  isSpeaking,
  onStopSpeaking,
  onQuickPrompt,
}: SidebarProps) {
  const progressPercent = Math.min(100, Math.round((leconsValidees.length / 60) * 100));

  const quickCommands: { label: string; prompt: string; mode: ChatMode; icon: typeof Brain }[] = [
    {
      label: 'Cours IA & LLM',
      prompt: 'Professeur YAMA, explique-moi simplement comment fonctionne l’apprentissage supervisé en Intelligence Artificielle avec un exemple et un exercice.',
      mode: 'professeur',
      icon: Brain,
    },
    {
      label: 'Cours Big Data',
      prompt: 'Professeur YAMA, donne-moi une leçon structurée sur les architectures Big Data (Data Lake, pipelines et qualité des données).',
      mode: 'professeur',
      icon: Database,
    },
    {
      label: 'Leçon Cybersécurité',
      prompt: `Professeur YAMA, donne-moi la leçon de cybersécurité défensive du Jour ${jourSecurite} (Niveau ${niveau}) avec un exemple concret et un mini-test pratique.`,
      mode: 'cyber',
      icon: ShieldCheck,
    },
    {
      label: 'Programmation Python',
      prompt: 'Professeur YAMA, propose-moi un exercice progressif en Python avec explication de la solution.',
      mode: 'code',
      icon: Code2,
    },
    {
      label: 'Marchés Financiers',
      prompt: 'Professeur YAMA, explique-moi les principes de liquidité, volatilité et gestion du risque sur les marchés financiers.',
      mode: 'strategie',
      icon: TrendingUp,
    },
    {
      label: 'Économie & Investissement',
      prompt: 'Professeur YAMA, comment les taux directeurs et l’inflation influencent-ils les décisions d’investissement à long terme ?',
      mode: 'strategie',
      icon: Landmark,
    },
  ];

  return (
    <aside className="hidden lg:flex flex-col w-[280px] shrink-0 bg-[#0E131D] border-r border-slate-800/90 p-5 gap-6 overflow-y-auto">
      {/* Progression Pédagogique */}
      <section className="flex flex-col gap-3 pb-5 border-b border-slate-800/80">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-slate-400">YAMA · Professeur IA</span>
          <span className="text-xs font-mono tabular-nums text-amber-400">
            Jour {jourSecurite}
          </span>
        </div>

        <div className="flex items-baseline justify-between">
          <h2 className="font-display text-base font-semibold text-slate-100">
            Parcours Pédagogique
          </h2>
          <span className="text-xs font-mono tabular-nums text-slate-400">
            {progressPercent}%
          </span>
        </div>

        <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
          <div
            className="h-full bg-amber-500 transition-all duration-300"
            style={{ width: `${Math.max(4, progressPercent)}%` }}
          />
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-400 tabular-nums">
          <span>Niveau {niveau}</span>
          <span aria-hidden="true">·</span>
          <span>{leconsValidees.length} validées</span>
        </div>
      </section>

      {/* Commandes Rapides */}
      <section className="flex flex-col gap-2 pb-5 border-b border-slate-800/80">
        <h3 className="text-xs font-semibold text-slate-400 tracking-wide mb-1">
          Cours rapides (Professeur IA)
        </h3>
        {quickCommands.map((cmd) => {
          const Icon = cmd.icon;
          return (
            <button
              key={cmd.label}
              type="button"
              onClick={() => onQuickPrompt(cmd.prompt, cmd.mode)}
              className="w-full flex items-center gap-3 px-3 py-2.5 text-left text-sm text-slate-200 bg-[#131A26] hover:bg-[#192233] border border-slate-800/90 hover:border-slate-700 rounded-lg transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
            >
              <Icon className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
              <span className="truncate">{cmd.label}</span>
            </button>
          );
        })}
      </section>

      {/* Paramètres Audio & Voix de YAMA */}
      <section className="flex flex-col gap-3">
        <h3 className="text-xs font-semibold text-slate-400 tracking-wide">
          Voix de YAMA
        </h3>

        <button
          type="button"
          onClick={onToggleAutoSpeak}
          className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg border text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
            autoSpeak
              ? 'bg-amber-500/10 border-amber-500/40 text-amber-300'
              : 'bg-[#131A26] border-slate-800 text-slate-400 hover:text-slate-200'
          }`}
        >
          <span className="flex items-center gap-2.5 whitespace-nowrap">
            {autoSpeak ? (
              <Volume2 className="w-4 h-4 text-amber-400 shrink-0" />
            ) : (
              <VolumeX className="w-4 h-4 text-slate-500 shrink-0" />
            )}
            Lecture automatique
          </span>
          <span className="text-xs font-mono">
            {autoSpeak ? 'Active' : 'Coupée'}
          </span>
        </button>

        <div className="grid grid-cols-2 gap-1 p-1 bg-[#131A26] border border-slate-800 rounded-lg">
          <button
            type="button"
            onClick={() => onChangeVoiceEngine('browser')}
            className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              voiceEngine === 'browser'
                ? 'bg-slate-800 text-amber-400'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Voix Locale
          </button>
          <button
            type="button"
            onClick={() => onChangeVoiceEngine('gemini')}
            className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              voiceEngine === 'gemini'
                ? 'bg-slate-800 text-amber-400'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Voix Studio
          </button>
        </div>

        {/* Vitesse de lecture */}
        <div className="p-3 rounded-lg bg-[#131A26] border border-slate-800 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <label htmlFor="sidebar-speech-rate" className="text-slate-400">
              Vitesse de lecture
            </label>
            <span className="font-mono tabular-nums text-amber-400">
              {speechRate.toFixed(2)}x
            </span>
          </div>
          <input
            id="sidebar-speech-rate"
            type="range"
            min={0.75}
            max={1.35}
            step={0.05}
            value={speechRate}
            onChange={(e) => onChangeSpeechRate(parseFloat(e.target.value))}
            className="w-full accent-amber-500 cursor-pointer"
          />
          {voiceEngine === 'browser' && activeVoiceName && (
            <p className="text-[11px] text-slate-500 truncate" title={activeVoiceName}>
              Voix : {activeVoiceName}
            </p>
          )}
        </div>

        {isSpeaking && (
          <button
            type="button"
            onClick={onStopSpeaking}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-red-500/15 border border-red-500/40 text-red-300 hover:bg-red-500/25 text-xs font-semibold transition-colors"
          >
            <Square className="w-3.5 h-3.5 fill-current" />
            Arrêter la voix
          </button>
        )}
      </section>
    </aside>
  );
}
