import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { TopBar } from './components/TopBar';
import { Sidebar } from './components/Sidebar';
import { ChatView } from './components/ChatView';
import { OfflineIndicator } from './components/OfflineIndicator';

const ProfessorAcademyView = lazy(() =>
  import('./components/ProfessorAcademyView').then((m) => ({
    default: m.ProfessorAcademyView,
  }))
);
const CodeProjectsView = lazy(() =>
  import('./components/CodeProjectsView').then((m) => ({
    default: m.CodeProjectsView,
  }))
);
const HardwareBridgeView = lazy(() =>
  import('./components/HardwareBridgeView').then((m) => ({
    default: m.HardwareBridgeView,
  }))
);
const DirectorView = lazy(() =>
  import('./components/DirectorView').then((m) => ({
    default: m.DirectorView,
  }))
);
import {
  initSpeechVoices,
  speakText,
  stopSpeaking,
  unlockSpeechSynthesis,
  type VoiceEngine,
} from './utils/voice';
import { ApiHttpError, apiRequest } from './lib/apiRequest';
import type { ChatMode, ProjectNote, ViewTab, YamaMemoryState } from './types';

const INITIAL_STATE: YamaMemoryState = {
  jour_securite: 1,
  niveau: 'Débutant',
  lecons_validees: [],
  historique: [
    {
      id: 'init-1',
      role: 'yama',
      text: "Bonjour. Je suis YAMA, votre Professeur IA et Assistant Pédagogique. Je vous forme en Intelligence Artificielle, Big Data, Cybersécurité, Programmation & Python, Marchés Financiers, Économie & Investissements, du niveau Débutant au niveau Expert. Quelle matière étudions-nous aujourd'hui ?",
      timestamp: new Date().toISOString(),
      mode: 'professeur',
    },
  ],
  notes_projets: [],
  lecons_cache: {},
  examens: [],
};

const MOBILE_TABS: { id: ViewTab; label: string }[] = [
  { id: 'dialogue', label: 'Dialogue' },
  { id: 'cyber', label: 'Professeur' },
  { id: 'code', label: 'Projets' },
  { id: 'hardware', label: 'Matériel' },
  { id: 'directeur', label: 'Admin' },
];

function normalizeClientMemoryState(raw: Partial<YamaMemoryState> | null | undefined): YamaMemoryState {
  if (!raw || typeof raw !== 'object') return INITIAL_STATE;
  return {
    ...INITIAL_STATE,
    ...raw,
    jour_securite:
      typeof raw.jour_securite === 'number' && raw.jour_securite >= 1
        ? raw.jour_securite
        : INITIAL_STATE.jour_securite,
    niveau: raw.niveau || INITIAL_STATE.niveau,
    lecons_validees: Array.isArray(raw.lecons_validees) ? raw.lecons_validees : [],
    historique:
      Array.isArray(raw.historique) && raw.historique.length > 0
        ? raw.historique
        : INITIAL_STATE.historique,
    notes_projets: Array.isArray(raw.notes_projets) ? raw.notes_projets : [],
    lecons_cache:
      raw.lecons_cache && typeof raw.lecons_cache === 'object' ? raw.lecons_cache : {},
    examens: Array.isArray(raw.examens) ? raw.examens : [],
  };
}

function TabLoadingFallback() {
  return (
    <div className="h-full w-full flex items-center justify-center p-8 text-sm text-slate-400">
      Chargement du module…
    </div>
  );
}

