import { useEffect, useState } from 'react';
import {
  TrendingUp,
  Globe2,
  ClipboardCheck,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import { apiRequest } from '../lib/apiRequest';
import type { MarketTrend, StrategyDashboardState, YamaMemoryState } from '../types';

interface StrategyDashboardPanelProps {
  dashboard?: StrategyDashboardState;
  onStrategySaved: (newState: YamaMemoryState) => void;
  onAskYamaStrategy: (prompt: string) => void;
}

const VALID_TRENDS: MarketTrend[] = ['neutre', 'haussier', 'baissier'];

const TREND_OPTIONS: { value: MarketTrend; label: string }[] = [
  { value: 'neutre', label: 'Neutre / En attente' },
  { value: 'haussier', label: 'Haussier (Signal fort)' },
  { value: 'baissier', label: 'Baissier (Prudence)' },
];

const TREND_BADGE: Record<MarketTrend, { text: string; cls: string }> = {
  neutre: {
    text: 'Neutre / En attente',
    cls: 'text-slate-300 bg-slate-800/80 border-slate-700/80',
  },
  haussier: {
    text: 'Haussier (Signal fort)',
    cls: 'text-emerald-300 bg-emerald-500/10 border-emerald-500/40',
  },
  baissier: {
    text: 'Baissier (Prudence)',
    cls: 'text-amber-300 bg-amber-500/10 border-amber-500/40',
  },
};

function readLocalTrend(key: string, fallback: MarketTrend): MarketTrend {
  try {
    const val = window.localStorage.getItem(key);
    if (val && VALID_TRENDS.includes(val as MarketTrend)) {
      return val as MarketTrend;
    }
  } catch {
    // ignore storage errors
  }
  return fallback;
}

function readLocalNotes(fallback: string): string {
  try {
    const val = window.localStorage.getItem('notesRoi');
    if (typeof val === 'string') return val;
  } catch {
    // ignore storage errors
  }
  return fallback;
}

function syncLocalStorage(tendanceGolfe: MarketTrend, tendanceHk: MarketTrend, notesRoi: string) {
  try {
    window.localStorage.setItem('tendanceGolfe', tendanceGolfe);
    window.localStorage.setItem('tendanceHk', tendanceHk);
    window.localStorage.setItem('notesRoi', notesRoi);
  } catch {
    // ignore storage errors
  }
}

export function StrategyDashboardPanel({
  dashboard,
  onStrategySaved,
  onAskYamaStrategy,
}: StrategyDashboardPanelProps) {
  const [tendanceGolfe, setTendanceGolfe] = useState<MarketTrend>(() =>
    dashboard?.tendanceGolfe ?? readLocalTrend('tendanceGolfe', 'neutre')
  );
  const [tendanceHk, setTendanceHk] = useState<MarketTrend>(() =>
    dashboard?.tendanceHk ?? readLocalTrend('tendanceHk', 'neutre')
  );
  const [notesRoi, setNotesRoi] = useState<string>(() =>
    dashboard?.notesRoi ?? readLocalNotes('')
  );
  const [updatedAt, setUpdatedAt] = useState<string | null>(dashboard?.updatedAt ?? null);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!dashboard) return;
    setTendanceGolfe(dashboard.tendanceGolfe);
    setTendanceHk(dashboard.tendanceHk);
    setNotesRoi(dashboard.notesRoi);
    setUpdatedAt(dashboard.updatedAt);
    syncLocalStorage(dashboard.tendanceGolfe, dashboard.tendanceHk, dashboard.notesRoi);
  }, [dashboard]);

  const persistDashboard = async (
    nextGolfe: MarketTrend,
    nextHk: MarketTrend,
    nextNotes: string,
    showConfirmation: boolean
  ) => {
    syncLocalStorage(nextGolfe, nextHk, nextNotes);
    setSaving(true);
    setErrorMsg(null);
    try {
      const data = await apiRequest<{
        success: boolean;
        dashboard: StrategyDashboardState;
        state: YamaMemoryState;
      }>('/api/strategy/dashboard', {
        method: 'PUT',
        body: JSON.stringify({
          tendanceGolfe: nextGolfe,
          tendanceHk: nextHk,
          notesRoi: nextNotes,
        }),
      });
      setUpdatedAt(data.dashboard.updatedAt);
      onStrategySaved(data.state);
      if (showConfirmation) {
        setSavedNotice(true);
        window.setTimeout(() => setSavedNotice(false), 3000);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde.');
    } finally {
      setSaving(false);
    }
  };

  const handleGolfeChange = (val: MarketTrend) => {
    setTendanceGolfe(val);
    void persistDashboard(val, tendanceHk, notesRoi, true);
  };

  const handleHkChange = (val: MarketTrend) => {
    setTendanceHk(val);
    void persistDashboard(tendanceGolfe, val, notesRoi, true);
  };

  const handleSaveNotes = (e: React.FormEvent) => {
    e.preventDefault();
    void persistDashboard(tendanceGolfe, tendanceHk, notesRoi, true);
  };

  const handleAnalyzeWithYama = () => {
    const golfeLabel = TREND_BADGE[tendanceGolfe].text;
    const hkLabel = TREND_BADGE[tendanceHk].text;
    const prompt = [
      'Analyse stratégique demandée (Golfe TASI vs Hong Kong HSI) :',
      `- Marché du Golfe (TASI) — Tendance 1 mois : ${golfeLabel}`,
      `- Bourse de Hong Kong (HSI) — Tendance 1 mois : ${hkLabel}`,
      notesRoi.trim()
        ? `- Priorité & Notes du Roi pour la semaine : "${notesRoi.trim()}"`
        : '- Priorité de la semaine : non encore définie',
      'Donne-moi un arbitrage clair, les signaux clés à surveiller cette semaine et 3 actions concrètes.',
    ].join('\n');
    onAskYamaStrategy(prompt);
  };

  return (
    <div className="space-y-6">
      {/* Banner Header */}
      <div className="p-5 rounded-xl bg-[#131A26] border border-slate-800/90 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-amber-400 flex items-center gap-2">
            <TrendingUp className="w-5 h-5" />
            <span>YAMA — Tableau de Bord : Golfe vs Hong Kong</span>
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Suivi stratégique hebdomadaire et comparatif macroéconomique (TASI vs HSI).
            {updatedAt && (
              <span className="ml-2 font-mono text-slate-500">
                Dernière mise à jour : {new Date(updatedAt).toLocaleString('fr-FR')}
              </span>
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={handleAnalyzeWithYama}
          className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#0B0F17] text-sm font-semibold flex items-center gap-2 whitespace-nowrap self-start md:self-auto"
        >
          <Sparkles className="w-4 h-4" />
          <span>Analyser avec YAMA</span>
        </button>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="p-3.5 rounded-lg bg-red-500/10 border border-red-500/40 text-xs text-red-300 flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Dual Market Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Marché du Golfe (TASI) */}
        <article className="p-5 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <h3 className="font-display text-lg font-semibold text-sky-400 flex items-center gap-2">
              <Globe2 className="w-4 h-4 shrink-0" />
              <span>Marché du Golfe (TASI)</span>
            </h3>
            <span
              className={`px-2.5 py-0.5 text-[11px] font-medium rounded-md border ${TREND_BADGE[tendanceGolfe].cls}`}
            >
              {TREND_BADGE[tendanceGolfe].text}
            </span>
          </div>

          <div className="space-y-2.5 text-sm">
            <div className="flex flex-col sm:flex-row sm:items-baseline gap-1">
              <strong className="text-slate-300 min-w-[78px]">Moteur :</strong>
              <span className="text-slate-400">Pétrole &amp; Vision 2030</span>
            </div>
            <div className="flex flex-col sm:flex-row sm:items-baseline gap-1">
              <strong className="text-slate-300 min-w-[78px]">Risque :</strong>
              <span className="text-slate-400">Tensions géopolitiques</span>
            </div>
            <div className="flex flex-col sm:flex-row sm:items-baseline gap-1">
              <strong className="text-slate-300 min-w-[78px]">Signal :</strong>
              <span className="text-slate-400">Baril stable ou en hausse</span>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-800/80 space-y-1.5">
            <label htmlFor="tendance-golfe" className="block text-xs font-semibold text-slate-300">
              Tendance actuelle (1 mois) :
            </label>
            <select
              id="tendance-golfe"
              value={tendanceGolfe}
              disabled={saving}
              onChange={(e) => handleGolfeChange(e.target.value as MarketTrend)}
              className="w-full px-3 py-2.5 rounded-lg bg-[#0B0F17] border border-slate-700 focus:border-amber-500/70 focus:outline-none text-sm text-slate-100"
            >
              {TREND_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </article>

        {/* Bourse de Hong Kong (HSI) */}
        <article className="p-5 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <h3 className="font-display text-lg font-semibold text-sky-400 flex items-center gap-2">
              <Globe2 className="w-4 h-4 shrink-0" />
              <span>Bourse de Hong Kong (HSI)</span>
            </h3>
            <span
              className={`px-2.5 py-0.5 text-[11px] font-medium rounded-md border ${TREND_BADGE[tendanceHk].cls}`}
            >
              {TREND_BADGE[tendanceHk].text}
            </span>
          </div>

          <div className="space-y-2.5 text-sm">
            <div className="flex flex-col sm:flex-row sm:items-baseline gap-1">
              <strong className="text-slate-300 min-w-[78px]">Moteur :</strong>
              <span className="text-slate-400">Tech chinoise &amp; Relance</span>
            </div>
            <div className="flex flex-col sm:flex-row sm:items-baseline gap-1">
              <strong className="text-slate-300 min-w-[78px]">Risque :</strong>
              <span className="text-slate-400">Régulations Pékin &amp; Taux US</span>
            </div>
            <div className="flex flex-col sm:flex-row sm:items-baseline gap-1">
              <strong className="text-slate-300 min-w-[78px]">Signal :</strong>
              <span className="text-slate-400">Plan de soutien chinois</span>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-800/80 space-y-1.5">
            <label htmlFor="tendance-hk" className="block text-xs font-semibold text-slate-300">
              Tendance actuelle (1 mois) :
            </label>
            <select
              id="tendance-hk"
              value={tendanceHk}
              disabled={saving}
              onChange={(e) => handleHkChange(e.target.value as MarketTrend)}
              className="w-full px-3 py-2.5 rounded-lg bg-[#0B0F17] border border-slate-700 focus:border-amber-500/70 focus:outline-none text-sm text-slate-100"
            >
              {TREND_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </article>
      </div>

      {/* Décision & Plan d'action de la semaine */}
      <form
        onSubmit={handleSaveNotes}
        className="p-5 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-4"
      >
        <h3 className="font-display text-lg font-semibold text-sky-400 flex items-center gap-2">
          <ClipboardCheck className="w-5 h-5" />
          <span>Décision &amp; Plan d&apos;action de la semaine</span>
        </h3>

        <textarea
          id="notes-roi"
          rows={4}
          value={notesRoi}
          onChange={(e) => setNotesRoi(e.target.value)}
          placeholder="Note ici ta priorité de la semaine..."
          className="w-full p-3.5 rounded-lg bg-[#0B0F17] border border-slate-700 focus:border-amber-500/70 focus:outline-none text-sm text-slate-100 placeholder:text-slate-500 leading-relaxed"
        />

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <button
            type="submit"
            disabled={saving}
            className="w-full sm:w-auto px-6 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-[#0B0F17] text-sm font-bold transition-colors"
          >
            {saving ? 'Sauvegarde en cours…' : 'Enregistrer ma stratégie'}
          </button>

          {savedNotice && (
            <div className="flex items-center gap-2 text-sm font-medium text-emerald-400">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Stratégie sauvegardée, Roi.</span>
            </div>
          )}
        </div>
      </form>
    </div>
  );
}
