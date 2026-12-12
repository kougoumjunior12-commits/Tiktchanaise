import { useMemo, useState } from 'react';
import {
  Calendar as CalendarIcon,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { apiRequest } from '../lib/apiRequest';
import type { CyberExam, SecurityLevel, YamaMemoryState } from '../types';

interface CyberExamCalendarProps {
  state: YamaMemoryState;
  onStateUpdate: (newState: YamaMemoryState) => void;
}

const WEEKDAYS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];

const LEVEL_PRESETS: Record<SecurityLevel, { titre: string; sujets: string }> = {
  Débutant: {
    titre: 'Contrôle Pratique : Hygiène & Défense Web',
    sujets: 'Mots de passe robustes, HTTPS/TLS, phishing, sécurité Wi-Fi et Yama Shop.',
  },
  Intermédiaire: {
    titre: 'Examen Défensif : Failles Web & Pare-feu',
    sujets: 'Protection XSS, requêtes SQL préparées, jetons CSRF, analyse de logs Linux.',
  },
  Pro: {
    titre: 'Audit Complet : Architecture & Réponse Incident',
    sujets: 'Durcissement infrastructure, détection d’intrusion, confinement et sauvegarde.',
  },
};

function toISO(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getDaysDiff(targetISO: string, todayISO: string): number {
  const t1 = new Date(`${todayISO}T00:00:00`).getTime();
  const t2 = new Date(`${targetISO}T00:00:00`).getTime();
  return Math.round((t2 - t1) / (1000 * 60 * 60 * 24));
}

function formatCountdown(days: number): string {
  if (days === 0) return "Aujourd'hui";
  if (days === 1) return 'Demain';
  if (days > 1) return `Dans ${days} j`;
  if (days === -1) return 'Hier';
  return `Passé (${Math.abs(days)} j)`;
}

export function CyberExamCalendar({
  state,
  onStateUpdate,
}: CyberExamCalendarProps) {
  const today = useMemo(() => new Date(), []);
  const todayISO = useMemo(() => toISO(today), [today]);

  const [viewYear, setViewYear] = useState(today.getFullYear());
  const [viewMonth, setViewMonth] = useState(today.getMonth());
  const [selectedDate, setSelectedDate] = useState<string>(todayISO);
  const [levelFilter, setLevelFilter] = useState<'mon_niveau' | 'tous' | SecurityLevel>('mon_niveau');

  // Form states
  const [titre, setTitre] = useState('');
  const [examDate, setExamDate] = useState(todayISO);
  const [examTime, setExamTime] = useState('18:30');
  const [examLevel, setExamLevel] = useState<SecurityLevel>(state.niveau);
  const [sujets, setSujets] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const exams = state.examens || [];

  const filteredExams = useMemo(() => {
    const sorted = [...exams].sort((a, b) => a.date.localeCompare(b.date));
    if (levelFilter === 'tous') return sorted;
    if (levelFilter === 'mon_niveau') return sorted.filter((e) => e.niveau === state.niveau);
    return sorted.filter((e) => e.niveau === levelFilter);
  }, [exams, levelFilter, state.niveau]);

  const examsByDate = useMemo(() => {
    const map = new Map<string, CyberExam[]>();
    for (const ex of exams) {
      const list = map.get(ex.date) || [];
      list.push(ex);
      map.set(ex.date, list);
    }
    return map;
  }, [exams]);

  // Build calendar grid (Monday-first)
  const calendarCells = useMemo(() => {
    const firstOfMonth = new Date(viewYear, viewMonth, 1);
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    // JS getDay(): 0 = Sun, 1 = Mon ... 6 = Sat -> convert to Mon=0..Sun=6
    const startOffset = (firstOfMonth.getDay() + 6) % 7;

    const cells: { iso: string; day: number; inMonth: boolean }[] = [];

    // Leading days from previous month
    const prevMonthLastDay = new Date(viewYear, viewMonth, 0).getDate();
    for (let i = startOffset - 1; i >= 0; i--) {
      const d = new Date(viewYear, viewMonth - 1, prevMonthLastDay - i);
      cells.push({ iso: toISO(d), day: d.getDate(), inMonth: false });
    }

    // Current month days
    for (let day = 1; day <= daysInMonth; day++) {
      const d = new Date(viewYear, viewMonth, day);
      cells.push({ iso: toISO(d), day, inMonth: true });
    }

    // Trailing days to complete 6 rows (42 cells) or 5 rows (35 cells)
    const totalNeeded = cells.length <= 35 ? 35 : 42;
    let nextDay = 1;
    while (cells.length < totalNeeded) {
      const d = new Date(viewYear, viewMonth + 1, nextDay++);
      cells.push({ iso: toISO(d), day: d.getDate(), inMonth: false });
    }

    return cells;
  }, [viewYear, viewMonth]);

  const monthLabel = new Date(viewYear, viewMonth, 1).toLocaleDateString('fr-FR', {
    month: 'long',
    year: 'numeric',
  });

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handleSelectDay = (iso: string) => {
    setSelectedDate(iso);
    setExamDate(iso);
  };

  const handleFillPreset = () => {
    const preset = LEVEL_PRESETS[examLevel];
    setTitre(preset.titre);
    setSujets(preset.sujets);
  };

  const handleCreateExam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!titre.trim() || !examDate || submitting) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const data = await apiRequest<{ state?: YamaMemoryState; error?: string }>(
        '/api/cyber/exams',
        {
          method: 'POST',
          body: JSON.stringify({
            titre: titre.trim(),
            date: examDate,
            heure: examTime,
            niveau: examLevel,
            sujets: sujets.trim(),
          }),
        }
      );
      if (!data.state) {
        throw new Error(data.error || 'Impossible de planifier cet examen.');
      }
      onStateUpdate(data.state);
      setSelectedDate(examDate);
      setTitre('');
      setSujets('');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur serveur.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleStatus = async (exam: CyberExam) => {
    setErrorMsg(null);
    const nextStatus = exam.statut === 'reussi' ? 'planifie' : 'reussi';
    try {
      const data = await apiRequest<{ state?: YamaMemoryState; error?: string }>(
        `/api/cyber/exams/${encodeURIComponent(exam.id)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ statut: nextStatus }),
        }
      );
      if (!data.state) {
        throw new Error(data.error || 'Impossible de mettre à jour le statut de l’examen.');
      }
      onStateUpdate(data.state);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur réseau lors de la mise à jour.');
    }
  };

  const handleDeleteExam = async (id: string) => {
    setErrorMsg(null);
    try {
      const data = await apiRequest<{ state?: YamaMemoryState; error?: string }>(
        `/api/cyber/exams/${encodeURIComponent(id)}`,
        { method: 'DELETE' }
      );
      if (!data.state) {
        throw new Error(data.error || 'Impossible de supprimer cet examen.');
      }
      onStateUpdate(data.state);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur réseau lors de la suppression.');
    }
  };

  const selectedDayExams = examsByDate.get(selectedDate) || [];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left: Monthly Calendar Grid + Selected Day Details */}
      <div className="lg:col-span-7 flex flex-col gap-5">
        <div className="p-5 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-4">
          {/* Calendar Header */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-100 capitalize">
                {monthLabel}
              </h2>
              <p className="text-xs text-slate-400">
                Cliquez sur une date pour consulter ou planifier un examen.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setViewYear(today.getFullYear());
                  setViewMonth(today.getMonth());
                  handleSelectDay(todayISO);
                }}
                className="px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white border border-slate-800 hover:border-slate-700 rounded-lg"
              >
                Aujourd&apos;hui
              </button>
              <button
                type="button"
                onClick={handlePrevMonth}
                aria-label="Mois précédent"
                className="p-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-slate-300 hover:text-white"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleNextMonth}
                aria-label="Mois suivant"
                className="p-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-slate-300 hover:text-white"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Weekday Headers */}
          <div className="grid grid-cols-7 gap-1.5 text-center text-xs font-medium text-slate-500 pb-1">
            {WEEKDAYS.map((day) => (
              <div key={day} className="py-1">
                {day}
              </div>
            ))}
          </div>

          {/* Calendar Cells */}
          <div className="grid grid-cols-7 gap-1.5">
            {calendarCells.map((cell) => {
              const dayExams = examsByDate.get(cell.iso) || [];
              const isSelected = cell.iso === selectedDate;
              const isToday = cell.iso === todayISO;
              const hasCurrentLevel = dayExams.some((e) => e.niveau === state.niveau);
              const allPassed = dayExams.length > 0 && dayExams.every((e) => e.statut === 'reussi');

              return (
                <button
                  key={cell.iso}
                  type="button"
                  onClick={() => handleSelectDay(cell.iso)}
                  className={`min-h-[54px] p-2 rounded-lg border text-left flex flex-col justify-between transition-colors ${
                    isSelected
                      ? 'bg-[#1D273B] border-amber-500 text-slate-100'
                      : cell.inMonth
                      ? 'bg-[#0B0F17] border-slate-800/90 text-slate-200 hover:border-slate-700'
                      : 'bg-[#0B0F17]/40 border-slate-900 text-slate-600 hover:border-slate-800'
                  }`}
                >
                  <div className="flex items-center justify-between w-full">
                    <span
                      className={`text-xs font-mono tabular-nums ${
                        isToday ? 'text-amber-400 font-bold' : ''
                      }`}
                    >
                      {cell.day}
                    </span>
                    {dayExams.length > 0 && (
                      <span
                        className={`text-[10px] font-mono tabular-nums ${
                          allPassed
                            ? 'text-emerald-400'
                            : hasCurrentLevel
                            ? 'text-amber-400'
                            : 'text-slate-400'
                        }`}
                      >
                        {dayExams.length}
                      </span>
                    )}
                  </div>

                  {dayExams.length > 0 && (
                    <div className="flex items-center gap-1 mt-1">
                      {dayExams.slice(0, 3).map((ex) => (
                        <span
                          key={ex.id}
                          className={`h-1 flex-1 rounded-full ${
                            ex.statut === 'reussi'
                              ? 'bg-emerald-500'
                              : ex.niveau === state.niveau
                              ? 'bg-amber-500'
                              : 'bg-slate-500'
                          }`}
                        />
                      ))}
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          {/* Legend (clean unboxed text) */}
          <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-slate-800/80 text-xs text-slate-400">
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-1 rounded-full bg-amber-500 inline-block" />
              Niveau actuel ({state.niveau})
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-1 rounded-full bg-slate-500 inline-block" />
              Autre palier
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-1 rounded-full bg-emerald-500 inline-block" />
              Réussi
            </span>
          </div>
        </div>

        {/* Selected Date Detail */}
        <div className="p-5 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-semibold text-slate-100">
              Programme du{' '}
              <span className="font-mono tabular-nums text-amber-400">
                {new Date(`${selectedDate}T00:00:00`).toLocaleDateString('fr-FR', {
                  weekday: 'long',
                  day: 'numeric',
                  month: 'long',
                })}
              </span>
            </h3>
            <span className="text-xs font-mono tabular-nums text-slate-400">
              {selectedDayExams.length} examen(s)
            </span>
          </div>

          {selectedDayExams.length === 0 ? (
            <p className="text-sm text-slate-400">
              Aucun examen prévu à cette date, Roi. Utilisez le formulaire à droite pour en planifier un.
            </p>
          ) : (
            <div className="space-y-3">
              {selectedDayExams.map((ex) => (
                <div
                  key={ex.id}
                  className="p-3.5 rounded-lg bg-[#0B0F17] border border-slate-800 flex items-start justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-xs text-slate-400 tabular-nums">
                      <span className="font-mono text-amber-400">{ex.heure}</span>
                      <span aria-hidden="true">·</span>
                      <span>Niveau {ex.niveau}</span>
                      <span aria-hidden="true">·</span>
                      <span className={ex.statut === 'reussi' ? 'text-emerald-400' : 'text-slate-300'}>
                        {ex.statut === 'reussi' ? 'Réussi' : 'Planifié'}
                      </span>
                    </div>
                    <div className="text-sm font-semibold text-slate-100">{ex.titre}</div>
                    <p className="text-xs text-slate-400">{ex.sujets}</p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleToggleStatus(ex)}
                      className="px-2.5 py-1.5 rounded-md border border-slate-700 text-xs text-slate-200 hover:border-emerald-500/60"
                    >
                      {ex.statut === 'reussi' ? 'Replanifier' : 'Validé'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteExam(ex.id)}
                      aria-label="Supprimer l'examen"
                      className="p-1.5 rounded-md border border-slate-800 text-slate-400 hover:text-red-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Right: Schedule Form + Upcoming Exam List */}
      <div className="lg:col-span-5 flex flex-col gap-5">
        <form
          onSubmit={(e) => void handleCreateExam(e)}
          className="p-5 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-base font-semibold text-slate-100 flex items-center gap-2">
              <CalendarIcon className="w-4 h-4 text-amber-400" />
              Planifier un examen
            </h2>
            <button
              type="button"
              onClick={handleFillPreset}
              className="flex items-center gap-1 text-xs text-amber-400 hover:text-amber-300"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Modèle {examLevel}</span>
            </button>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="exam-title" className="text-xs text-slate-400">
              Intitulé de l&apos;examen
            </label>
            <input
              id="exam-title"
              type="text"
              value={titre}
              onChange={(e) => setTitre(e.target.value)}
              placeholder="Ex: Contrôle Défense XSS & Sessions"
              className="w-full px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 focus:border-amber-500/70 focus:outline-none text-sm text-slate-100"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="exam-date" className="text-xs text-slate-400">
                Date
              </label>
              <input
                id="exam-date"
                type="date"
                value={examDate}
                onChange={(e) => setExamDate(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 focus:border-amber-500/70 focus:outline-none text-sm font-mono text-slate-100"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="exam-time" className="text-xs text-slate-400">
                Heure
              </label>
              <input
                id="exam-time"
                type="time"
                value={examTime}
                onChange={(e) => setExamTime(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 focus:border-amber-500/70 focus:outline-none text-sm font-mono text-slate-100"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="exam-level" className="text-xs text-slate-400">
              Niveau ciblé
            </label>
            <select
              id="exam-level"
              value={examLevel}
              onChange={(e) => setExamLevel(e.target.value as SecurityLevel)}
              className="w-full px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 focus:border-amber-500/70 focus:outline-none text-sm text-slate-100"
            >
              <option value="Débutant">Débutant (Jours 1–30)</option>
              <option value="Intermédiaire">Intermédiaire (Jours 31–60)</option>
              <option value="Pro">Pro (Jours 61+)</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="exam-topics" className="text-xs text-slate-400">
              Sujets à réviser
            </label>
            <textarea
              id="exam-topics"
              rows={2}
              value={sujets}
              onChange={(e) => setSujets(e.target.value)}
              placeholder="Ex: HTTPS, protection formulaires, mots de passe…"
              className="w-full p-3 rounded-lg bg-[#0B0F17] border border-slate-800 focus:border-amber-500/70 focus:outline-none text-sm text-slate-100"
            />
          </div>

          {errorMsg && (
            <p className="text-xs text-red-300">{errorMsg}</p>
          )}

          <button
            type="submit"
            disabled={!titre.trim() || !examDate || submitting}
            className="w-full py-2.5 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-[#0B0F17] text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>Planifier l&apos;examen</span>
          </button>
        </form>

        {/* Filtered Upcoming Exams List */}
        <div className="p-5 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-base font-semibold text-slate-100">
              Échéances à venir
            </h3>
            <div className="flex items-center gap-1 p-1 bg-[#0B0F17] border border-slate-800 rounded-lg">
              {(
                [
                  { id: 'mon_niveau', label: state.niveau },
                  { id: 'tous', label: 'Tous' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setLevelFilter(tab.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    levelFilter === tab.id
                      ? 'bg-slate-800 text-amber-400'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {filteredExams.length === 0 ? (
            <p className="text-xs text-slate-400">
              Aucun examen planifié pour ce filtre.
            </p>
          ) : (
            <div className="space-y-2.5">
              {filteredExams.map((ex) => {
                const diff = getDaysDiff(ex.date, todayISO);
                return (
                  <div
                    key={ex.id}
                    className="p-3 rounded-lg bg-[#0B0F17] border border-slate-800/90 flex items-center justify-between gap-3"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        const d = new Date(`${ex.date}T00:00:00`);
                        setViewYear(d.getFullYear());
                        setViewMonth(d.getMonth());
                        handleSelectDay(ex.date);
                      }}
                      className="text-left min-w-0 flex-1"
                    >
                      <div className="flex items-center gap-2 text-xs text-slate-400 tabular-nums">
                        <span className="font-mono text-slate-200">{ex.date}</span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={
                            ex.statut === 'reussi'
                              ? 'text-emerald-400'
                              : diff <= 3 && diff >= 0
                              ? 'text-amber-400'
                              : 'text-slate-400'
                          }
                        >
                          {ex.statut === 'reussi' ? 'Réussi' : formatCountdown(diff)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{ex.niveau}</span>
                      </div>
                      <div className="text-sm font-medium text-slate-100 truncate mt-0.5">
                        {ex.titre}
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleToggleStatus(ex)}
                      title={ex.statut === 'reussi' ? 'Marquer planifié' : 'Marquer réussi'}
                      className={`p-2 rounded-lg border transition-colors shrink-0 ${
                        ex.statut === 'reussi'
                          ? 'border-emerald-500/40 text-emerald-400 bg-emerald-500/10'
                          : 'border-slate-800 text-slate-400 hover:text-amber-400'
                      }`}
                    >
                      {ex.statut === 'reussi' ? (
                        <CheckCircle2 className="w-4 h-4" />
                      ) : (
                        <Clock className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
