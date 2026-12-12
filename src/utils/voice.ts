import { apiRequest } from '../lib/apiRequest';

export type VoiceEngine = 'browser' | 'gemini';

let currentAudio: HTMLAudioElement | null = null;
let sharedAudioContext: AudioContext | null = null;
let speechGenerationId = 0;
let speechKeepAliveTimer: number | null = null;
let speechStartWatchdog: number | null = null;
let speechUnlocked = false;
const audioCache = new Map<string, string>();

const FEMALE_VOICE_HINTS = [
  'denise',
  'julie',
  'hortense',
  'amélie',
  'amelie',
  'audrey',
  'aurélie',
  'aurelie',
  'céline',
  'celine',
  'léa',
  'lea',
  'virginie',
  'marie',
  'claire',
  'élise',
  'elise',
  'sylvie',
  'vivienne',
  'éloïse',
  'eloise',
  'brigitte',
  'charlotte',
  'female',
  'femme',
];

const MALE_VOICE_HINTS = [
  'henri',
  'thomas',
  'paul',
  'nicolas',
  'daniel',
  'rémi',
  'remi',
  'alain',
  'jacques',
  'guillaume',
  'male',
  'homme',
];

function clearTimers(): void {
  if (speechKeepAliveTimer !== null) {
    window.clearInterval(speechKeepAliveTimer);
    speechKeepAliveTimer = null;
  }
  if (speechStartWatchdog !== null) {
    window.clearTimeout(speechStartWatchdog);
    speechStartWatchdog = null;
  }
}

/**
 * Call synchronously inside a user tap/click on Android Chrome so both
 * Web Audio / HTMLAudio and speechSynthesis remain unlocked after async fetch().
 */
export function unlockSpeechSynthesis(): void {
  if (typeof window === 'undefined') return;

  // 1. Unlock AudioContext / HTMLAudio playback on Android Chrome
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      if (!sharedAudioContext) {
        sharedAudioContext = new AudioCtx();
      }
      if (sharedAudioContext.state === 'suspended') {
        void sharedAudioContext.resume();
      }
    }
  } catch {
    // ignore
  }

  if (speechUnlocked || !('speechSynthesis' in window)) return;

  // 2. Warm up speechSynthesis cleanly without blocking queue
  try {
    window.speechSynthesis.getVoices();
    if (!window.speechSynthesis.speaking && !window.speechSynthesis.pending) {
      const primer = new SpeechSynthesisUtterance('');
      primer.lang = 'fr-FR';
      primer.volume = 0;
      window.speechSynthesis.speak(primer);
    }
    speechUnlocked = true;
  } catch {
    // ignore
  }
}

export function selectBestFrenchVoice(
  voices: SpeechSynthesisVoice[]
): SpeechSynthesisVoice | null {
  const frenchVoices = voices.filter((v) =>
    v.lang.toLowerCase().replace('_', '-').startsWith('fr')
  );
  if (frenchVoices.length === 0) return null;

  const scoreVoice = (v: SpeechSynthesisVoice): number => {
    const name = v.name.toLowerCase();
    const lang = v.lang.toLowerCase().replace('_', '-');
    let score = 0;

    if (lang === 'fr-fr') score += 20;
    else if (lang.startsWith('fr')) score += 10;

    if (FEMALE_VOICE_HINTS.some((hint) => name.includes(hint))) {
      score += 50;
    }
    if (MALE_VOICE_HINTS.some((hint) => name.includes(hint))) {
      score -= 30;
    }
    if (name.includes('google') && !MALE_VOICE_HINTS.some((h) => name.includes(h))) {
      score += 15;
    }
    if (v.localService) score += 5;

    return score;
  };

  const sorted = [...frenchVoices].sort((a, b) => scoreVoice(b) - scoreVoice(a));
  return sorted[0] || null;
}

