import { useMemo, useRef, useState } from 'react';
import {
  Award,
  BarChart3,
  BookMarked,
  BookOpen,
  Brain,
  CheckCircle2,
  ClipboardCheck,
  Code2,
  Database,
  GraduationCap,
  HelpCircle,
  Landmark,
  Layers,
  Library,
  Loader2,
  Mic,
  MicOff,
  Plus,
  Shield,
  Sparkles,
  Square,
  Trash2,
  TrendingUp,
  Volume2,
  XCircle,
} from 'lucide-react';
import { CyberAcademyView } from './CyberAcademyView';
import { CyberExamCalendar } from './CyberExamCalendar';
import { apiRequest } from '../lib/apiRequest';
import { unlockSpeechSynthesis } from '../utils/voice';
import type {
  ChatMode,
  ProfessorExamQuestion,
  ProfessorExamResult,
  ProfessorExerciseAttempt,
  ProfessorLevel,
  ProfessorLibraryItem,
  ProfessorSubject,
  YamaMemoryState,
} from '../types';

type ProfessorSpaceTab =
  | 'cours'
  | 'lecons'
  | 'exercices'
  | 'examens'
  | 'progression'
  | 'vocale'
  | 'bibliotheque';

interface ProfessorAcademyViewProps {
  state: YamaMemoryState;
  onStateUpdate: (newState: YamaMemoryState) => void;
  onSpeakLesson: (id: string, text: string) => void;
  onStopSpeaking: () => void;
  speakingId: string | null;
  onAskProfessor: (prompt: string, mode: ChatMode) => void;
}

const SUBJECT_META: {
  id: ProfessorSubject;
  label: string;
  shortLabel: string;
  desc: string;
  icon: typeof Brain;
  chatMode: ChatMode;
}[] = [
  {
    id: 'ia',
    label: 'Intelligence Artificielle',
    shortLabel: 'IA',
    desc: 'Machine Learning, réseaux de neurones, LLM et évaluation.',
    icon: Brain,
    chatMode: 'professeur',
  },
  {
    id: 'bigdata',
    label: 'Big Data',
    shortLabel: 'Big Data',
    desc: 'Pipelines, data lakes, SQL analytique et systèmes distribués.',
    icon: Database,
    chatMode: 'professeur',
  },
  {
    id: 'cyber',
    label: 'Cybersécurité',
    shortLabel: 'Cybersécurité',
    desc: 'Défense applicative, chiffrement, logs et protection réseau.',
    icon: Shield,
    chatMode: 'cyber',
  },
  {
    id: 'python',
    label: 'Programmation & Python',
    shortLabel: 'Python',
    desc: 'Structures de données, scripts propres, API et algorithmique.',
    icon: Code2,
    chatMode: 'code',
  },
  {
    id: 'marches',
    label: 'Marchés Financiers',
    shortLabel: 'Marchés',
    desc: 'Indices, liquidité, volatilité, carnets et gestion du risque.',
    icon: TrendingUp,
    chatMode: 'strategie',
  },
  {
    id: 'economie',
    label: 'Économie & Investissements',
    shortLabel: 'Économie',
    desc: 'Macroéconomie, inflation, taux directeurs et allocation.',
    icon: Landmark,
    chatMode: 'strategie',
  },
];

const LEVELS: ProfessorLevel[] = ['Débutant', 'Intermédiaire', 'Expert'];

const SPACE_TABS: { id: ProfessorSpaceTab; label: string; icon: typeof BookOpen }[] = [
  { id: 'cours', label: 'Mes cours', icon: GraduationCap },
  { id: 'lecons', label: 'Mes leçons', icon: BookOpen },
  { id: 'exercices', label: 'Exercices', icon: ClipboardCheck },
  { id: 'examens', label: 'Examens', icon: Award },
  { id: 'progression', label: 'Progression', icon: BarChart3 },
  { id: 'vocale', label: 'Formation vocale', icon: Mic },
  { id: 'bibliotheque', label: 'Bibliothèque de connaissances', icon: Library },
];

