import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  cancelVoiceJobs,
  completeVoiceJob,
  dispatchVoice,
  requestVoiceTts,
  resolveAudioUrl,
  testVoiceConnection
} from '../services/api';
import type {
  VoiceDispatchItem,
  VoiceDispatchScene,
  VoiceDispatchWsEvent,
  VoiceTestResponse,
  VoiceTtsResponse,
  VoiceTtsScene
} from '../types/dongchen';

export interface SpeakOptions {
  scene?: VoiceDispatchScene;
  isMuted?: boolean;
  directAudioUrl?: string | null;
  interrupt?: boolean;
  respectDnd?: boolean;
  onStart?: () => void;
  onEnd?: () => void;
  onBlocked?: () => void;
}

export interface SpeakBatchOptions {
  scene?: VoiceDispatchScene;
  isMuted?: boolean;
  interrupt?: boolean;
  respectDnd?: boolean;
  onLineStart?: (line: string, index: number, total: number) => void;
  onStart?: () => void;
  onEnd?: () => void;
  onBlocked?: () => void;
}

export interface AudioPlayerState {
  isPlaying: boolean;
  needsWake: boolean;
  audioUnlocked: boolean;
  lastTts: VoiceTtsResponse | null;
  activeJobId: string | null;
  playText: (
    text: string,
    options?: SpeakOptions
  ) => Promise<'played' | 'degraded' | 'blocked' | 'cancelled'>;
  playBatch: (
    lines: string[],
    options?: SpeakBatchOptions
  ) => Promise<'played' | 'degraded' | 'blocked' | 'cancelled'>;
  auditionVoice: (
    text?: string,
    isMuted?: boolean
  ) => Promise<VoiceTestResponse>;
  handleDispatcherEvent: (event: VoiceDispatchWsEvent) => void;
  stop: (notifyBackend?: boolean) => void;
  wake: () => Promise<boolean>;
}

// 极短静音 WAV（用于用户点击“唤醒东辰”时在手势上下文中解锁浏览器音频播放策略）
const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

function estimateSubtitleMs(text: string): number {
  return Math.min(5200, Math.max(2200, text.trim().length * 145));
}

function toVoiceTtsScene(scene: VoiceDispatchScene): VoiceTtsScene {
  return scene === 'audition' ? 'greeting' : scene;
}