export function initSpeechVoices(
  onVoicesReady?: (selectedVoiceName: string | null) => void
): () => void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || !window.speechSynthesis) {
    onVoicesReady?.(null);
    return () => {};
  }

  const update = () => {
    try {
      const voices = window.speechSynthesis.getVoices();
      const best = selectBestFrenchVoice(voices);
      onVoicesReady?.(best ? `${best.name} (${best.lang})` : null);
    } catch {
      onVoicesReady?.(null);
    }
  };

  update();
  // Android Chrome sometimes populates voices slightly after initial mount
  const delayedCheck = window.setTimeout(update, 350);

  try {
    if (typeof window.speechSynthesis.addEventListener === 'function') {
      window.speechSynthesis.addEventListener('voiceschanged', update);
    } else {
      window.speechSynthesis.onvoiceschanged = update;
    }
  } catch {
    // ignore listener errors in restricted WebViews
  }

  return () => {
    window.clearTimeout(delayedCheck);
    try {
      if (typeof window.speechSynthesis?.removeEventListener === 'function') {
        window.speechSynthesis.removeEventListener('voiceschanged', update);
      } else if (window.speechSynthesis && window.speechSynthesis.onvoiceschanged === update) {
        window.speechSynthesis.onvoiceschanged = null;
      }
    } catch {
      // ignore
    }
  };
}

export function stopSpeaking(): void {
  speechGenerationId += 1;
  clearTimers();
  if (currentAudio) {
    currentAudio.onended = null;
    currentAudio.onerror = null;
    currentAudio.pause();
    currentAudio.currentTime = 0;
    currentAudio = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // ignore
    }
  }
}

function cleanTextForSpeech(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' Le bloc de code est affiché à l’écran. ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/[*_#>-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitIntoChunks(text: string, maxLength = 200): string[] {
  if (text.length <= maxLength) return [text];
  const sentences = text.match(/[^.!?]+[.!?]*/g) || [text];
  const chunks: string[] = [];
  let buffer = '';

  for (const raw of sentences) {
    const sentence = raw.trim();
    if (!sentence) continue;
    if (buffer && buffer.length + sentence.length + 1 > maxLength) {
      chunks.push(buffer);
      buffer = sentence;
    } else {
      buffer = buffer ? `${buffer} ${sentence}` : sentence;
    }
  }
  if (buffer) chunks.push(buffer);
  return chunks.length > 0 ? chunks : [text];
}

async function playGeminiTtsAudio(
  id: string,
  text: string,
  rate: number,
  genId: number,
  callbacks?: {
    onStart?: () => void;
    onEnd?: () => void;
    onError?: (msg: string) => void;
  }
): Promise<void> {
  try {
    let base64 = audioCache.get(id);
    if (!base64) {
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 18000);
      try {
        const data = await apiRequest<{
          audioBase64?: string;
          error?: string;
        }>('/api/tts', {
          method: 'POST',
          body: JSON.stringify({ text }),
          signal: controller.signal,
        });
        if (!data.audioBase64) {
          throw new Error(data.error || 'Synthèse vocale studio indisponible.');
        }
        base64 = data.audioBase64;
        audioCache.set(id, base64);
      } finally {
        window.clearTimeout(timeoutId);
      }
    }

    if (genId !== speechGenerationId) return;

    const audio = new Audio(`data:audio/wav;base64,${base64}`);
    audio.playbackRate = Math.min(1.5, Math.max(0.7, rate));
    currentAudio = audio;
    audio.onended = () => {
      if (genId !== speechGenerationId) return;
      if (currentAudio === audio) currentAudio = null;
      callbacks?.onEnd?.();
    };
    audio.onerror = () => {
      if (genId !== speechGenerationId) return;
      if (currentAudio === audio) currentAudio = null;
      callbacks?.onError?.('Lecture audio impossible dans ce navigateur.');
      callbacks?.onEnd?.();
    };
    await audio.play();
  } catch (err: unknown) {
    if (genId !== speechGenerationId) return;
    const message =
      err instanceof Error
        ? err.message
        : 'Impossible de lire l’audio. Appuyez sur Écouter.';
    callbacks?.onError?.(message);
    callbacks?.onEnd?.();
  }
}

