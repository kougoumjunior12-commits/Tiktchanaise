import { useEffect, useState } from 'react';
import {
  BookOpen,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  HelpCircle,
  Loader2,
  Shield,
  Volume2,
  Square,
} from 'lucide-react';
import { CyberExamCalendar } from './CyberExamCalendar';
import { apiRequest } from '../lib/apiRequest';
import type { CyberLesson, SecurityLevel, YamaMemoryState } from '../types';

interface CyberAcademyViewProps {
  state: YamaMemoryState;
  onStateUpdate: (newState: YamaMemoryState) => void;
  onSpeakLesson: (id: string, text: string) => void;
  onStopSpeaking: () => void;
  speakingId: string | null;
}

const TRACKS: { level: SecurityLevel; range: string; focus: string; startDay: number }[] = [
  {
    level: 'Débutant',
    range: 'Jours 1 – 30',
    focus: 'Mots de passe, HTTPS, phishing, Wi-Fi, sécurité mobile, bases HTTP et Yama Shop.',
    startDay: 1,
  },
  {
    level: 'Intermédiaire',
    range: 'Jours 31 – 60',
    focus: 'Failles XSS, injections SQL, CSRF, pare-feu Linux, journaux d’accès et sauvegardes.',
    startDay: 31,
  },
  {
    level: 'Pro',
    range: 'Jours 61+',
    focus: 'Architecture défensive, audit complet, détection d’intrusion et réponse aux incidents.',
    startDay: 61,
  },
];