export function ProfessorAcademyView({
  state,
  onStateUpdate,
  onSpeakLesson,
  onStopSpeaking,
  speakingId,
  onAskProfessor,
}: ProfessorAcademyViewProps) {
  const professor = state.professor;
  const activeSubject: ProfessorSubject = professor?.matiere_active ?? 'ia';
  const activeLevel: ProfessorLevel = professor?.niveau_actif ?? 'Débutant';
  const courses = professor?.courses ?? [];
  const lessons = professor?.lessons ?? [];
  const attempts = professor?.exercise_history ?? [];
  const examResults = professor?.exam_results ?? [];
  const library = professor?.library ?? [];
  const voiceCount = professor?.voice_sessions_count ?? 0;

  const [spaceTab, setSpaceTab] = useState<ProfessorSpaceTab>('cours');
  const [lessonSubMode, setLessonSubMode] = useState<'multidomaine' | 'cyber_quotidien'>(
    'multidomaine'
  );
  const [topicInput, setTopicInput] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  // Exercises state
  const [selectedQuestion, setSelectedQuestion] = useState('');
  const [selectedLessonId, setSelectedLessonId] = useState<string | undefined>(undefined);
  const [exerciseAnswer, setExerciseAnswer] = useState('');
  const [latestAttempt, setLatestAttempt] = useState<ProfessorExerciseAttempt | null>(null);

  // Exam state
  const [activeExam, setActiveExam] = useState<{
    subject: ProfessorSubject;
    level: ProfessorLevel;
    titre: string;
    questions: ProfessorExamQuestion[];
  } | null>(null);
  const [examAnswers, setExamAnswers] = useState<string[]>([]);
  const [latestExamResult, setLatestExamResult] = useState<ProfessorExamResult | null>(null);

  // Library form
  const [libTitre, setLibTitre] = useState('');
  const [libContenu, setLibContenu] = useState('');
  const [libFilterSubject, setLibFilterSubject] = useState<ProfessorSubject | 'all'>('all');

  // Voice practice state
  const [voiceListening, setVoiceListening] = useState(false);
  const [voiceTranscript, setVoiceTranscript] = useState('');
  const voiceRecRef = useRef<{ stop: () => void } | null>(null);

  const currentSubjectMeta =
    SUBJECT_META.find((s) => s.id === activeSubject) ?? SUBJECT_META[0];

  const subjectCourses = useMemo(
    () => courses.filter((c) => c.subject === activeSubject),
    [courses, activeSubject]
  );

  const subjectLessons = useMemo(
    () => lessons.filter((l) => l.subject === activeSubject),
    [lessons, activeSubject]
  );

  const activeLesson = subjectLessons[0] || lessons[0] || null;

  const updatePreference = async (
    nextSubject?: ProfessorSubject,
    nextLevel?: ProfessorLevel
  ) => {
    setErrorMsg(null);
    try {
      const res = await apiRequest<{ state: YamaMemoryState }>(
        '/api/professor/preferences',
        {
          method: 'PATCH',
          body: JSON.stringify({
            matiere_active: nextSubject ?? activeSubject,
            niveau_actif: nextLevel ?? activeLevel,
          }),
        }
      );
      if (res.state) onStateUpdate(res.state);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur mise à jour préférence.');
    }
  };

  const handleGenerateCourse = async () => {
    setBusyAction('course');
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const res = await apiRequest<{ state: YamaMemoryState }>(
        '/api/professor/course',
        {
          method: 'POST',
          body: JSON.stringify({
            subject: activeSubject,
            level: activeLevel,
            topic: topicInput.trim() || undefined,
          }),
        }
      );
      if (res.state) onStateUpdate(res.state);
      setTopicInput('');
      setNoticeMsg(`Nouveau cours structuré créé en ${currentSubjectMeta.label} (${activeLevel}).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Impossible de créer le cours.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleGenerateLesson = async () => {
    setBusyAction('lesson');
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const res = await apiRequest<{ state: YamaMemoryState }>(
        '/api/professor/lesson',
        {
          method: 'POST',
          body: JSON.stringify({
            subject: activeSubject,
            level: activeLevel,
            topic: topicInput.trim() || undefined,
          }),
        }
      );
      if (res.state) onStateUpdate(res.state);
      setTopicInput('');
      setLessonSubMode('multidomaine');
      setNoticeMsg(`Nouvelle leçon générée en ${currentSubjectMeta.label} (${activeLevel}).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Impossible de générer la leçon.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleEvaluateExercise = async (e: React.FormEvent) => {
    e.preventDefault();
    const questionText =
      selectedQuestion.trim() || activeLesson?.exercice || '';
    if (!questionText || !exerciseAnswer.trim()) return;

    setBusyAction('exercise');
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const res = await apiRequest<{
        attempt: ProfessorExerciseAttempt;
        state: YamaMemoryState;
      }>('/api/professor/exercise/evaluate', {
        method: 'POST',
        body: JSON.stringify({
          lessonId: selectedLessonId ?? activeLesson?.id,
          subject: activeSubject,
          level: activeLevel,
          question: questionText,
          answer: exerciseAnswer.trim(),
        }),
      });
      setLatestAttempt(res.attempt);
      if (res.state) onStateUpdate(res.state);
      setExerciseAnswer('');
      onSpeakLesson(
        `exo-${res.attempt.id}`,
        `Note : ${res.attempt.score} sur 100. ${res.attempt.correction_detaillee} ${res.attempt.explication_solution}`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur pendant la correction.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleGenerateExam = async () => {
    setBusyAction('exam-gen');
    setErrorMsg(null);
    setLatestExamResult(null);
    try {
      const res = await apiRequest<{
        exam: {
          subject: ProfessorSubject;
          level: ProfessorLevel;
          titre: string;
          questions: ProfessorExamQuestion[];
        };
      }>('/api/professor/exam/generate', {
        method: 'POST',
        body: JSON.stringify({
          subject: activeSubject,
          level: activeLevel,
        }),
      });
      setActiveExam(res.exam);
      setExamAnswers(res.exam.questions.map(() => ''));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Impossible de préparer l’examen.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSubmitExam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeExam) return;
    setBusyAction('exam-submit');
    setErrorMsg(null);
    try {
      const res = await apiRequest<{
        result: ProfessorExamResult;
        state: YamaMemoryState;
      }>('/api/professor/exam/submit', {
        method: 'POST',
        body: JSON.stringify({
          subject: activeExam.subject,
          level: activeExam.level,
          titre: activeExam.titre,
          questions: activeExam.questions,
          answers: examAnswers,
        }),
      });
      setLatestExamResult(res.result);
      setActiveExam(null);
      if (res.state) onStateUpdate(res.state);
      onSpeakLesson(
        `exam-${res.result.id}`,
        `Examen corrigé. Score : ${res.result.score} pour cent. Mention : ${res.result.mention}. ${res.result.commentaire_prof}`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur correction examen.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleAddLibraryItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!libTitre.trim() || !libContenu.trim()) return;
    setBusyAction('lib-add');
    setErrorMsg(null);
    try {
      const res = await apiRequest<{ state: YamaMemoryState }>(
        '/api/professor/library',
        {
          method: 'POST',
          body: JSON.stringify({
            subject: activeSubject,
            level: activeLevel,
            titre: libTitre.trim(),
            resume: libContenu.trim(),
          }),
        }
      );
      if (res.state) onStateUpdate(res.state);
      setLibTitre('');
      setLibContenu('');
      setNoticeMsg('Fiche enregistrée dans la Bibliothèque de connaissances.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur sauvegarde fiche.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveLessonToLibrary = async (
    titre: string,
    resume: string,
    subject: ProfessorSubject,
    level: ProfessorLevel
  ) => {
    try {
      const res = await apiRequest<{ state: YamaMemoryState }>(
        '/api/professor/library',
        {
          method: 'POST',
          body: JSON.stringify({ subject, level, titre, resume }),
        }
      );
      if (res.state) onStateUpdate(res.state);
      setNoticeMsg(`« ${titre} » ajouté à votre Bibliothèque de connaissances.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur ajout bibliothèque.');
    }
  };

  const handleDeleteLibraryItem = async (id: string) => {
    try {
      const res = await apiRequest<{ state: YamaMemoryState }>(
        `/api/professor/library/${encodeURIComponent(id)}`,
        { method: 'DELETE' }
      );
      if (res.state) onStateUpdate(res.state);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur suppression fiche.');
    }
  };

  const handleStartVoiceQuestion = async () => {
    setErrorMsg(null);
    onStopSpeaking();
    unlockSpeechSynthesis();

    if (voiceListening && voiceRecRef.current) {
      voiceRecRef.current.stop();
      setVoiceListening(false);
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
    };

    const Rec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Rec) {
      setErrorMsg(
        'La dictée vocale directe n’est pas disponible sur ce navigateur. Posez votre question dans le champ texte ci-dessous.'
      );
      return;
    }

    const rec = new Rec();
    rec.lang = 'fr-FR';
    rec.interimResults = true;
    rec.onresult = (ev) => {
      let txt = '';
      for (let i = 0; i < ev.results.length; i += 1) {
        txt += `${ev.results[i][0]?.transcript || ''} `;
      }
      setVoiceTranscript(txt.trim());
    };
    rec.onerror = () => setVoiceListening(false);
    rec.onend = () => setVoiceListening(false);
    voiceRecRef.current = rec;
    setVoiceListening(true);
    rec.start();

    try {
      const res = await apiRequest<{ state: YamaMemoryState }>(
        '/api/professor/voice-session',
        { method: 'POST' }
      );
      if (res.state) onStateUpdate(res.state);
    } catch {
      // non-blocking
    }
  };

  // Progression stats
  const completedLessonsCount =
    lessons.filter((l) => l.completed).length + state.lecons_validees.length;
  const averageExerciseScore =
    attempts.length > 0
      ? Math.round(
          attempts.reduce((acc: number, a: ProfessorExerciseAttempt) => acc + a.score, 0) /
            attempts.length
        )
      : 0;
  const averageExamScore =
    examResults.length > 0
      ? Math.round(
          examResults.reduce((acc: number, r: ProfessorExamResult) => acc + r.score, 0) /
            examResults.length
        )
      : 0;

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-8 py-6">
      <div className="max-w-5xl mx-auto flex flex-col gap-6">
        {/* Identity Header — Professeur IA (Zéro gestion boutique) */}
        <section className="p-6 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-xs text-amber-400 font-semibold">
                <GraduationCap className="w-4 h-4" />
                <span>YAMA · Professeur IA &amp; Assistant Pédagogique</span>
              </div>
              <h1 className="font-display text-2xl font-bold text-slate-100">
                Académie Intelligente YAMA
              </h1>
              <p className="text-sm text-slate-400">
                Formation progressive par texte et par voix : IA, Big Data, Cybersécurité, Python, Marchés Financiers &amp; Économie.
              </p>
            </div>

            {/* Niveau selector */}
            <div className="flex items-center gap-1 p-1 bg-[#0B0F17] border border-slate-800 rounded-lg shrink-0 self-start">
              {LEVELS.map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => void updatePreference(undefined, lvl)}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                    activeLevel === lvl
                      ? 'bg-amber-500 text-[#0B0F17] font-semibold'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {lvl}
                </button>
              ))}
            </div>
          </div>

          {/* 6 Disciplines Selector */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            {SUBJECT_META.map((subj) => {
              const Icon = subj.icon;
              const isSelected = activeSubject === subj.id;
              return (
                <button
                  key={subj.id}
                  type="button"
                  onClick={() => void updatePreference(subj.id, undefined)}
                  className={`p-3 rounded-lg border text-left transition-colors space-y-1 ${
                    isSelected
                      ? 'bg-amber-500/10 border-amber-500/60 text-slate-100'
                      : 'bg-[#0B0F17] border-slate-800 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 ${
                      isSelected ? 'text-amber-400' : 'text-slate-500'
                    }`}
                  />
                  <div className="text-xs font-semibold truncate">
                    {subj.shortLabel}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Alerts */}
        {errorMsg && (
          <div
            role="alert"
            className="p-4 rounded-xl bg-red-500/10 border border-red-500/40 text-xs sm:text-sm text-red-200 flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2">
              <XCircle className="w-4 h-4 text-red-400 shrink-0" />
              <span>{errorMsg}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="text-xs underline text-red-300 hover:text-white"
            >
              Fermer
            </button>
          </div>
        )}
        {noticeMsg && (
          <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/40 text-xs sm:text-sm text-emerald-200 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>{noticeMsg}</span>
            </div>
            <button
              type="button"
              onClick={() => setNoticeMsg(null)}
              className="text-xs underline text-emerald-300 hover:text-white"
            >
              Fermer
            </button>
          </div>
        )}

        {/* 7 Explicit Pedagogical Spaces Navigation */}
        <nav
          aria-label="Espaces pédagogiques Professeur IA"
          className="flex flex-wrap items-center gap-1 p-1 bg-[#131A26] border border-slate-800 rounded-lg"
        >
          {SPACE_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = spaceTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSpaceTab(tab.id)}
                className={`flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-amber-500 text-[#0B0F17] font-semibold'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        {/* SPACE 1: MES COURS */}
        {spaceTab === 'cours' && (
          <section className="space-y-5">
            <div className="p-5 rounded-xl bg-[#131A26] border border-slate-800/90 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="space-y-1">
                <h2 className="font-display text-lg font-bold text-slate-100">
                  {currentSubjectMeta.label} · Niveau {activeLevel}
                </h2>
                <p className="text-xs text-slate-400">{currentSubjectMeta.desc}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={topicInput}
                  onChange={(e) => setTopicInput(e.target.value)}
                  placeholder="Thème précis (optionnel)…"
                  className="px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-700 text-xs text-slate-100 min-w-[200px]"
                />
                <button
                  type="button"
                  disabled={busyAction === 'course'}
                  onClick={() => void handleGenerateCourse()}
                  className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-[#0B0F17] text-xs font-bold flex items-center gap-2"
                >
                  {busyAction === 'course' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  <span>Créer un cours personnalisé</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {(subjectCourses.length > 0 ? subjectCourses : courses).map((course) => (
                <article
                  key={course.id}
                  className="p-5 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-4 flex flex-col justify-between"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2 text-xs font-mono">
                      <span className="text-amber-400 uppercase">{course.subject}</span>
                      <span className="text-slate-400">{course.level}</span>
                    </div>
                    <h3 className="font-display text-base font-bold text-slate-100">
                      {course.titre}
                    </h3>
                    <p className="text-xs text-slate-300 leading-relaxed">
                      {course.objectif}
                    </p>
                    <ul className="space-y-1.5 pt-1">
                      {course.modules.map((mod, idx) => (
                        <li
                          key={`${course.id}-mod-${idx}`}
                          className="text-xs text-slate-300 flex items-start gap-2"
                        >
                          <Layers className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                          <span>{mod}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-800">
                    <button
                      type="button"
                      onClick={() =>
                        onAskProfessor(
                          `Professeur YAMA, donne-moi le premier module du cours « ${course.titre} » (${course.level}) expliqué simplement avec un exemple concret.`,
                          currentSubjectMeta.chatMode
                        )
                      }
                      className="px-3 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-300 hover:bg-amber-500/25 text-xs font-semibold"
                    >
                      Démarrer avec le Professeur
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSpaceTab('lecons');
                        void updatePreference(course.subject, course.level);
                      }}
                      className="text-xs text-slate-400 hover:text-slate-100 underline"
                    >
                      Voir les leçons →
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        {/* SPACE 2: MES LEÇONS */}
        {spaceTab === 'lecons' && (
          <section className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl bg-[#131A26] border border-slate-800/90">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setLessonSubMode('multidomaine')}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold ${
                    lessonSubMode === 'multidomaine'
                      ? 'bg-amber-500 text-[#0B0F17]'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  Leçons {currentSubjectMeta.shortLabel} ({subjectLessons.length})
                </button>
                <button
                  type="button"
                  onClick={() => setLessonSubMode('cyber_quotidien')}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold ${
                    lessonSubMode === 'cyber_quotidien'
                      ? 'bg-amber-500 text-[#0B0F17]'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  Parcours Cybersécurité · Jour {state.jour_securite}
                </button>
              </div>

              {lessonSubMode === 'multidomaine' && (
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={topicInput}
                    onChange={(e) => setTopicInput(e.target.value)}
                    placeholder="Sujet de leçon souhaité…"
                    className="px-3 py-1.5 rounded-lg bg-[#0B0F17] border border-slate-700 text-xs text-slate-100"
                  />
                  <button
                    type="button"
                    disabled={busyAction === 'lesson'}
                    onClick={() => void handleGenerateLesson()}
                    className="px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-[#0B0F17] text-xs font-bold flex items-center gap-1.5"
                  >
                    {busyAction === 'lesson' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Plus className="w-3.5 h-3.5" />
                    )}
                    <span>Générer une leçon</span>
                  </button>
                </div>
              )}
            </div>

            {lessonSubMode === 'cyber_quotidien' ? (
              <CyberAcademyView
                state={state}
                onStateUpdate={onStateUpdate}
                onSpeakLesson={onSpeakLesson}
                onStopSpeaking={onStopSpeaking}
                speakingId={speakingId}
              />
            ) : (
              <div className="space-y-4">
                {(subjectLessons.length > 0 ? subjectLessons : lessons).map((lesson) => {
                  const audioId = `prof-lesson-${lesson.id}`;
                  const isThisSpeaking = speakingId === audioId;
                  return (
                    <article
                      key={lesson.id}
                      className="p-6 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 text-xs font-mono">
                            <span className="text-amber-400 uppercase">
                              {lesson.subject}
                            </span>
                            <span className="text-slate-600">·</span>
                            <span className="text-slate-400">{lesson.level}</span>
                            {lesson.completed && (
                              <span className="text-emerald-400 flex items-center gap-1">
                                <CheckCircle2 className="w-3.5 h-3.5" /> Validée
                              </span>
                            )}
                          </div>
                          <h3 className="font-display text-lg font-bold text-slate-100">
                            {lesson.titre}
                          </h3>
                          {lesson.structure_cours?.length > 0 && (
                            <p className="text-xs text-slate-400">
                              Plan : {lesson.structure_cours.join(' · ')}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              if (isThisSpeaking) {
                                onStopSpeaking();
                              } else {
                                onSpeakLesson(
                                  audioId,
                                  `${lesson.titre}. ${lesson.explication_simple}. Exemple concret : ${lesson.exemple_concret}`
                                );
                              }
                            }}
                            className={`px-3 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 ${
                              isThisSpeaking
                                ? 'bg-amber-500/15 border-amber-500/50 text-amber-300'
                                : 'bg-[#0B0F17] border-slate-700 text-slate-300 hover:border-amber-500/50'
                            }`}
                          >
                            {isThisSpeaking ? (
                              <Square className="w-3 h-3 fill-current" />
                            ) : (
                              <Volume2 className="w-3.5 h-3.5" />
                            )}
                            <span>{isThisSpeaking ? 'Arrêter' : 'Écouter'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              void handleSaveLessonToLibrary(
                                `Fiche : ${lesson.titre}`,
                                `${lesson.explication_simple}\n\nExemple : ${lesson.exemple_concret}`,
                                lesson.subject,
                                lesson.level
                              )
                            }
                            className="px-3 py-1.5 rounded-lg bg-[#0B0F17] border border-slate-700 text-xs text-slate-300 hover:text-amber-300 flex items-center gap-1.5"
                          >
                            <BookMarked className="w-3.5 h-3.5" />
                            <span>Enregistrer</span>
                          </button>
                        </div>
                      </div>

                      <div className="space-y-2">
                        <div className="text-xs font-semibold text-amber-400 uppercase">
                          Explication simple
                        </div>
                        <p className="text-sm text-slate-200 leading-relaxed">
                          {lesson.explication_simple}
                        </p>
                      </div>

                      <div className="p-4 rounded-lg bg-[#0B0F17] border border-slate-800 space-y-1.5">
                        <div className="text-xs font-semibold text-sky-400 uppercase">
                          Exemple concret
                        </div>
                        <p className="text-xs sm:text-sm font-mono text-slate-200 whitespace-pre-wrap">
                          {lesson.exemple_concret}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800">
                        <span className="text-xs text-slate-400 flex items-center gap-1.5">
                          <HelpCircle className="w-3.5 h-3.5 text-amber-400" />
                          Indice : {lesson.indice}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedLessonId(lesson.id);
                            setSelectedQuestion(lesson.exercice);
                            setSpaceTab('exercices');
                          }}
                          className="px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#0B0F17] text-xs font-bold"
                        >
                          Faire l&apos;exercice pratique →
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* SPACE 3: EXERCICES & CORRECTIONS */}
        {spaceTab === 'exercices' && (
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <form
              onSubmit={(e) => void handleEvaluateExercise(e)}
              className="lg:col-span-7 p-6 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-4"
            >
              <h2 className="font-display text-lg font-bold text-slate-100">
                Exercice pratique &amp; Correction intelligente
              </h2>
              <div className="space-y-1.5">
                <label className="text-xs text-slate-400">
                  Énoncé ({currentSubjectMeta.label} · {activeLevel})
                </label>
                <textarea
                  rows={3}
                  value={selectedQuestion || activeLesson?.exercice || ''}
                  onChange={(e) => {
                    setSelectedLessonId(undefined);
                    setSelectedQuestion(e.target.value);
                  }}
                  placeholder="Saisissez ou personnalisez une question d'exercice..."
                  className="w-full p-3 rounded-lg bg-[#0B0F17] border border-slate-800 text-sm text-slate-100"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="exo-answer" className="text-xs text-slate-400">
                  Votre réponse
                </label>
                <textarea
                  id="exo-answer"
                  rows={4}
                  value={exerciseAnswer}
                  onChange={(e) => setExerciseAnswer(e.target.value)}
                  placeholder="Rédigez votre raisonnement ou votre code Python/architecture ici..."
                  className="w-full p-3 rounded-lg bg-[#0B0F17] border border-slate-800 text-sm text-slate-100"
                />
              </div>

              <button
                type="submit"
                disabled={busyAction === 'exercise' || !exerciseAnswer.trim()}
                className="px-5 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-[#0B0F17] text-xs font-bold flex items-center gap-2"
              >
                {busyAction === 'exercise' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ClipboardCheck className="w-4 h-4" />
                )}
                <span>Soumettre pour correction</span>
              </button>

              {latestAttempt && (
                <div
                  className={`p-4 rounded-xl border space-y-2.5 ${
                    latestAttempt.valide
                      ? 'bg-emerald-500/10 border-emerald-500/40'
                      : 'bg-amber-500/10 border-amber-500/40'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs font-mono">
                    <span className="font-bold text-slate-100">
                      Note obtenue : {latestAttempt.score} / 100
                    </span>
                    <span
                      className={
                        latestAttempt.valide ? 'text-emerald-400' : 'text-amber-300'
                      }
                    >
                      {latestAttempt.valide ? 'VALIDÉ' : 'À REVOIR'}
                    </span>
                  </div>
                  <p className="text-xs sm:text-sm text-slate-100 leading-relaxed">
                    <strong>Correction :</strong> {latestAttempt.correction_detaillee}
                  </p>
                  <p className="text-xs text-slate-300 leading-relaxed border-t border-slate-700/60 pt-2">
                    <strong>Explication de la solution :</strong>{' '}
                    {latestAttempt.explication_solution}
                  </p>
                </div>
              )}
            </form>

            <div className="lg:col-span-5 p-5 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-3">
              <h3 className="font-display text-base font-semibold text-slate-100">
                Historique des corrections ({attempts.length})
              </h3>
              {attempts.length === 0 ? (
                <p className="text-xs text-slate-400">
                  Aucun exercice corrigé pour le moment. Répondez à l’exercice ci-contre pour obtenir une correction détaillée.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {attempts.slice(0, 8).map((att: ProfessorExerciseAttempt) => (
                    <div
                      key={att.id}
                      className="p-3 rounded-lg bg-[#0B0F17] border border-slate-800 space-y-1"
                    >
                      <div className="flex items-center justify-between text-[11px] font-mono">
                        <span className="text-amber-400 uppercase">
                          {att.subject} · {att.level}
                        </span>
                        <span
                          className={
                            att.valide ? 'text-emerald-400' : 'text-amber-300'
                          }
                        >
                          {att.score}/100
                        </span>
                      </div>
                      <p className="text-xs text-slate-200 line-clamp-2">
                        {att.question}
                      </p>
                      <p className="text-[11px] text-slate-400 line-clamp-2">
                        {att.correction_detaillee}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        {/* SPACE 4: EXAMENS */}
        {spaceTab === 'examens' && (
          <section className="space-y-6">
            <div className="p-6 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-bold text-slate-100">
                    Examen d&apos;évaluation ({currentSubjectMeta.label} · {activeLevel})
                  </h2>
                  <p className="text-xs text-slate-400">
                    4 questions notées sur 100 avec correction détaillée et suivi du niveau.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busyAction === 'exam-gen'}
                  onClick={() => void handleGenerateExam()}
                  className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-[#0B0F17] text-xs font-bold flex items-center gap-2"
                >
                  {busyAction === 'exam-gen' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Award className="w-3.5 h-3.5" />
                  )}
                  <span>Lancer un nouvel examen</span>
                </button>
              </div>

              {activeExam && (
                <form
                  onSubmit={(e) => void handleSubmitExam(e)}
                  className="space-y-4 pt-4 border-t border-slate-800"
                >
                  <h3 className="text-sm font-semibold text-amber-300">
                    {activeExam.titre}
                  </h3>
                  {activeExam.questions.map((q, idx) => (
                    <div
                      key={`exam-q-${idx}`}
                      className="p-4 rounded-lg bg-[#0B0F17] border border-slate-800 space-y-2"
                    >
                      <div className="flex items-center justify-between text-xs font-mono text-slate-400">
                        <span>Question {idx + 1}</span>
                        <span>25 pts</span>
                      </div>
                      <p className="text-sm text-slate-100">{q.question}</p>
                      <textarea
                        rows={3}
                        value={examAnswers[idx] || ''}
                        onChange={(e) =>
                          setExamAnswers((prev) => {
                            const next = [...prev];
                            next[idx] = e.target.value;
                            return next;
                          })
                        }
                        placeholder="Votre réponse..."
                        className="w-full p-2.5 rounded-lg bg-[#131A26] border border-slate-700 text-xs text-slate-100"
                      />
                    </div>
                  ))}
                  <button
                    type="submit"
                    disabled={busyAction === 'exam-submit'}
                    className="px-5 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-[#0B0F17] text-xs font-bold"
                  >
                    {busyAction === 'exam-submit'
                      ? 'Correction en cours…'
                      : 'Rendre la copie pour notation'}
                  </button>
                </form>
              )}

              {latestExamResult && (
                <div className="p-4 rounded-xl bg-[#0B0F17] border border-amber-500/40 space-y-2">
                  <div className="flex items-center justify-between text-xs font-mono">
                    <span className="text-amber-400 font-bold">
                      {latestExamResult.titre}
                    </span>
                    <span
                      className={
                        latestExamResult.score >= 60
                          ? 'text-emerald-400 font-bold'
                          : 'text-red-300 font-bold'
                      }
                    >
                      {latestExamResult.score}% · {latestExamResult.mention}
                    </span>
                  </div>
                  <p className="text-xs text-slate-200 whitespace-pre-wrap">
                    {latestExamResult.commentaire_prof}
                  </p>
                </div>
              )}

              {examResults.length > 0 && (
                <div className="space-y-2 pt-3 border-t border-slate-800">
                  <div className="text-xs font-semibold text-slate-300">
                    Copies corrigées ({examResults.length})
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {examResults.slice(0, 6).map((res) => (
                      <div
                        key={res.id}
                        className="p-3 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between font-mono">
                          <span className="text-amber-400 uppercase">
                            {res.subject} · {res.level}
                          </span>
                          <span
                            className={
                              res.score >= 60 ? 'text-emerald-400' : 'text-amber-300'
                            }
                          >
                            {res.score}% ({res.mention})
                          </span>
                        </div>
                        <div className="font-semibold text-slate-100">{res.titre}</div>
                        <p className="text-[11px] text-slate-400 line-clamp-2">
                          {res.commentaire_prof}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <CyberExamCalendar state={state} onStateUpdate={onStateUpdate} />
          </section>
        )}

        {/* SPACE 5: PROGRESSION */}
        {spaceTab === 'progression' && (
          <section className="space-y-6">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-4 rounded-xl bg-[#131A26] border border-slate-800/90">
                <div className="text-xs text-slate-400">Niveau actif</div>
                <div className="mt-1 text-xl font-display font-bold text-amber-400">
                  {activeLevel}
                </div>
                <div className="text-[11px] text-slate-500">
                  Cybersécurité : {state.niveau} (J{state.jour_securite})
                </div>
              </div>
              <div className="p-4 rounded-xl bg-[#131A26] border border-slate-800/90">
                <div className="text-xs text-slate-400">Leçons validées</div>
                <div className="mt-1 text-2xl font-mono font-bold text-emerald-400 tabular-nums">
                  {completedLessonsCount}
                </div>
                <div className="text-[11px] text-slate-500">
                  Sur l&apos;ensemble des modules
                </div>
              </div>
              <div className="p-4 rounded-xl bg-[#131A26] border border-slate-800/90">
                <div className="text-xs text-slate-400">Moyenne Exercices</div>
                <div className="mt-1 text-2xl font-mono font-bold text-sky-400 tabular-nums">
                  {averageExerciseScore}%
                </div>
                <div className="text-[11px] text-slate-500">
                  {attempts.length} exercice(s) corrigé(s)
                </div>
              </div>
              <div className="p-4 rounded-xl bg-[#131A26] border border-slate-800/90">
                <div className="text-xs text-slate-400">Moyenne Examens</div>
                <div className="mt-1 text-2xl font-mono font-bold text-slate-100 tabular-nums">
                  {averageExamScore}%
                </div>
                <div className="text-[11px] text-slate-500">
                  {examResults.length} examen(s) · {voiceCount} session(s) vocale(s)
                </div>
              </div>
            </div>

            <div className="p-6 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-4">
              <h2 className="font-display text-base font-bold text-slate-100">
                Maîtrise par discipline
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {SUBJECT_META.map((subj) => {
                  const Icon = subj.icon;
                  const subjCourses = courses.filter((c) => c.subject === subj.id).length;
                  const subjLessons = lessons.filter((l) => l.subject === subj.id).length;
                  const subjAttempts = attempts.filter(
                    (a: ProfessorExerciseAttempt) => a.subject === subj.id
                  );
                  const subjAvg =
                    subjAttempts.length > 0
                      ? Math.round(
                          subjAttempts.reduce(
                            (s: number, a: ProfessorExerciseAttempt) => s + a.score,
                            0
                          ) / subjAttempts.length
                        )
                      : 0;
                  const pct = Math.min(
                    100,
                    Math.max(15, subjCourses * 15 + subjLessons * 10 + Math.round(subjAvg / 4))
                  );
                  return (
                    <div
                      key={subj.id}
                      className="p-4 rounded-lg bg-[#0B0F17] border border-slate-800 space-y-2"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-100 flex items-center gap-2">
                          <Icon className="w-4 h-4 text-amber-400" />
                          {subj.label}
                        </span>
                        <span className="font-mono text-amber-400">{pct}%</span>
                      </div>
                      <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-amber-500"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {subjCourses} cours · {subjLessons} leçon(s) · {subjAttempts.length} exercice(s)
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        )}

        {/* SPACE 6: FORMATION VOCALE */}
        {spaceTab === 'vocale' && (
          <section className="p-6 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-100">
                  Studio de Formation Vocale · Professeur IA
                </h2>
                <p className="text-xs text-slate-400">
                  Posez une question à voix haute ou écoutez un cours oral personnalisé ({voiceCount} session(s) enregistrée(s)).
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleStartVoiceQuestion()}
                className={`px-4 py-2.5 rounded-lg text-xs font-bold flex items-center gap-2 ${
                  voiceListening
                    ? 'bg-red-500 text-white'
                    : 'bg-amber-500 hover:bg-amber-400 text-[#0B0F17]'
                }`}
              >
                {voiceListening ? (
                  <MicOff className="w-4 h-4" />
                ) : (
                  <Mic className="w-4 h-4" />
                )}
                <span>
                  {voiceListening ? 'Arrêter la dictée' : 'Parler au Professeur'}
                </span>
              </button>
            </div>

            <div className="space-y-3">
              <label className="text-xs text-slate-400">
                Question orale transcrite ou saisie directe
              </label>
              <textarea
                rows={3}
                value={voiceTranscript}
                onChange={(e) => setVoiceTranscript(e.target.value)}
                placeholder="Ex: Explique-moi simplement comment fonctionne un réseau de neurones ou la gestion du risque sur les marchés..."
                className="w-full p-3 rounded-lg bg-[#0B0F17] border border-slate-800 text-sm text-slate-100"
              />
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={!voiceTranscript.trim()}
                  onClick={() =>
                    onAskProfessor(
                      voiceTranscript.trim(),
                      currentSubjectMeta.chatMode
                    )
                  }
                  className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-[#0B0F17] text-xs font-bold"
                >
                  Envoyer au Professeur IA (réponse vocale)
                </button>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-800 space-y-2.5">
              <div className="text-xs font-semibold text-slate-300">
                Cours audio rapides par discipline
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {SUBJECT_META.map((subj) => {
                  const audioId = `voice-brief-${subj.id}`;
                  const activeVoice = speakingId === audioId;
                  return (
                    <button
                      key={subj.id}
                      type="button"
                      onClick={() => {
                        if (activeVoice) {
                          onStopSpeaking();
                        } else {
                          onSpeakLesson(
                            audioId,
                            `Bonjour, voici votre synthèse orale en ${subj.label}, niveau ${activeLevel}. ${subj.desc} Demandez-moi un cours détaillé ou un exercice pratique à tout moment.`
                          );
                        }
                      }}
                      className={`p-3 rounded-lg border text-left text-xs flex items-center justify-between gap-2 ${
                        activeVoice
                          ? 'bg-amber-500/15 border-amber-500/50 text-amber-300'
                          : 'bg-[#0B0F17] border-slate-800 text-slate-200 hover:border-slate-700'
                      }`}
                    >
                      <span className="font-medium truncate">{subj.label}</span>
                      {activeVoice ? (
                        <Square className="w-3.5 h-3.5 fill-current shrink-0" />
                      ) : (
                        <Volume2 className="w-4 h-4 text-amber-400 shrink-0" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>
        )}

        {/* SPACE 7: BIBLIOTHÈQUE DE CONNAISSANCES */}
        {spaceTab === 'bibliotheque' && (
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setLibFilterSubject('all')}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium ${
                    libFilterSubject === 'all'
                      ? 'bg-amber-500 text-[#0B0F17] font-semibold'
                      : 'bg-[#131A26] text-slate-400 hover:text-slate-100'
                  }`}
                >
                  Toutes ({library.length})
                </button>
                {SUBJECT_META.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setLibFilterSubject(s.id)}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium ${
                      libFilterSubject === s.id
                        ? 'bg-amber-500 text-[#0B0F17] font-semibold'
                        : 'bg-[#131A26] text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    {s.shortLabel}
                  </button>
                ))}
              </div>

              {library
                .filter(
                  (item) =>
                    libFilterSubject === 'all' || item.subject === libFilterSubject
                )
                .map((item: ProfessorLibraryItem) => {
                  const audioId = `lib-audio-${item.id}`;
                  const isItemSpeaking = speakingId === audioId;
                  return (
                    <article
                      key={item.id}
                      className="p-4 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="text-[11px] font-mono text-amber-400 uppercase">
                            {item.subject} · {item.level}
                          </div>
                          <h3 className="text-sm font-bold text-slate-100">
                            {item.titre}
                          </h3>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              isItemSpeaking
                                ? onStopSpeaking()
                                : onSpeakLesson(
                                    audioId,
                                    `${item.titre}. ${item.resume}`
                                  )
                            }
                            aria-label="Écouter la fiche"
                            className="p-1.5 rounded bg-[#0B0F17] border border-slate-700 text-slate-300 hover:text-amber-300"
                          >
                            {isItemSpeaking ? (
                              <Square className="w-3.5 h-3.5 fill-current" />
                            ) : (
                              <Volume2 className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteLibraryItem(item.id)}
                            aria-label="Supprimer la fiche"
                            className="p-1.5 rounded bg-[#0B0F17] border border-slate-700 text-slate-400 hover:text-red-400"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      <p className="text-xs text-slate-300 whitespace-pre-wrap leading-relaxed">
                        {item.resume}
                      </p>
                    </article>
                  );
                })}
            </div>

            <form
              onSubmit={(e) => void handleAddLibraryItem(e)}
              className="lg:col-span-5 p-5 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-4"
            >
              <h3 className="font-display text-base font-semibold text-slate-100 flex items-center gap-2">
                <BookMarked className="w-4 h-4 text-amber-400" />
                <span>Ajouter une fiche de connaissances</span>
              </h3>
              <div className="space-y-1.5">
                <label className="text-xs text-slate-400">Titre de la fiche</label>
                <input
                  type="text"
                  value={libTitre}
                  onChange={(e) => setLibTitre(e.target.value)}
                  placeholder="Ex: Formule du Ratio de Sharpe"
                  className="w-full px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-slate-100"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs text-slate-400">
                  Contenu synthétique ({currentSubjectMeta.shortLabel} · {activeLevel})
                </label>
                <textarea
                  rows={4}
                  value={libContenu}
                  onChange={(e) => setLibContenu(e.target.value)}
                  placeholder="Notez les définitions, formules ou extraits Python à retenir..."
                  className="w-full p-3 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-slate-100"
                />
              </div>
              <button
                type="submit"
                disabled={busyAction === 'lib-add' || !libTitre.trim() || !libContenu.trim()}
                className="w-full py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-[#0B0F17] text-xs font-bold"
              >
                Enregistrer dans la Bibliothèque
              </button>
            </form>
          </section>
        )}
      </div>
    </div>
  );
}