export default function App() {
  const [state, setState] = useState<YamaMemoryState>(INITIAL_STATE);
  const [activeTab, setActiveTab] = useState<ViewTab>('dialogue');
  const [chatMode, setChatMode] = useState<ChatMode>('professeur');
  const [autoSpeak, setAutoSpeak] = useState<boolean>(true);
  const [voiceEngine, setVoiceEngine] = useState<VoiceEngine>('browser');
  const [speechRate, setSpeechRate] = useState<number>(0.95);
  const [activeVoiceName, setActiveVoiceName] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [isListening, setIsListening] = useState<boolean>(false);
  const [isSending, setIsSending] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastFailedRequest, setLastFailedRequest] = useState<{
    text: string;
    mode: ChatMode;
  } | null>(null);

  const isSendingRef = useRef(false);

  useEffect(() => {
    const cleanupVoices = initSpeechVoices((voiceName) => {
      setActiveVoiceName(voiceName);
    });

    const load = async () => {
      try {
        const data = await apiRequest<YamaMemoryState>('/api/state');
        setState(normalizeClientMemoryState(data));
      } catch (err) {
        console.error('Impossible de charger la mémoire YAMA:', err);
      }
    };
    void load();

    return () => {
      cleanupVoices();
      stopSpeaking();
    };
  }, []);

  const handleSpeak = (id: string, text: string) => {
    unlockSpeechSynthesis();
    void speakText(id, text, voiceEngine, speechRate, {
      onStart: () => setSpeakingId(id),
      onEnd: () => setSpeakingId((cur) => (cur === id ? null : cur)),
      onError: (msg) => {
        setSpeakingId(null);
        setErrorMsg(msg);
      },
    });
  };

  const handleStopSpeaking = () => {
    stopSpeaking();
    setSpeakingId(null);
  };

  const handleToggleAutoSpeak = () => {
    unlockSpeechSynthesis();
    setAutoSpeak((prev) => {
      const next = !prev;
      if (!next) {
        handleStopSpeaking();
      }
      return next;
    });
  };

  const handleSendMessage = async (text: string, mode: ChatMode) => {
    const cleanText = text.trim();
    if (!cleanText || isSendingRef.current) return;

    // Unlock browser audio synchronously during user action (required on Chrome Android)
    if (autoSpeak && voiceEngine === 'browser') {
      unlockSpeechSynthesis();
    }

    handleStopSpeaking();
    isSendingRef.current = true;
    setIsSending(true);
    setErrorMsg(null);
    setLastFailedRequest(null);

    const optimisticId = `roi-temp-${Date.now()}`;
    setState((prev) => ({
      ...prev,
      historique: [
        ...prev.historique,
        {
          id: optimisticId,
          role: 'roi',
          text: cleanText,
          timestamp: new Date().toISOString(),
          mode,
        },
      ],
    }));

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 25000);

    try {
      const data = await apiRequest<{
        reply?: YamaMemoryState['historique'][number];
        state?: YamaMemoryState;
        error?: string;
        code?: number;
      }>('/api/chat', {
        method: 'POST',
        body: JSON.stringify({ message: cleanText, mode }),
        signal: controller.signal,
      });

      if (!data.state || !data.reply) {
        throw new Error(
          data.error || 'Réponse incomplète du serveur YAMA. Cliquez sur Réessayer, Roi.'
        );
      }

      setState(data.state);

      if (autoSpeak) {
        handleSpeak(data.reply.id, data.reply.text);
      }
    } catch (err: unknown) {
      setLastFailedRequest({ text: cleanText, mode });
      if (err instanceof DOMException && err.name === 'AbortError') {
        setErrorMsg(
          'La requête vers Gemini a expiré après 25 secondes. Vérifiez votre réseau et cliquez sur Réessayer, Roi.'
        );
      } else if (err instanceof ApiHttpError && (err.status === 503 || err.data.code === 503)) {
        setErrorMsg(
          err.message ||
            'Gemini est temporairement indisponible (Erreur 503). Cliquez sur Réessayer, Roi.'
        );
      } else {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Connexion interrompue avec Gemini. Cliquez sur Réessayer, Roi.'
        );
      }
      // Never pretend YAMA answered if the request failed; remove pending message cleanly
      setState((prev) => ({
        ...prev,
        historique: prev.historique.filter((m) => m.id !== optimisticId),
      }));
    } finally {
      window.clearTimeout(timeoutId);
      isSendingRef.current = false;
      setIsSending(false);
    }
  };

  const handleRetryLastMessage = async () => {
    if (!lastFailedRequest || isSendingRef.current) return;
    const { text, mode } = lastFailedRequest;
    await handleSendMessage(text, mode);
  };

  const handleQuickPrompt = (prompt: string, mode: ChatMode) => {
    unlockSpeechSynthesis();
    setActiveTab('dialogue');
    setChatMode(mode);
    void handleSendMessage(prompt, mode);
  };

  const handleResetChat = async () => {
    handleStopSpeaking();
    setLastFailedRequest(null);
    setErrorMsg(null);
    try {
      const data = await apiRequest<YamaMemoryState>('/api/reset-chat', {
        method: 'POST',
      });
      setState(data);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Impossible de réinitialiser la session.'
      );
    }
  };

  const handleCreateNote = async (
    titre: string,
    categorie: ProjectNote['categorie'],
    contenu: string
  ) => {
    try {
      const data = await apiRequest<{ state: YamaMemoryState }>('/api/notes', {
        method: 'POST',
        body: JSON.stringify({ titre, categorie, contenu }),
      });
      setState(data.state);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur sauvegarde note.');
    }
  };

  const handleDeleteNote = async (id: string) => {
    try {
      const data = await apiRequest<{ state: YamaMemoryState }>(
        `/api/notes/${encodeURIComponent(id)}`,
        { method: 'DELETE' }
      );
      setState(data.state);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur suppression note.');
    }
  };

  return (
    <div className="h-screen w-screen flex flex-col bg-[#0B0F17] text-slate-100 overflow-hidden">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onLaunchDailyLesson={() => setActiveTab('cyber')}
        jourSecurite={state.jour_securite}
      />

      {/* Mobile Secondary Navigation Strip */}
      <div className="flex md:hidden items-center justify-around border-b border-slate-800/90 bg-[#0E131D] px-2 py-1.5 shrink-0">
        {MOBILE_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
              activeTab === tab.id
                ? 'bg-amber-500 text-[#0B0F17] font-semibold'
                : 'text-slate-400'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="flex flex-1 min-h-0">
        <Sidebar
          jourSecurite={state.jour_securite}
          niveau={state.niveau}
          leconsValidees={state.lecons_validees}
          autoSpeak={autoSpeak}
          onToggleAutoSpeak={handleToggleAutoSpeak}
          voiceEngine={voiceEngine}
          onChangeVoiceEngine={(eng) => {
            handleStopSpeaking();
            setVoiceEngine(eng);
          }}
          speechRate={speechRate}
          onChangeSpeechRate={setSpeechRate}
          activeVoiceName={activeVoiceName}
          isSpeaking={speakingId !== null}
          onStopSpeaking={handleStopSpeaking}
          onQuickPrompt={handleQuickPrompt}
        />

        <main className="flex-1 min-w-0 min-h-0 bg-[#0B0F17]">
          {activeTab === 'dialogue' && (
            <ChatView
              messages={state.historique}
              mode={chatMode}
              onChangeMode={setChatMode}
              onSendMessage={handleSendMessage}
              onRetryLastMessage={handleRetryLastMessage}
              canRetry={lastFailedRequest !== null}
              onResetChat={handleResetChat}
              onSpeakMessage={handleSpeak}
              onStopSpeaking={handleStopSpeaking}
              speakingId={speakingId}
              autoSpeak={autoSpeak}
              onToggleAutoSpeak={handleToggleAutoSpeak}
              speechRate={speechRate}
              onChangeSpeechRate={setSpeechRate}
              isListening={isListening}
              onListeningChange={setIsListening}
              isSending={isSending}
              errorMsg={errorMsg}
              onClearError={() => {
                setErrorMsg(null);
                setLastFailedRequest(null);
              }}
              onSaveSnippet={async (titre, contenu) => {
                await handleCreateNote(titre, 'Yama Shop', contenu);
              }}
            />
          )}

          <Suspense fallback={<TabLoadingFallback />}>
            {activeTab === 'cyber' && (
              <ProfessorAcademyView
                state={state}
                onStateUpdate={setState}
                onSpeakLesson={handleSpeak}
                onStopSpeaking={handleStopSpeaking}
                speakingId={speakingId}
                onAskProfessor={(prompt, mode) => handleQuickPrompt(prompt, mode)}
              />
            )}

            {activeTab === 'code' && (
              <CodeProjectsView
                notes={state.notes_projets}
                strategyDashboard={state.strategy_dashboard}
                onStrategySaved={setState}
                onCreateNote={handleCreateNote}
                onDeleteNote={handleDeleteNote}
                onAskYamaCode={(prompt, mode) => handleQuickPrompt(prompt, mode)}
              />
            )}

            {activeTab === 'hardware' && <HardwareBridgeView />}

            {activeTab === 'directeur' && (
              <DirectorView
                onSpeakReport={handleSpeak}
                onStopSpeaking={handleStopSpeaking}
                speakingId={speakingId}
                onAskYamaSecurity={(prompt) => handleQuickPrompt(prompt, 'cyber')}
              />
            )}
          </Suspense>
        </main>
      </div>
      <OfflineIndicator />
    </div>
  );
}