export function CyberAcademyView({
  state,
  onStateUpdate,
  onSpeakLesson,
  onStopSpeaking,
  speakingId,
}: CyberAcademyViewProps) {
  const [subTab, setSubTab] = useState<'lecon' | 'calendrier'>('lecon');
  const [selectedDay, setSelectedDay] = useState<number>(state.jour_securite);
  const [lesson, setLesson] = useState<CyberLesson | null>(
    state.lecons_cache[String(state.jour_securite)] || null
  );
  const [loadingLesson, setLoadingLesson] = useState(false);
  const [answer, setAnswer] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [feedback, setFeedback] = useState<{ valide: boolean; message: string } | null>(null);
  const [showHint, setShowHint] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadLesson = async (day: number) => {
    setSelectedDay(day);
    setFeedback(null);
    setAnswer('');
    setShowHint(false);
    setErrorMsg(null);

    const cached = state.lecons_cache[String(day)];
    if (cached) {
      setLesson(cached);
      return;
    }

    setLoadingLesson(true);
    try {
      const data = await apiRequest<{
        lesson?: CyberLesson;
        state?: YamaMemoryState;
        error?: string;
      }>('/api/cyber/lesson', {
        method: 'POST',
        body: JSON.stringify({ jour: day }),
      });
      if (!data.lesson) {
        throw new Error(data.error || 'Impossible de charger la leçon.');
      }
      setLesson(data.lesson);
      if (data.state) onStateUpdate(data.state);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur chargement leçon.');
    } finally {
      setLoadingLesson(false);
    }
  };

  useEffect(() => {
    void loadLesson(state.jour_securite);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!answer.trim() || verifying || !lesson) return;
    setVerifying(true);
    setErrorMsg(null);
    setFeedback(null);

    try {
      const data = await apiRequest<{
        valide?: boolean;
        retour_yama?: string;
        state?: YamaMemoryState;
        error?: string;
      }>('/api/cyber/verify', {
        method: 'POST',
        body: JSON.stringify({ jour: lesson.jour, reponse: answer }),
      });
      setFeedback({
        valide: Boolean(data.valide),
        message: data.retour_yama || '',
      });
      if (data.state) {
        onStateUpdate(data.state);
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur lors de la validation.');
    } finally {
      setVerifying(false);
    }
  };

  const isValidated = state.lecons_validees.includes(selectedDay);
  const lessonAudioId = `lesson-${selectedDay}`;
  const isSpeakingThis = speakingId === lessonAudioId;

  const todayISO = new Date().toISOString().slice(0, 10);
  const upcomingLevelExams = (state.examens || [])
    .filter((e) => e.statut === 'planifie' && e.niveau === state.niveau && e.date >= todayISO)
    .sort((a, b) => a.date.localeCompare(b.date));
  const nextExam = upcomingLevelExams[0];
  const allPlannedCount = (state.examens || []).filter((e) => e.statut === 'planifie').length;

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-8 py-6">
      <div className="max-w-5xl mx-auto flex flex-col gap-8">
        {/* Hero Banner with measured scrim */}
        <section className="relative rounded-xl overflow-hidden border border-slate-800 bg-[#131A26] min-h-[190px] flex items-end">
          <img
            src="/src/assets/images/cyber_academy_banner_1795382335556.jpg"
            alt="Poste d'opérations cybersécurité défensive"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover opacity-55"
            onError={(e) => {
              e.currentTarget.style.display = 'none';
            }}
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0B0F17] via-[#0B0F17]/75 to-transparent" />
          <div className="relative z-10 p-6 sm:p-8 flex flex-col sm:flex-row sm:items-end justify-between gap-4 w-full">
            <div className="max-w-2xl">
              <div className="flex items-center gap-2 text-xs text-amber-400 font-medium mb-2 tabular-nums">
                <span>Programme Cybersécurité Défensive</span>
                <span aria-hidden="true">·</span>
                <span>Jour actuel {state.jour_securite}</span>
                <span aria-hidden="true">·</span>
                <span>Niveau {state.niveau}</span>
              </div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-100 text-balance">
                Maîtrise défensive, étape par étape
              </h1>
            </div>
            <div className="text-left sm:text-right shrink-0">
              <div className="text-2xl font-mono font-bold text-slate-100 tabular-nums">
                {state.lecons_validees.length} / 60+
              </div>
              <div className="text-xs text-slate-400">Leçons validées</div>
            </div>
          </div>
        </section>

        {/* Sub-navigation: Leçon vs Calendrier des examens */}
        <section className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-1 p-1 bg-[#131A26] border border-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => setSubTab('lecon')}
              className={`flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                subTab === 'lecon'
                  ? 'bg-amber-500 text-[#0B0F17] font-semibold'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Leçon du jour</span>
            </button>
            <button
              type="button"
              onClick={() => setSubTab('calendrier')}
              className={`flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap tabular-nums ${
                subTab === 'calendrier'
                  ? 'bg-amber-500 text-[#0B0F17] font-semibold'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              <span>Calendrier des examens ({allPlannedCount})</span>
            </button>
          </div>

          {nextExam && (
            <button
              type="button"
              onClick={() => setSubTab('calendrier')}
              className="text-xs text-slate-300 hover:text-amber-400 transition-colors flex items-center gap-2 tabular-nums"
            >
              <span className="text-slate-500">Prochain examen {state.niveau} :</span>
              <span className="font-mono text-amber-400">{nextExam.date}</span>
              <span aria-hidden="true">·</span>
              <span className="truncate max-w-[240px]">{nextExam.titre}</span>
            </button>
          )}
        </section>

        {subTab === 'calendrier' ? (
          <CyberExamCalendar state={state} onStateUpdate={onStateUpdate} />
        ) : (
          <>
            {/* 3-Tier Track Selector */}
            <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {TRACKS.map((track) => {
                const isCurrentTier = state.niveau === track.level;
                return (
                  <button
                    key={track.level}
                    type="button"
                    onClick={() => void loadLesson(track.startDay)}
                    className={`text-left p-4 rounded-xl border transition-colors ${
                      isCurrentTier
                        ? 'bg-[#151E2E] border-amber-500/50'
                        : 'bg-[#131A26] border-slate-800/90 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <span className="font-display font-semibold text-slate-100">
                        {track.level}
                      </span>
                      <span className="text-xs font-mono tabular-nums text-amber-400">
                        {track.range}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">{track.focus}</p>
                  </button>
                );
              })}
            </section>

            {/* Day Navigation Bar */}
            <section className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-800/80">
              <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={selectedDay <= 1 || loadingLesson}
              onClick={() => void loadLesson(selectedDay - 1)}
              className="p-2 rounded-lg bg-[#131A26] border border-slate-800 text-slate-300 hover:text-white disabled:opacity-40"
              aria-label="Jour précédent"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-3 py-1.5 text-sm font-mono font-semibold text-slate-100 tabular-nums">
              Jour {selectedDay}
            </span>
            <button
              type="button"
              disabled={loadingLesson}
              onClick={() => void loadLesson(selectedDay + 1)}
              className="p-2 rounded-lg bg-[#131A26] border border-slate-800 text-slate-300 hover:text-white disabled:opacity-40"
              aria-label="Jour suivant"
            >
              <ChevronRight className="w-4 h-4" />
            </button>

            {selectedDay !== state.jour_securite && (
              <button
                type="button"
                onClick={() => void loadLesson(state.jour_securite)}
                className="ml-2 px-3 py-1.5 text-xs font-medium text-amber-400 hover:text-amber-300 border border-amber-500/30 rounded-lg"
              >
                Revenir au Jour {state.jour_securite}
              </button>
            )}
          </div>

          <div className="flex items-center gap-3">
            {isValidated && (
              <span className="flex items-center gap-1.5 text-xs font-medium text-emerald-400">
                <CheckCircle2 className="w-4 h-4" />
                Leçon validée
              </span>
            )}
            {lesson && (
              <button
                type="button"
                onClick={() => {
                  if (isSpeakingThis) {
                    onStopSpeaking();
                  } else {
                    const speech = `Roi, voici la leçon du Jour ${lesson.jour} : ${lesson.titre}. ${lesson.concept} Exemple concret : ${lesson.exemple_concret} Voici votre exercice : ${lesson.exercice_pratique}`;
                    onSpeakLesson(lessonAudioId, speech);
                  }
                }}
                className="flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#131A26] border border-slate-800 hover:border-slate-700 text-xs font-medium text-slate-200 transition-colors"
              >
                {isSpeakingThis ? (
                  <>
                    <Square className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                    <span>Arrêter l’audio</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="w-4 h-4 text-amber-400" />
                    <span>Écouter la leçon</span>
                  </>
                )}
              </button>
            )}
          </div>
        </section>

        {errorMsg && (
          <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/30 text-sm text-red-200 flex flex-wrap items-center justify-between gap-3">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => void loadLesson(selectedDay)}
              className="px-3 py-1.5 rounded-md bg-amber-500 hover:bg-amber-400 text-[#0B0F17] text-xs font-semibold shrink-0"
            >
              Réessayer
            </button>
          </div>
        )}

        {/* Lesson Content */}
        {loadingLesson ? (
          <div className="p-6 rounded-xl bg-[#131A26] border border-slate-800 space-y-4">
            <div className="h-6 w-2/3 bg-slate-800 rounded animate-pulse" />
            <div className="h-4 w-full bg-slate-800/70 rounded animate-pulse" />
            <div className="h-4 w-5/6 bg-slate-800/70 rounded animate-pulse" />
            <div className="h-24 w-full bg-slate-800/50 rounded animate-pulse" />
          </div>
        ) : lesson ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7 flex flex-col gap-6">
              <div className="p-6 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-4">
                <div className="flex items-center gap-2 text-xs text-slate-400">
                  <Shield className="w-4 h-4 text-amber-400" aria-hidden="true" />
                  <span>{lesson.module}</span>
                  <span aria-hidden="true">·</span>
                  <span>Niveau {lesson.niveau}</span>
                </div>
                <h2 className="font-display text-xl font-bold text-slate-100">
                  {lesson.titre}
                </h2>
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-amber-400">
                    Concept du jour
                  </h3>
                  <p className="text-sm text-slate-200 leading-relaxed">
                    {lesson.concept}
                  </p>
                </div>
                <div className="pt-4 border-t border-slate-800/80 space-y-2">
                  <h3 className="text-xs font-semibold text-slate-400">
                    Application concrète
                  </h3>
                  <p className="text-sm text-slate-300 leading-relaxed">
                    {lesson.exemple_concret}
                  </p>
                </div>
              </div>
            </div>

            {/* Practical Exercise Card */}
            <div className="lg:col-span-5 p-6 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-base font-semibold text-slate-100">
                  Test pratique du Roi
                </h3>
                <button
                  type="button"
                  onClick={() => setShowHint((v) => !v)}
                  className="flex items-center gap-1 text-xs text-slate-400 hover:text-amber-400 transition-colors"
                >
                  <HelpCircle className="w-3.5 h-3.5" />
                  <span>{showHint ? 'Masquer l’indice' : 'Indice'}</span>
                </button>
              </div>

              <p className="text-sm text-slate-200 leading-relaxed">
                {lesson.exercice_pratique}
              </p>

              {showHint && (
                <div className="p-3 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-slate-300">
                  {lesson.indice}
                </div>
              )}

              <form onSubmit={(e) => void handleVerify(e)} className="space-y-3">
                <textarea
                  rows={4}
                  value={answer}
                  onChange={(e) => setAnswer(e.target.value)}
                  placeholder="Rédigez votre réponse défensive, Roi…"
                  className="w-full p-3 rounded-lg bg-[#0B0F17] border border-slate-800 focus:border-amber-500/70 focus:outline-none text-sm text-slate-100 placeholder:text-slate-500"
                />
                <button
                  type="submit"
                  disabled={!answer.trim() || verifying}
                  className="w-full py-2.5 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-[#0B0F17] text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
                >
                  {verifying && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>Valider la réponse</span>
                </button>
              </form>

              {feedback && (
                <div
                  className={`p-3.5 rounded-lg border text-sm leading-relaxed ${
                    feedback.valide
                      ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-200'
                      : 'bg-amber-500/10 border-amber-500/40 text-amber-200'
                  }`}
                >
                  <div className="font-semibold mb-1">
                    {feedback.valide ? 'Validé · Progression enregistrée' : 'À affiner, Roi'}
                  </div>
                  <p>{feedback.message}</p>
                  {feedback.valide && (
                    <button
                      type="button"
                      onClick={() => void loadLesson(selectedDay + 1)}
                      className="mt-3 px-3 py-1.5 rounded-md bg-emerald-500 text-[#0B0F17] text-xs font-semibold"
                    >
                      Passer au Jour {selectedDay + 1}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        ) : null}
          </>
        )}
      </div>
    </div>
  );
}
