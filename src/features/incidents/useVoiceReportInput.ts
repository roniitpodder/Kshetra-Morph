import { useCallback, useEffect, useRef, useState } from 'react';
import type { SupportedLanguage } from '../../domain/types';

export type VoiceRecorderStatus = 'idle' | 'recording' | 'processing' | 'error';
export type SupportedAudioMime =
  | 'audio/webm'
  | 'audio/wav'
  | 'audio/mp3'
  | 'audio/ogg'
  | 'audio/mp4';

interface SpeechRecognitionAlternativeLike {
  transcript?: string;
}

interface SpeechRecognitionResultLike {
  isFinal?: boolean;
  0?: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex?: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

const MAX_RECORDING_SEC = 30;

const SPEECH_LANG_MAP: Record<SupportedLanguage, string> = {
  auto: 'en-IN',
  en: 'en-IN',
  hi: 'hi-IN',
  bn: 'bn-IN',
  or: 'or-IN',
};

function normalizeAudioMime(rawMime: string): SupportedAudioMime {
  const base = rawMime.split(';')[0]?.trim().toLowerCase() ?? '';
  if (base === 'audio/mp4' || base === 'audio/m4a' || base === 'video/mp4') return 'audio/mp4';
  if (base === 'audio/ogg') return 'audio/ogg';
  if (base === 'audio/wav') return 'audio/wav';
  if (base === 'audio/mp3' || base === 'audio/mpeg') return 'audio/mp3';
  return 'audio/webm';
}

function chooseSupportedRecorderMime(): string | undefined {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return undefined;
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/ogg',
    'audio/mp4',
  ];
  return candidates.find((c) => MediaRecorder.isTypeSupported(c));
}

