import { useCallback, useEffect, useRef, useState } from 'react';
import { requestVoiceTts, resolveAudioUrl } from '../services/api';
import type { VoiceTtsResponse, VoiceTtsScene } from '../types/dongchen';

export interface SpeakOptions {
  scene?: VoiceTtsScene;
  isMuted?: boolean;
  directAudioUrl?: string | null;
  onStart?: () => void;
  onEnd?: () => void;
  onBlocked?: () => void;
}

export interface AudioPlayerState {
  isPlaying: boolean;
  needsWake: boolean;
  audioUnlocked: boolean;
  lastTts: VoiceTtsResponse | null;
  playText: (text: string, options?: SpeakOptions) => Promise<'played' | 'degraded' | 'blocked' | 'cancelled'>;
  stop: () => void;
  wake: () => Promise<boolean>;
}

// 极短静音 WAV（用于用户点击“唤醒东辰”时在手势上下文中解锁浏览器音频播放策略）
const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

function estimateSubtitleMs(text: string): number {
  return Math.min(5200, Math.max(2200, text.trim().length * 145));
}

export function useAudioPlayer(): AudioPlayerState {
  const [isPlaying, setIsPlaying] = useState(false);
  const [needsWake, setNeedsWake] = useState(false);
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [lastTts, setLastTts] = useState<VoiceTtsResponse | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const runIdRef = useRef(0);
  const fallbackTimerRef = useRef<number | null>(null);
  const pendingResumeRef = useRef<(() => Promise<void>) | null>(null);

  const ensureAudio = useCallback((): HTMLAudioElement => {
    if (!audioRef.current) {
      const el = new Audio();
      el.preload = 'auto';
      audioRef.current = el;
    }
    return audioRef.current;
  }, []);

  const clearFallbackTimer = useCallback(() => {
    if (fallbackTimerRef.current !== null) {
      window.clearTimeout(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
  }, []);

  const stop = useCallback(() => {
    runIdRef.current += 1;
    clearFallbackTimer();
    pendingResumeRef.current = null;
    const el = audioRef.current;
    if (el) {
      el.onended = null;
      el.onerror = null;
      try {
        el.pause();
        el.currentTime = 0;
      } catch {
        // ignore audio reset error
      }
    }
    setIsPlaying(false);
  }, [clearFallbackTimer]);

  useEffect(() => {
    return () => {
      stop();
    };
  }, [stop]);

  const playUrl = useCallback(
    (
      url: string,
      runId: number,
      onStart?: () => void,
      onEnd?: () => void
    ): Promise<'played' | 'blocked' | 'error' | 'cancelled'> => {
      return new Promise((resolve) => {
        if (runIdRef.current !== runId) {
          resolve('cancelled');
          return;
        }
        const el = ensureAudio();
        el.onended = null;
        el.onerror = null;
        el.pause();
        el.src = url;

        const finish = (outcome: 'played' | 'error' | 'cancelled') => {
          el.onended = null;
          el.onerror = null;
          if (runIdRef.current === runId) {
            setIsPlaying(false);
            onEnd?.();
          }
          resolve(outcome);
        };

        el.onended = () => finish('played');
        el.onerror = () => finish('error');

        const startPromise = el.play();
        if (!startPromise) {
          setAudioUnlocked(true);
          setNeedsWake(false);
          setIsPlaying(true);
          onStart?.();
          return;
        }

        startPromise
          .then(() => {
            if (runIdRef.current !== runId) {
              el.pause();
              resolve('cancelled');
              return;
            }
            setAudioUnlocked(true);
            setNeedsWake(false);
            setIsPlaying(true);
            onStart?.();
          })
          .catch((err: unknown) => {
            el.onended = null;
            el.onerror = null;
            if (runIdRef.current !== runId) {
              resolve('cancelled');
              return;
            }
            const name = err instanceof DOMException ? err.name : '';
            if (name === 'NotAllowedError') {
              setNeedsWake(true);
              setIsPlaying(false);
              resolve('blocked');
            } else {
              setIsPlaying(false);
              resolve('error');
            }
          });
      });
    },
    [ensureAudio]
  );

  const runSubtitleCadence = useCallback(
    (
      text: string,
      runId: number,
      onStart?: () => void,
      onEnd?: () => void
    ): Promise<'degraded' | 'cancelled'> => {
      return new Promise((resolve) => {
        if (runIdRef.current !== runId) {
          resolve('cancelled');
          return;
        }
        setIsPlaying(true);
        onStart?.();
        clearFallbackTimer();
        fallbackTimerRef.current = window.setTimeout(() => {
          fallbackTimerRef.current = null;
          if (runIdRef.current !== runId) {
            resolve('cancelled');
            return;
          }
          setIsPlaying(false);
          onEnd?.();
          resolve('degraded');
        }, estimateSubtitleMs(text));
      });
    },
    [clearFallbackTimer]
  );

  const playText = useCallback(
    async (
      text: string,
      options: SpeakOptions = {}
    ): Promise<'played' | 'degraded' | 'blocked' | 'cancelled'> => {
      const cleaned = text.trim();
      if (!cleaned) return 'cancelled';

      stop();
      const runId = runIdRef.current;
      const { scene = 'chat', isMuted = false, directAudioUrl, onStart, onEnd, onBlocked } = options;

      if (isMuted) {
        return runSubtitleCadence(cleaned, runId, onStart, onEnd);
      }

      let audioUrl = resolveAudioUrl(directAudioUrl ?? null);
      if (!audioUrl) {
        try {
          const tts = await requestVoiceTts(cleaned, scene, true);
          if (runIdRef.current !== runId) return 'cancelled';
          setLastTts(tts);
          if (!tts.fallback_text_only && tts.audio_url) {
            audioUrl = resolveAudioUrl(tts.audio_url);
          }
        } catch {
          if (runIdRef.current !== runId) return 'cancelled';
        }
      }

      if (audioUrl) {
        const outcome = await playUrl(audioUrl, runId, onStart, onEnd);
        if (outcome === 'played' || outcome === 'cancelled') {
          return outcome;
        }
        if (outcome === 'blocked') {
          const targetUrl = audioUrl;
          pendingResumeRef.current = async () => {
            if (runIdRef.current !== runId) return;
            await playUrl(targetUrl, runId, onStart, onEnd);
          };
          onBlocked?.();
          return 'blocked';
        }
      }

      return runSubtitleCadence(cleaned, runId, onStart, onEnd);
    },
    [playUrl, runSubtitleCadence, stop]
  );

  const wake = useCallback(async (): Promise<boolean> => {
    const el = ensureAudio();
    try {
      if (pendingResumeRef.current) {
        const resume = pendingResumeRef.current;
        pendingResumeRef.current = null;
        setAudioUnlocked(true);
        setNeedsWake(false);
        await resume();
        return true;
      }

      // 无待播音频（例如无 Key 字幕降级模式）时，播放极短静音音频解锁浏览器自动播放权限
      const prevSrc = el.src;
      el.src = SILENT_WAV_DATA_URI;
      await el.play();
      el.pause();
      if (prevSrc && prevSrc !== SILENT_WAV_DATA_URI) {
        el.src = prevSrc;
      }
      setAudioUnlocked(true);
      setNeedsWake(false);
      return true;
    } catch {
      return false;
    }
  }, [ensureAudio]);

  return {
    isPlaying,
    needsWake,
    audioUnlocked,
    lastTts,
    playText,
    stop,
    wake
  };
}