export async function speakText(
  id: string,
  text: string,
  engine: VoiceEngine,
  rate = 0.95,
  callbacks?: {
    onStart?: () => void;
    onEnd?: () => void;
    onError?: (msg: string) => void;
  }
): Promise<void> {
  stopSpeaking();
  const genId = speechGenerationId;
  callbacks?.onStart?.();

  if (engine === 'gemini') {
    await playGeminiTtsAudio(id, text, rate, genId, callbacks);
    return;
  }

  speakWithBrowserOrFallback(id, text, rate, genId, callbacks);
}

function speakWithBrowserOrFallback(
  id: string,
  text: string,
  rate: number,
  genId: number,
  callbacks?: {
    onStart?: () => void;
    onEnd?: () => void;
    onError?: (msg: string) => void;
  }
): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || !window.speechSynthesis) {
    void playGeminiTtsAudio(id, text, rate, genId, callbacks);
    return;
  }

  const clean = cleanTextForSpeech(text);
  if (!clean) {
    callbacks?.onEnd?.();
    return;
  }

  let voices: SpeechSynthesisVoice[] = [];
  try {
    voices = window.speechSynthesis.getVoices();
  } catch {
    void playGeminiTtsAudio(id, text, rate, genId, callbacks);
    return;
  }
  const preferredVoice = selectBestFrenchVoice(voices);

  // If browser reports zero voices or no French voice at all, use server French WAV fallback
  if (voices.length > 0 && !preferredVoice) {
    void playGeminiTtsAudio(id, text, rate, genId, callbacks);
    return;
  }

  const chunks = splitIntoChunks(clean);
  const safeRate = Math.min(1.5, Math.max(0.7, rate));
  let index = 0;
  let firstChunkStarted = false;

  clearTimers();
  speechKeepAliveTimer = window.setInterval(() => {
    if (genId !== speechGenerationId) {
      clearTimers();
      return;
    }
    if (window.speechSynthesis.paused) {
      window.speechSynthesis.resume();
    }
  }, 5000);

  const speakNext = () => {
    if (genId !== speechGenerationId) {
      clearTimers();
      return;
    }
    if (index >= chunks.length) {
      clearTimers();
      callbacks?.onEnd?.();
      return;
    }

    const utterance = new SpeechSynthesisUtterance(chunks[index]);
    utterance.lang = 'fr-FR';
    utterance.rate = safeRate;
    utterance.pitch = 1.0;
    utterance.volume = 1.0;
    if (preferredVoice) {
      utterance.voice = preferredVoice;
    }

    utterance.onstart = () => {
      if (genId !== speechGenerationId) return;
      firstChunkStarted = true;
      if (speechStartWatchdog !== null) {
        window.clearTimeout(speechStartWatchdog);
        speechStartWatchdog = null;
      }
    };

    utterance.onend = () => {
      if (genId !== speechGenerationId) return;
      firstChunkStarted = true;
      index += 1;
      speakNext();
    };

    utterance.onerror = (event) => {
      if (genId !== speechGenerationId) return;
      clearTimers();
      if (event.error === 'interrupted' || event.error === 'canceled') {
        callbacks?.onEnd?.();
        return;
      }
      // If Android Chrome speechSynthesis blocks or fails, seamlessly try Gemini French audio
      if (
        event.error === 'not-allowed' ||
        event.error === 'synthesis-failed' ||
        event.error === 'audio-busy' ||
        event.error === 'language-unavailable' ||
        event.error === 'voice-unavailable'
      ) {
        void playGeminiTtsAudio(id, text, rate, genId, callbacks);
        return;
      }
      callbacks?.onError?.(`Erreur de synthèse vocale (${event.error}).`);
      callbacks?.onEnd?.();
    };

    window.speechSynthesis.speak(utterance);
  };

  // Watchdog: if Android Chrome silently ignores speechSynthesis.speak() without onstart after 1.3s,
  // cancel it and play audible French audio via Gemini TTS fallback so YAMA always speaks!
  speechStartWatchdog = window.setTimeout(() => {
    if (genId !== speechGenerationId || firstChunkStarted) return;
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
    clearTimers();
    void playGeminiTtsAudio(id, text, rate, genId, callbacks);
  }, 1300);

  // Speak synchronously inside the current call stack so Android Chrome preserves user gesture!
  speakNext();
}