export function useVoiceReportInput(language: SupportedLanguage = 'auto') {
  const [status, setStatus] = useState<VoiceRecorderStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [remainingSec, setRemainingSec] = useState<number>(MAX_RECORDING_SEC);
  const [durationSec, setDurationSec] = useState<number>(0);
  const [transcript, setTranscript] = useState<string>('');
  const [audioBase64, setAudioBase64] = useState<string | undefined>(undefined);
  const [audioMimeType, setAudioMimeType] = useState<SupportedAudioMime | undefined>(undefined);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const startedAtRef = useRef<number>(0);

  const isSpeechApiAvailable =
    typeof window !== 'undefined' &&
    Boolean(
      (window as unknown as Record<string, unknown>).SpeechRecognition ||
        (window as unknown as Record<string, unknown>).webkitSpeechRecognition
    );
  const isRecorderAvailable =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== 'undefined';

  const cleanupHardware = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore stop errors if already ended
      }
      recognitionRef.current = null;
    }
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      cleanupHardware();
    };
  }, [cleanupHardware]);

  const stopRecording = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore
      }
      recognitionRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      setStatus('processing');
      try {
        mediaRecorderRef.current.stop();
      } catch {
        cleanupHardware();
        setStatus('idle');
      }
    } else {
      cleanupHardware();
      setStatus('idle');
    }
  }, [cleanupHardware]);

  const clearAudio = useCallback(() => {
    setAudioBase64(undefined);
    setAudioMimeType(undefined);
    setDurationSec(0);
    setError(null);
    if (status === 'error') setStatus('idle');
  }, [status]);

  const startRecording = useCallback(async () => {
    if (status === 'recording' || status === 'processing') return;
    setError(null);
    setAudioBase64(undefined);
    setAudioMimeType(undefined);
    setDurationSec(0);
    setRemainingSec(MAX_RECORDING_SEC);
    chunksRef.current = [];

    if (!isRecorderAvailable && !isSpeechApiAvailable) {
      setStatus('error');
      setError('Microphone capture is not supported in this browser. Type your message below.');
      return;
    }

    // Start MediaRecorder first if available so real audio bytes are captured
    if (isRecorderAvailable) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaStreamRef.current = stream;
        const chosenMime = chooseSupportedRecorderMime();
        const recorder = chosenMime
          ? new MediaRecorder(stream, { mimeType: chosenMime })
          : new MediaRecorder(stream);
        mediaRecorderRef.current = recorder;

        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            chunksRef.current.push(ev.data);
          }
        };

        recorder.onstop = () => {
          const elapsed = Math.max(
            1,
            Math.min(MAX_RECORDING_SEC, Math.round((Date.now() - startedAtRef.current) / 1000))
          );
          setDurationSec(elapsed);
          const rawMime = recorder.mimeType || chosenMime || 'audio/webm';
          const normalizedMime = normalizeAudioMime(rawMime);
          const blob = new Blob(chunksRef.current, { type: rawMime });
          cleanupHardware();

          if (blob.size === 0) {
            setStatus('idle');
            return;
          }
          if (blob.size > 1_900_000) {
            setError('Recording exceeded 1.9 MB limit; keep voice reports concise (under 30s).');
            setStatus('error');
            return;
          }

          const reader = new FileReader();
          reader.onloadend = () => {
            const res = typeof reader.result === 'string' ? reader.result : '';
            const base64 = res.includes(',') ? res.split(',')[1] : res;
            if (base64) {
              setAudioBase64(base64);
              setAudioMimeType(normalizedMime);
            }
            setStatus('idle');
          };
          reader.onerror = () => {
            setError('Could not encode recorded audio clip.');
            setStatus('error');
          };
          reader.readAsDataURL(blob);
        };

        startedAtRef.current = Date.now();
        recorder.start(250);
        setStatus('recording');

        timerRef.current = window.setInterval(() => {
          const elapsed = Math.floor((Date.now() - startedAtRef.current) / 1000);
          const left = Math.max(0, MAX_RECORDING_SEC - elapsed);
          setRemainingSec(left);
          if (left <= 0) {
            stopRecording();
          }
        }, 500);
      } catch (err) {
        cleanupHardware();
        const name = err instanceof Error ? err.name : '';
        const msg =
          name === 'NotAllowedError' || name === 'PermissionDeniedError'
            ? 'Microphone permission denied. Allow mic access or type your message below.'
            : name === 'NotFoundError'
              ? 'No microphone device found. Type your message below.'
              : 'Could not start microphone recording. Type your message below.';
        setError(msg);
        setStatus('error');
        return;
      }
    } else {
      startedAtRef.current = Date.now();
      setStatus('recording');
      timerRef.current = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - startedAtRef.current) / 1000);
        const left = Math.max(0, MAX_RECORDING_SEC - elapsed);
        setRemainingSec(left);
        if (left <= 0) {
          stopRecording();
        }
      }, 500);
    }

    // Best-effort browser Web Speech recognition in parallel for live transcript preview
    if (isSpeechApiAvailable) {
      try {
        const SpeechCtor = ((window as unknown as Record<string, unknown>).SpeechRecognition ||
          (window as unknown as Record<string, unknown>).webkitSpeechRecognition) as new () => SpeechRecognitionLike;
        const recog = new SpeechCtor();
        recog.lang = SPEECH_LANG_MAP[language] ?? 'en-IN';
        recog.interimResults = true;
        recog.continuous = true;
        recog.onresult = (ev) => {
          const parts: string[] = [];
          for (let i = 0; i < ev.results.length; i++) {
            const phrase = ev.results[i]?.[0]?.transcript;
            if (phrase) parts.push(phrase.trim());
          }
          const combined = parts.join(' ').trim();
          if (combined) setTranscript(combined);
        };
        recog.onerror = () => {
          // Non-fatal: MediaRecorder still captures raw audio for server-side Gemini transcription
        };
        recognitionRef.current = recog;
        recog.start();
      } catch {
        // Non-fatal
      }
    }
  }, [
    cleanupHardware,
    isRecorderAvailable,
    isSpeechApiAvailable,
    language,
    status,
    stopRecording,
  ]);

  return {
    status,
    error,
    remainingSec,
    durationSec,
    transcript,
    setTranscript,
    audioBase64,
    audioMimeType,
    isSpeechApiAvailable,
    isRecorderAvailable,
    startRecording,
    stopRecording,
    clearAudio,
  };
}
