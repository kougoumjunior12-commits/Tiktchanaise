import { useEffect, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  Send,
  Volume2,
  VolumeX,
  Square,
  Copy,
  Check,
  BookmarkPlus,
  RotateCcw,
  RefreshCw,
  Loader2,
  Radio,
} from 'lucide-react';
import { unlockSpeechSynthesis } from '../utils/voice';
import { apiRequest } from '../lib/apiRequest';
import type { ChatMessage, ChatMode } from '../types';

interface ChatViewProps {
  messages: ChatMessage[];
  mode: ChatMode;
  onChangeMode: (mode: ChatMode) => void;
  onSendMessage: (text: string, mode: ChatMode) => Promise<void>;
  onRetryLastMessage: () => Promise<void>;
  canRetry: boolean;
  onResetChat: () => Promise<void>;
  onSpeakMessage: (id: string, text: string) => void;
  onStopSpeaking: () => void;
  speakingId: string | null;
  autoSpeak: boolean;
  onToggleAutoSpeak: () => void;
  speechRate: number;
  onChangeSpeechRate: (rate: number) => void;
  isListening: boolean;
  onListeningChange: (listening: boolean) => void;
  isSending: boolean;
  errorMsg: string | null;
  onClearError: () => void;
  onSaveSnippet: (titre: string, contenu: string) => Promise<void>;
}

const MODE_LABELS: { id: ChatMode; label: string }[] = [
  { id: 'professeur', label: 'Professeur IA' },
  { id: 'cyber', label: 'Cybersécurité' },
  { id: 'code', label: 'Python & Code' },
  { id: 'strategie', label: 'Marchés & Économie' },
  { id: 'general', label: 'Assistant' },
];

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
  isFinal: boolean;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives?: number;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

function mapSpeechErrorMessage(code: string): string {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Permission microphone refusée. Autorisez l’accès au micro dans les paramètres de votre navigateur.';
    case 'no-speech':
      return 'Aucune parole détectée. Rapprochez-vous du micro et réessayez.';
    case 'audio-capture':
      return 'Aucun microphone fonctionnel détecté sur cet appareil.';
    case 'network':
      return 'Interruption réseau pendant la reconnaissance vocale. Vérifiez votre connexion.';
    case 'language-not-supported':
      return 'La langue française (fr-FR) n’est pas disponible pour la dictée sur cet appareil.';
    default:
      return `Erreur de reconnaissance vocale (${code}). Utilisez la saisie texte ou réessayez.`;
  }
}