export function useAudioPlayer(): AudioPlayerState {
  const [isPlaying, setIsPlaying] = useState(false);
  const [needsWake, setNeedsWake] = useState(false);
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [lastTts, setLastTts] = useState<VoiceTtsResponse | null>(null);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const runIdRef = useRef(0);
  const fallbackTimerRef = useRef<number | null>(null);
  const pendingResumeRef = useRef<(() => Promise<void>) | null>(null);
  const activeJobIdRef = useRef<string | null>(null);

  // 后端多句预合成缓存表（由 WebSocket voice_dispatch.prefetch_ready 实时填充）
  const prefetchedItemsRef = useRef<Map<string, Map<number, VoiceDispatchItem>>>(
    new Map()
  );
  const prefetchWaitersRef = useRef<
    Map<string, Array<(item: VoiceDispatchItem) => void>>
  >(new Map());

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

  const clearPrefetchState = useCallback(() => {
    prefetchedItemsRef.current.clear();
    prefetchWaitersRef.current.clear();
  }, []);

  const stop = useCallback(
    (notifyBackend = false) => {
      const prevJobId = activeJobIdRef.current;
      runIdRef.current += 1;
      clearFallbackTimer();
      pendingResumeRef.current = null;
      activeJobIdRef.current = null;
      setActiveJobId(null);
      clearPrefetchState();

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

      if (notifyBackend && prevJobId) {
        void cancelVoiceJobs({ job_id: prevJobId }).catch(() => {});
      }
    },
    [clearFallbackTimer, clearPrefetchState]
  );

  useEffect(() => {
    return () => {
      stop(false);
    };
  }, [stop]);

  const waitForPrefetchedItem = useCallback(
    (
      jobId: string,
      index: number,
      timeoutMs = 2600
    ): Promise<VoiceDispatchItem | null> => {
      const existing = prefetchedItemsRef.current.get(jobId)?.get(index);
      if (existing && existing.status === 'ready') {
        return Promise.resolve(existing);
      }
      const key = `${jobId}:${index}`;
      return new Promise((resolve) => {
        let settled = false;
        const finish = (item: VoiceDispatchItem | null) => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          resolve(item);
        };
        const timer = window.setTimeout(() => finish(null), timeoutMs);
        const list = prefetchWaitersRef.current.get(key) ?? [];
        list.push((item) => finish(item));
        prefetchWaitersRef.current.set(key, list);
      });
    },
    []
  );

  const handleDispatcherEvent = useCallback(
    (event: VoiceDispatchWsEvent) => {
      if (
        event.event === 'prefetch_ready' &&
        event.job_id &&
        typeof event.index === 'number' &&
        event.item
      ) {
        let bucket = prefetchedItemsRef.current.get(event.job_id);
        if (!bucket) {
          bucket = new Map();
          prefetchedItemsRef.current.set(event.job_id, bucket);
        }
        bucket.set(event.index, event.item);
        const key = `${event.job_id}:${event.index}`;
        const waiters = prefetchWaitersRef.current.get(key);
        if (waiters) {
          prefetchWaitersRef.current.delete(key);
          for (const resolve of waiters) {
            resolve(event.item);
          }
        }
        return;
      }

      if (
        event.event === 'cancelled' &&
        event.job_id &&
        activeJobIdRef.current === event.job_id
      ) {
        stop(false);
        return;
      }

      if (event.event === 'mute_changed' && event.muted) {
        stop(false);
      }
    },
    [stop]
  );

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

      stop(false);
      const runId = runIdRef.current;
      const {
        scene = 'chat',
        isMuted = false,
        directAudioUrl,
        interrupt,
        respectDnd = false,
        onStart,
        onEnd,
        onBlocked
      } = options;

      if (isMuted) {
        return runSubtitleCadence(cleaned, runId, onStart, onEnd);
      }

      let audioUrl = resolveAudioUrl(directAudioUrl ?? null);
      let dispatchedJobId: string | null = null;

      if (!audioUrl) {
        try {
          const dispatched = await dispatchVoice({
            lines: [cleaned],
            scene,
            interrupt,
            allow_cache: true,
            respect_dnd: respectDnd
          });
          if (runIdRef.current !== runId) return 'cancelled';

          dispatchedJobId = dispatched.job_id;
          activeJobIdRef.current = dispatchedJobId;
          setActiveJobId(dispatchedJobId);

          const first = dispatched.items[0];
          if (first) {
            setLastTts({
              text: first.text,
              scene: toVoiceTtsScene(scene),
              voice_id: first.voice_id ?? 'male-qn-jingying',
              speed: first.speed ?? 1.0,
              pitch: first.pitch ?? 0,
              hash: first.hash ?? '',
              clipped: Boolean(first.clipped),
              audio_url: first.audio_url ?? null,
              cached: Boolean(first.cached),
              chars_used: first.chars_used ?? 0,
              degraded: Boolean(first.degraded || dispatched.suppressed),
              fallback_text_only: Boolean(
                first.fallback_text_only || dispatched.suppressed
              ),
              engine: first.engine ?? 'text',
              reason: first.reason ?? dispatched.reason ?? null
            });
            if (
              !dispatched.suppressed &&
              !first.fallback_text_only &&
              first.audio_url
            ) {
              audioUrl = resolveAudioUrl(first.audio_url);
            }
          }
        } catch {
          try {
            const tts = await requestVoiceTts(
              cleaned,
              toVoiceTtsScene(scene),
              true
            );
            if (runIdRef.current !== runId) return 'cancelled';
            setLastTts(tts);
            if (!tts.fallback_text_only && tts.audio_url) {
              audioUrl = resolveAudioUrl(tts.audio_url);
            }
          } catch {
            if (runIdRef.current !== runId) return 'cancelled';
          }
        }
      }

      const markComplete = () => {
        if (dispatchedJobId && activeJobIdRef.current === dispatchedJobId) {
          activeJobIdRef.current = null;
          setActiveJobId(null);
          void completeVoiceJob(dispatchedJobId).catch(() => {});
        }
      };

      if (audioUrl) {
        const outcome = await playUrl(audioUrl, runId, onStart, () => {
          markComplete();
          onEnd?.();
        });
        if (outcome === 'played' || outcome === 'cancelled') {
          return outcome;
        }
        if (outcome === 'blocked') {
          const targetUrl = audioUrl;
          pendingResumeRef.current = async () => {
            if (runIdRef.current !== runId) return;
            await playUrl(targetUrl, runId, onStart, () => {
              markComplete();
              onEnd?.();
            });
          };
          onBlocked?.();
          return 'blocked';
        }
      }

      return runSubtitleCadence(cleaned, runId, onStart, () => {
        markComplete();
        onEnd?.();
      });
    },
    [playUrl, runSubtitleCadence, stop]
  );

  const playBatch = useCallback(
    async (
      rawLines: string[],
      options: SpeakBatchOptions = {}
    ): Promise<'played' | 'degraded' | 'blocked' | 'cancelled'> => {
      const lines = rawLines.map((x) => x.trim()).filter(Boolean);
      if (lines.length === 0) return 'cancelled';

      stop(false);
      const runId = runIdRef.current;
      const {
        scene = 'briefing',
        isMuted = false,
        interrupt = true,
        respectDnd = false,
        onLineStart,
        onStart,
        onEnd,
        onBlocked
      } = options;

      if (isMuted) {
        for (let i = 0; i < lines.length; i++) {
          if (runIdRef.current !== runId) return 'cancelled';
          onLineStart?.(lines[i], i, lines.length);
          const res = await runSubtitleCadence(
            lines[i],
            runId,
            i === 0 ? onStart : undefined,
            i === lines.length - 1 ? onEnd : undefined
          );
          if (res === 'cancelled') return 'cancelled';
        }
        return 'degraded';
      }

      let dispatchedJobId: string | null = null;
      let initialItems: VoiceDispatchItem[] = lines.map((line) => ({
        status: 'pending',
        text: line,
        audio_url: null
      }));
      let suppressed = false;

      try {
        const dispatched = await dispatchVoice({
          lines,
          scene,
          interrupt,
          allow_cache: true,
          respect_dnd: respectDnd
        });
        if (runIdRef.current !== runId) return 'cancelled';
        dispatchedJobId = dispatched.job_id;
        activeJobIdRef.current = dispatchedJobId;
        setActiveJobId(dispatchedJobId);
        suppressed = dispatched.suppressed;
        initialItems = dispatched.items;

        if (dispatchedJobId && dispatched.items.length > 0) {
          const bucket = new Map<number, VoiceDispatchItem>();
          dispatched.items.forEach((item, idx) => {
            if (item.status === 'ready') {
              bucket.set(idx, item);
            }
          });
          prefetchedItemsRef.current.set(dispatchedJobId, bucket);
        }
      } catch {
        if (runIdRef.current !== runId) return 'cancelled';
      }

      const playFromIndex = async (
        startIndex: number
      ): Promise<'played' | 'degraded' | 'blocked' | 'cancelled'> => {
        let hadRealAudio = false;

        for (let i = startIndex; i < lines.length; i++) {
          if (runIdRef.current !== runId) return 'cancelled';
          const text = initialItems[i]?.text || lines[i];
          onLineStart?.(text, i, lines.length);

          let item: VoiceDispatchItem | null =
            (dispatchedJobId
              ? prefetchedItemsRef.current.get(dispatchedJobId)?.get(i)
              : null) ?? initialItems[i] ?? null;

          if (
            !suppressed &&
            dispatchedJobId &&
            (!item || item.status !== 'ready')
          ) {
            item = await waitForPrefetchedItem(dispatchedJobId, i, 2800);
            if (runIdRef.current !== runId) return 'cancelled';
          }

          let audioUrl =
            !suppressed && item && !item.fallback_text_only && item.audio_url
              ? resolveAudioUrl(item.audio_url)
              : null;

          // 如果后台预合成尚未完成且未静默，回退按单句拉取缓存/合成
          if (!suppressed && !audioUrl && (!item || item.status !== 'ready')) {
            try {
              const tts = await requestVoiceTts(
                text,
                i === 0 && scene === 'briefing'
                  ? 'greeting'
                  : toVoiceTtsScene(scene),
                true
              );
              if (runIdRef.current !== runId) return 'cancelled';
              setLastTts(tts);
              if (!tts.fallback_text_only && tts.audio_url) {
                audioUrl = resolveAudioUrl(tts.audio_url);
              }
            } catch {
              if (runIdRef.current !== runId) return 'cancelled';
            }
          }

          const isLast = i === lines.length - 1;
          if (audioUrl) {
            const outcome = await playUrl(
              audioUrl,
              runId,
              i === startIndex ? onStart : undefined,
              isLast ? onEnd : undefined
            );
            if (outcome === 'played') {
              hadRealAudio = true;
              continue;
            }
            if (outcome === 'cancelled') {
              return 'cancelled';
            }
            if (outcome === 'blocked') {
              const resumeIdx = i;
              pendingResumeRef.current = async () => {
                if (runIdRef.current !== runId) return;
                await playFromIndex(resumeIdx);
              };
              onBlocked?.();
              return 'blocked';
            }
          }

          const fallback = await runSubtitleCadence(
            text,
            runId,
            i === startIndex ? onStart : undefined,
            isLast ? onEnd : undefined
          );
          if (fallback === 'cancelled') return 'cancelled';
        }

        if (dispatchedJobId && activeJobIdRef.current === dispatchedJobId) {
          activeJobIdRef.current = null;
          setActiveJobId(null);
          void completeVoiceJob(dispatchedJobId).catch(() => {});
        }
        return hadRealAudio ? 'played' : 'degraded';
      };

      return playFromIndex(0);
    },
    [playUrl, runSubtitleCadence, stop, waitForPrefetchedItem]
  );

  const auditionVoice = useCallback(
    async (
      text = '先生，东辰语音通道已就绪。',
      isMuted = false
    ): Promise<VoiceTestResponse> => {
      const result = await testVoiceConnection(text);
      setLastTts(result);
      if (!isMuted && result.audio_url && !result.fallback_text_only) {
        const url = resolveAudioUrl(result.audio_url);
        if (url) {
          stop(false);
          const runId = runIdRef.current;
          void playUrl(url, runId);
        }
      }
      return result;
    },
    [playUrl, stop]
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

  return useMemo(
    () => ({
      isPlaying,
      needsWake,
      audioUnlocked,
      lastTts,
      activeJobId,
      playText,
      playBatch,
      auditionVoice,
      handleDispatcherEvent,
      stop,
      wake
    }),
    [
      activeJobId,
      audioUnlocked,
      auditionVoice,
      handleDispatcherEvent,
      isPlaying,
      lastTts,
      needsWake,
      playBatch,
      playText,
      stop,
      wake
    ]
  );
}