export function ChatView({
  messages,
  mode,
  onChangeMode,
  onSendMessage,
  onRetryLastMessage,
  canRetry,
  onResetChat,
  onSpeakMessage,
  onStopSpeaking,
  speakingId,
  autoSpeak,
  onToggleAutoSpeak,
  speechRate,
  onChangeSpeechRate,
  isListening,
  onListeningChange,
  isSending,
  errorMsg,
  onClearError,
  onSaveSnippet,
}: ChatViewProps) {
  const [input, setInput] = useState('');
  const [autoSendVoice, setAutoSendVoice] = useState(true);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);

  const bottomRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const listeningLockRef = useRef(false);
  const manualAbortRef = useRef(false);
  const hadSpeechErrorRef = useRef(false);
  const activeRecSessionRef = useRef(0);
  const latestTranscriptRef = useRef('');
  const autoSendVoiceRef = useRef(autoSendVoice);
  const modeRef = useRef(mode);

  autoSendVoiceRef.current = autoSendVoice;
  modeRef.current = mode;

  const isSpeechRecSupported =
    typeof window !== 'undefined' &&
    Boolean(
      (window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown })
        .SpeechRecognition ||
        (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition
    );

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isSending]);

  // Monitor network connectivity interruptions during voice usage
  useEffect(() => {
    const handleOffline = () => {
      setIsOnline(false);
      if (listeningLockRef.current && recognitionRef.current) {
        manualAbortRef.current = true;
        recognitionRef.current.stop();
        listeningLockRef.current = false;
        onListeningChange(false);
        setMicError('Connexion Internet perdue. Écoute interrompue.');
      }
    };
    const handleOnline = () => {
      setIsOnline(true);
    };

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
      if (recognitionRef.current) {
        manualAbortRef.current = true;
        try {
          recognitionRef.current.abort?.();
        } catch {
          // ignore
        }
        recognitionRef.current = null;
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      listeningLockRef.current = false;
    };
  }, [onListeningChange]);

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isSending) return;
    if (autoSpeak) {
      unlockSpeechSynthesis();
    }
    setInput('');
    await onSendMessage(trimmed, mode);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSubmit();
    }
  };

  const stopListening = () => {
    manualAbortRef.current = false;
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    listeningLockRef.current = false;
    onListeningChange(false);
  };

  const startListening = async () => {
    setMicError(null);

    if (listeningLockRef.current || isListening) {
      return;
    }

    if (typeof window !== 'undefined' && !window.isSecureContext) {
      setMicError(
        'Le microphone nécessite une connexion sécurisée HTTPS (ou localhost).'
      );
      return;
    }

    if (!isOnline) {
      setMicError('Connexion Internet indisponible pour la reconnaissance vocale.');
      return;
    }

    // Stop any active YAMA speech and unlock Android audio during this user tap
    onStopSpeaking();
    unlockSpeechSynthesis();

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (SpeechRec) {
      try {
        const sessionId = ++activeRecSessionRef.current;
        const rec = new SpeechRec();
        rec.lang = 'fr-FR';
        rec.interimResults = true;
        rec.continuous = false;
        rec.maxAlternatives = 1;

        latestTranscriptRef.current = '';
        manualAbortRef.current = false;
        hadSpeechErrorRef.current = false;

        rec.onresult = (event) => {
          if (sessionId !== activeRecSessionRef.current) return;
          let finalPart = '';
          let interimPart = '';
          for (let i = 0; i < event.results.length; i++) {
            const res = event.results[i];
            const txt = res[0]?.transcript || '';
            if (res.isFinal) {
              finalPart += (finalPart ? ' ' : '') + txt.trim();
            } else {
              interimPart += (interimPart ? ' ' : '') + txt.trim();
            }
          }
          const cleaned = [finalPart, interimPart].filter(Boolean).join(' ').trim();
          latestTranscriptRef.current = cleaned;
          setInput(cleaned);
        };

        rec.onerror = (event) => {
          if (sessionId !== activeRecSessionRef.current) return;
          hadSpeechErrorRef.current = true;
          if (event.error === 'aborted' && manualAbortRef.current) {
            return;
          }
          setMicError(mapSpeechErrorMessage(event.error));
          listeningLockRef.current = false;
          onListeningChange(false);
          recognitionRef.current = null;
        };

        rec.onend = () => {
          if (sessionId !== activeRecSessionRef.current) return;
          const captured = latestTranscriptRef.current.trim();
          const hadError = hadSpeechErrorRef.current;
          listeningLockRef.current = false;
          onListeningChange(false);
          recognitionRef.current = null;

          if (!hadError && !manualAbortRef.current && captured && autoSendVoiceRef.current) {
            latestTranscriptRef.current = '';
            setInput('');
            void onSendMessage(captured, modeRef.current);
          }
        };

        listeningLockRef.current = true;
        recognitionRef.current = rec;
        // Called synchronously in click handler to preserve Android Chrome user activation
        rec.start();
        onListeningChange(true);
        return;
      } catch {
        listeningLockRef.current = false;
        onListeningChange(false);
        // Fall through to MediaRecorder fallback if Web Speech instantiation failed
      }
    }

    // Fallback for browsers without SpeechRecognition: MediaRecorder + /api/transcribe
    if (!navigator.mediaDevices?.getUserMedia) {
      setMicError(
        'Votre navigateur ne prend pas en charge la reconnaissance vocale. Utilisez Google Chrome ou la saisie texte.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        if (blob.size === 0) return;

        setIsTranscribing(true);
        try {
          const reader = new FileReader();
          const base64: string = await new Promise((resolve, reject) => {
            reader.onloadend = () => {
              const res = typeof reader.result === 'string' ? reader.result : '';
              const parts = res.split(',');
              resolve(parts[1] || '');
            };
            reader.onerror = () => reject(new Error('Lecture audio impossible'));
            reader.readAsDataURL(blob);
          });

          const data = await apiRequest<{ text?: string; error?: string }>(
            '/api/transcribe',
            {
              method: 'POST',
              body: JSON.stringify({
                audioBase64: base64,
                mimeType: recorder.mimeType || 'audio/webm',
              }),
            }
          );
          if (data.text) {
            const recognized = data.text.trim();
            if (autoSendVoiceRef.current && recognized) {
              setInput('');
              await onSendMessage(recognized, modeRef.current);
            } else {
              setInput((prev) => (prev ? `${prev} ${recognized}` : recognized));
            }
          }
        } catch (err: unknown) {
          setMicError(
            err instanceof Error ? err.message : 'Erreur de transcription vocale.'
          );
        } finally {
          setIsTranscribing(false);
        }
      };

      listeningLockRef.current = true;
      mediaRecorderRef.current = recorder;
      recorder.start();
      onListeningChange(true);
    } catch {
      listeningLockRef.current = false;
      onListeningChange(false);
      setMicError('Permission microphone refusée ou matériel absent.');
    }
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // ignore
    }
  };

  const handleSave = async (id: string, text: string) => {
    const firstLine = text.split('\n')[0].slice(0, 48) || 'Extrait YAMA';
    await onSaveSnippet(firstLine, text);
    setSavedId(id);
    setTimeout(() => setSavedId(null), 2000);
  };

  // Determine exact required visual state indicator
  const statusDisplay = (() => {
    if (isListening) {
      return {
        label: 'Écoute en cours',
        tone: 'text-red-300 border-red-500/40 bg-red-500/10',
        Icon: Radio,
      };
    }
    if (isSending) {
      return {
        label: 'YAMA réfléchit',
        tone: 'text-amber-300 border-amber-500/40 bg-amber-500/10',
        Icon: Loader2,
      };
    }
    if (speakingId !== null) {
      return {
        label: 'YAMA parle',
        tone: 'text-amber-300 border-amber-500/40 bg-amber-500/10',
        Icon: Volume2,
      };
    }
    if (!autoSpeak) {
      return {
        label: 'Voix désactivée',
        tone: 'text-slate-400 border-slate-800 bg-[#131A26]',
        Icon: VolumeX,
      };
    }
    return {
      label: isSpeechRecSupported ? 'Microphone prêt' : 'Micro prêt (secours)',
      tone: 'text-emerald-300 border-emerald-500/30 bg-emerald-500/10',
      Icon: Mic,
    };
  })();

  const StatusIcon = statusDisplay.Icon;

  const renderMessageContent = (msg: ChatMessage) => {
    const segments = msg.text.split(/(```[\s\S]*?```)/g);
    return segments.map((part, idx) => {
      if (part.startsWith('```') && part.endsWith('```')) {
        const inner = part.slice(3, -3);
        const firstNewline = inner.indexOf('\n');
        const lang = firstNewline !== -1 ? inner.slice(0, firstNewline).trim() : '';
        const code = firstNewline !== -1 ? inner.slice(firstNewline + 1) : inner;
        const blockId = `${msg.id}-code-${idx}`;

        return (
          <div
            key={blockId}
            className="my-3 rounded-lg border border-slate-800 bg-[#0B0F17] overflow-hidden"
          >
            <div className="flex items-center justify-between px-3 py-2 bg-[#111722] border-b border-slate-800 text-xs text-slate-400">
              <span className="font-mono">{lang || 'code'}</span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => void handleSave(blockId, code)}
                  className="flex items-center gap-1 hover:text-amber-400 transition-colors"
                >
                  {savedId === blockId ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                      <span className="text-emerald-400">Enregistré</span>
                    </>
                  ) : (
                    <>
                      <BookmarkPlus className="w-3.5 h-3.5" />
                      <span>Projets</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopy(blockId, code)}
                  className="flex items-center gap-1 hover:text-slate-100 transition-colors"
                >
                  {copiedId === blockId ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                      <span className="text-emerald-400">Copié</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copier</span>
                    </>
                  )}
                </button>
              </div>
            </div>
            <pre className="p-3.5 overflow-x-auto text-xs font-mono leading-relaxed text-slate-200">
              <code>{code}</code>
            </pre>
          </div>
        );
      }
      return (
        <p key={`${msg.id}-txt-${idx}`} className="whitespace-pre-wrap leading-relaxed">
          {part}
        </p>
      );
    });
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Contextual Mode Bar + Visual State Indicator */}
      <div className="px-4 sm:px-8 py-3 border-b border-slate-800/80 bg-[#0D121C] flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-1 p-1 bg-[#131A26] border border-slate-800 rounded-lg overflow-x-auto">
          {MODE_LABELS.map((item) => {
            const active = mode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onChangeMode(item.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-amber-500 text-[#0B0F17] font-semibold'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Required Visual Status Indicator */}
          <div
            role="status"
            aria-live="polite"
            className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap ${statusDisplay.tone}`}
          >
            <StatusIcon
              className={`w-3.5 h-3.5 shrink-0 ${isSending ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>{statusDisplay.label}</span>
          </div>

          {/* Mobile / Quick Voice Controls */}
          <button
            type="button"
            onClick={onToggleAutoSpeak}
            className={`lg:hidden flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap ${
              autoSpeak
                ? 'border-amber-500/40 text-amber-300 bg-amber-500/10'
                : 'border-slate-800 text-slate-400 bg-[#131A26]'
            }`}
          >
            {autoSpeak ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            <span>{autoSpeak ? 'Voix' : 'Muet'}</span>
          </button>

          {speakingId !== null && (
            <button
              type="button"
              onClick={onStopSpeaking}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-500/15 border border-red-500/40 text-red-300 hover:bg-red-500/25 text-xs font-semibold whitespace-nowrap"
            >
              <Square className="w-3 h-3 fill-current" />
              <span>Arrêter</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => void onResetChat()}
            className="flex items-center gap-2 px-3 py-1.5 text-xs font-medium text-slate-400 hover:text-slate-100 border border-slate-800 hover:border-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Nouvelle session</span>
          </button>
        </div>
      </div>

      {/* Chat Stream */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-6">
        <div className="max-w-3xl mx-auto flex flex-col gap-5">
          {messages.map((msg) => {
            const isYama = msg.role === 'yama';
            const isThisSpeaking = speakingId === msg.id;
            const parsedDate = new Date(msg.timestamp);
            const timeLabel = Number.isNaN(parsedDate.getTime())
              ? ''
              : parsedDate.toLocaleTimeString('fr-FR', {
                  hour: '2-digit',
                  minute: '2-digit',
                });

            return (
              <article
                key={msg.id}
                className={`flex flex-col max-w-[92%] sm:max-w-[82%] ${
                  isYama ? 'self-start' : 'self-end'
                }`}
              >
                <div
                  className={`px-4 py-3.5 rounded-xl border text-[15px] ${
                    isYama
                      ? 'bg-[#131A26] border-slate-800/90 text-slate-100'
                      : 'bg-[#1B2538] border-amber-500/30 text-slate-100'
                  }`}
                >
                  <div className="flex items-center justify-between gap-6 mb-2 text-xs text-slate-400">
                    <span
                      className={
                        isYama
                          ? 'font-semibold text-amber-400'
                          : 'font-semibold text-slate-300'
                      }
                    >
                      {isYama ? 'YAMA' : 'Roi'}
                    </span>
                    <div className="flex items-center gap-3">
                      <span className="font-mono tabular-nums">{timeLabel}</span>
                      {isYama && (
                        <button
                          type="button"
                          onClick={() => {
                            if (isThisSpeaking) {
                              onStopSpeaking();
                            } else {
                              unlockSpeechSynthesis();
                              onSpeakMessage(msg.id, msg.text);
                            }
                          }}
                          className="flex items-center gap-1.5 text-slate-300 hover:text-amber-400 transition-colors"
                          aria-label={
                            isThisSpeaking
                              ? 'Arrêter la lecture'
                              : 'Écouter le message'
                          }
                        >
                          {isThisSpeaking ? (
                            <>
                              <Square className="w-3 h-3 fill-amber-400 text-amber-400" />
                              <span className="text-amber-400 font-medium">Arrêter</span>
                            </>
                          ) : (
                            <>
                              <Volume2 className="w-3.5 h-3.5" />
                              <span>Écouter</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="space-y-2">{renderMessageContent(msg)}</div>
                </div>
              </article>
            );
          })}

          {isSending && (
            <div className="self-start flex items-center gap-2.5 px-4 py-3 rounded-xl bg-[#131A26] border border-slate-800 text-sm text-slate-300">
              <Loader2 className="w-4 h-4 text-amber-400 animate-spin" />
              <span>YAMA réfléchit à votre demande, Roi…</span>
            </div>
          )}

          <div ref={bottomRef} />
        </div>
      </div>

      {/* Error & Retry Notice (including HTTP 503) */}
      {(errorMsg || micError) && (
        <div className="px-4 sm:px-8 pb-2">
          <div className="max-w-3xl mx-auto flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-lg bg-red-500/10 border border-red-500/35 text-xs text-red-200">
            <span className="flex-1 min-w-[200px] leading-relaxed">
              {errorMsg || micError}
            </span>
            <div className="flex items-center gap-3 shrink-0">
              {errorMsg && canRetry && (
                <button
                  type="button"
                  disabled={isSending}
                  onClick={() => void onRetryLastMessage()}
                  className="px-3 py-1.5 rounded-md bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-[#0B0F17] font-semibold flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Réessayer</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  onClearError();
                  setMicError(null);
                }}
                className="text-red-300 hover:text-white underline"
              >
                Fermer
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Composer & Voice Controls */}
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="px-4 sm:px-8 py-3.5 border-t border-slate-800/90 bg-[#0E131D] shrink-0"
      >
        <div className="max-w-3xl mx-auto flex flex-col gap-2.5">
          {/* Quick Voice Options Row (mobile + desktop accessible) */}
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
            <label className="flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoSendVoice}
                onChange={(e) => setAutoSendVoice(e.target.checked)}
                className="rounded border-slate-700 bg-[#131A26] accent-amber-500"
              />
              <span>Envoyer automatiquement après la dictée vocale</span>
            </label>

            <div className="flex lg:hidden items-center gap-2">
              <span>Vitesse :</span>
              <select
                aria-label="Vitesse de lecture"
                value={speechRate}
                onChange={(e) => onChangeSpeechRate(parseFloat(e.target.value))}
                className="bg-[#131A26] border border-slate-800 rounded px-2 py-0.5 text-xs font-mono text-amber-400"
              >
                <option value={0.85}>0.85x</option>
                <option value={0.95}>0.95x</option>
                <option value={1.1}>1.10x</option>
                <option value={1.25}>1.25x</option>
              </select>
            </div>
          </div>

          <div className="flex items-end gap-2.5">
            {!isListening ? (
              <button
                type="button"
                onClick={() => void startListening()}
                disabled={isTranscribing}
                aria-label="Démarrer l'écoute vocale"
                className="h-11 px-3.5 rounded-lg border bg-[#131A26] border-slate-800 text-slate-200 hover:text-white hover:border-amber-500/60 flex items-center gap-2 text-sm font-medium transition-colors shrink-0"
              >
                {isTranscribing ? (
                  <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
                ) : (
                  <Mic className="w-4 h-4 text-amber-400" />
                )}
                <span className="hidden sm:inline">
                  {isTranscribing ? 'Transcription…' : "Démarrer l'écoute"}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={stopListening}
                aria-label="Arrêter l'écoute vocale"
                className="h-11 px-3.5 rounded-lg border bg-red-600 hover:bg-red-500 border-red-500 text-white flex items-center gap-2 text-sm font-semibold transition-colors shrink-0"
              >
                <MicOff className="w-4 h-4" />
                <span>Arrêter l&apos;écoute</span>
              </button>
            )}

            <textarea
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={
                isListening
                  ? 'Parlez en français, votre Professeur IA vous écoute…'
                  : 'Posez une question de cours ou demandez un exercice à YAMA Professeur IA…'
              }
              className="flex-1 min-h-[44px] max-h-36 px-4 py-2.5 rounded-lg bg-[#131A26] border border-slate-800 focus:border-amber-500/70 focus:outline-none text-sm text-slate-100 placeholder:text-slate-500 resize-y"
            />

            <button
              type="submit"
              disabled={!input.trim() || isSending}
              className="h-11 px-4 sm:px-5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 disabled:pointer-events-none text-[#0B0F17] text-sm font-semibold flex items-center gap-2 transition-colors shrink-0"
            >
              <Send className="w-4 h-4" />
              <span className="hidden sm:inline">Envoyer</span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
