import { useEffect, useRef, useState } from 'react';
import { BootGlobeEmblem } from '../assets/motion/BootGlobeEmblem';
import type { AudioPlayerState } from '../hooks/useAudioPlayer';
import type {
  DailyBriefingResponse,
  SystemHealthResponse,
  VoiceStatusResponse,
  WsConnectionStatus
} from '../types/dongchen';
import {
  AlertIcon,
  CheckCircleIcon,
  RefreshIcon,
  SkipIcon,
  VolumeIcon,
  VolumeMuteIcon
} from './Icons';
import styles from './BootBriefing.module.css';

interface BootBriefingProps {
  health: SystemHealthResponse | null;
  briefing: DailyBriefingResponse | null;
  voiceStatus: VoiceStatusResponse | null;
  wsStatus: WsConnectionStatus;
  loading: boolean;
  loadError: string | null;
  demoMode: boolean;
  isMuted: boolean;
  isLeaving?: boolean;
  audioPlayer: AudioPlayerState;
  onRetryLoad: () => void;
  onToggleMute: () => void;
  onComplete: () => void;
}

const AUTO_ENTER_DELAY_SEC = 2;

export function BootBriefing({
  health,
  briefing,
  voiceStatus,
  wsStatus,
  loading,
  loadError,
  demoMode,
  isMuted,
  isLeaving = false,
  audioPlayer,
  onRetryLoad,
  onToggleMute,
  onComplete
}: BootBriefingProps) {
  const [lineIndex, setLineIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [finished, setFinished] = useState(false);
  const [countdown, setCountdown] = useState(AUTO_ENTER_DELAY_SEC);
  const [wakeMessage, setWakeMessage] = useState<string | null>(null);
  const [wakeSignal, setWakeSignal] = useState(0);

  const lines = briefing?.spokenLines ?? [];
  const totalLines = lines.length;
  const currentLineText = lines[lineIndex] ?? '';
  const playTextRef = useRef(audioPlayer.playText);
  const stopAudioRef = useRef(audioPlayer.stop);

  useEffect(() => {
    playTextRef.current = audioPlayer.playText;
    stopAudioRef.current = audioPlayer.stop;
  }, [audioPlayer.playText, audioPlayer.stop]);

  useEffect(() => {
    if (isMuted) {
      stopAudioRef.current();
    }
  }, [isMuted]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        stopAudioRef.current();
        onComplete();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onComplete]);

  useEffect(() => {
    return () => {
      stopAudioRef.current();
    };
  }, []);

  useEffect(() => {
    if (loading || totalLines === 0 || isPaused || finished) {
      return;
    }

    let cancelled = false;
    if (!currentLineText) {
      setFinished(true);
      return;
    }

    void playTextRef
      .current(currentLineText, {
        scene: lineIndex === 0 ? 'greeting' : 'briefing',
        isMuted
      })
      .then((outcome) => {
        if (cancelled) return;
        if (outcome === 'blocked' || outcome === 'cancelled') {
          return;
        }
        if (lineIndex + 1 < totalLines) {
          setLineIndex((prev) => prev + 1);
        } else {
          setFinished(true);
        }
      });

    return () => {
      cancelled = true;
      stopAudioRef.current();
    };
  }, [currentLineText, finished, isMuted, isPaused, lineIndex, loading, totalLines]);

  useEffect(() => {
    if (!finished || isPaused) return;
    if (countdown <= 0) {
      onComplete();
      return;
    }
    const timer = window.setTimeout(() => {
      setCountdown((prev) => prev - 1);
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [finished, isPaused, countdown, onComplete]);

  const handleWake = async () => {
    setWakeSignal((n) => n + 1);
    const wasBlocked = audioPlayer.needsWake;
    const ok = await audioPlayer.wake();
    if (ok) {
      if (wasBlocked) {
        setWakeMessage('东辰已唤醒，正在播报语音。');
        if (lineIndex + 1 < totalLines) {
          setLineIndex((prev) => prev + 1);
        } else {
          setFinished(true);
        }
      } else if (voiceStatus && !voiceStatus.ttsReady) {
        setWakeMessage('已解锁浏览器音频权限；当前未配置语音 Key，暂由字幕播报。');
      } else {
        setWakeMessage('东辰已唤醒，浏览器音频自动播放已解锁。');
      }
    } else {
      setWakeMessage('浏览器暂未放行音频播放，当前继续以字幕同步展示。');
    }
  };

  const handleSkip = () => {
    stopAudioRef.current();
    onComplete();
  };

  const progressPercent =
    totalLines === 0
      ? 0
      : finished
        ? 100
        : Math.round(((lineIndex + 1) / Math.max(1, totalLines)) * 100);

  const currentLine =
    totalLines > 0
      ? lines[lineIndex] ?? lines[totalLines - 1]
      : loading
        ? '正在连接本机服务，读取实时硬件与天气简报…'
        : '暂未获取到今日简报台词，您可以点击重试或直接进入主界面。';

  const checks = health?.checks ?? [];
  const okCount = checks.filter((c) => c.status === 'ok').length;
  const warnCount = checks.length - okCount;
  const isSubtitleFallback =
    !demoMode &&
    ((voiceStatus && !voiceStatus.ttsReady) ||
      Boolean(audioPlayer.lastTts?.fallback_text_only));

  const tempDisplay =
    briefing && briefing.temperatureC !== null ? `${briefing.temperatureC}°C` : '--';

  return (
    <div className={styles.page} data-stage="boot">
      {/* 顶部浮动控制条（无边框，轻量毛玻璃 + 柔和阴影分层） */}
      <header className={styles.topBar}>
        <div className={styles.brandGroup}>
          <span className={styles.monoTag}>DONGCHEN // BOOT BRIEFING</span>
          {briefing && (
            <span className={styles.dateBadge}>
              {briefing.dateText} · {briefing.weekdayText}
              {briefing.holiday ? ` · ${briefing.holiday}` : ''}
            </span>
          )}
          {demoMode ? (
            <span className={styles.connBadge} data-status="demo">
              演示模式 (?demo=1)
            </span>
          ) : wsStatus === 'reconnecting' ? (
            <span className={styles.connBadge} data-status="warn">
              后端重连中…
            </span>
          ) : wsStatus === 'connected' ? (
            <span className={styles.connBadge} data-status="ok">
              实时后端在线
            </span>
          ) : null}
        </div>

        <div className={styles.topActions}>
          <button
            type="button"
            className={styles.secondaryBtn}
            onClick={onToggleMute}
            aria-pressed={isMuted}
          >
            {isMuted ? <VolumeMuteIcon size={16} /> : <VolumeIcon size={16} />}
            <span>{isMuted ? '已静音（保留字幕）' : '静音'}</span>
          </button>

          <button
            type="button"
            className={styles.secondaryBtn}
            onClick={() => setIsPaused((p) => !p)}
            aria-pressed={isPaused}
            disabled={loading || totalLines === 0}
          >
            <span>{isPaused ? '继续播报' : '暂停播报'}</span>
          </button>

          <button
            type="button"
            className={styles.primaryBtn}
            onClick={handleSkip}
          >
            <SkipIcon size={15} />
            <span>跳过进入主界面</span>
          </button>
        </div>
      </header>

      {/* 主体内容区（全无边框，靠浅色色阶与柔和漫射阴影区分层级） */}
      <main className={styles.main}>
        {loadError && (
          <section className={styles.alertBanner} role="alert">
            <div className={styles.alertText}>
              <strong>暂未连接到本地后端（http://127.0.0.1:18765）</strong>
              <span>
                {loadError}。请先启动后端服务，或点击右侧直接进入主界面等待自动重连。
              </span>
            </div>
            <button type="button" className={styles.secondaryBtn} onClick={onRetryLoad}>
              <RefreshIcon size={14} />
              <span>重新连接</span>
            </button>
          </section>
        )}

        {audioPlayer.needsWake && !isMuted && (
          <section className={styles.wakeHeroCard} role="status" aria-live="polite">
            <div className={styles.wakeHeroCopy}>
              <strong>浏览器拦截了语音自动播放</strong>
              <span>点击一次“唤醒东辰”解锁音频权限，即可开始播报今日简报。</span>
            </div>
            <button
              type="button"
              className={styles.primaryBtn}
              onClick={() => void handleWake()}
            >
              <VolumeIcon size={15} />
              <span>唤醒东辰</span>
            </button>
          </section>
        )}

        {!audioPlayer.needsWake && isSubtitleFallback && !loadError && (
          <section className={styles.degradedBanner} role="status">
            <div className={styles.degradedCopy}>
              <span className={styles.degradedBadge}>字幕降级模式</span>
              <span>
                {wakeMessage ||
                  audioPlayer.lastTts?.reason ||
                  '当前未配置 MINIMAX_API_KEY，开机简报已自动降级为字幕播报；点击“唤醒东辰”可提前解锁浏览器音频权限。'}
              </span>
            </div>
            <button
              type="button"
              className={audioPlayer.audioUnlocked ? styles.secondaryBtn : styles.primaryBtn}
              onClick={() => void handleWake()}
            >
              <VolumeIcon size={15} />
              <span>{audioPlayer.audioUnlocked ? '已唤醒（音频已解锁）' : '唤醒东辰'}</span>
            </button>
          </section>
        )}

        <section className={styles.hero}>
          <div className={styles.heroLeading}>
            <BootGlobeEmblem
              wakeSignal={wakeSignal}
              handoffActive={isLeaving}
              speaking={!loading && !isPaused && !finished && !audioPlayer.needsWake}
            />
            <div className={styles.heroText}>
              <h1 className={styles.greeting}>
                {briefing ? briefing.greetingTitle : '先生，正在读取本机状态…'}
              </h1>
              <p className={styles.subGreeting}>
                {loading
                  ? '正在并发拉取本机硬件遥测、实时天气与语音状态。'
                  : '系统自检已完成，以下是今天的真实硬件状态与生活简报要点。'}
              </p>
            </div>
          </div>

          <div className={styles.weatherSummary} aria-label="今日天气摘要">
            <span className={styles.weatherTemp}>{tempDisplay}</span>
            <div className={styles.weatherMeta}>
              <strong>
                {briefing ? `${briefing.city} · ${briefing.weatherCondition}` : '加载天气中…'}
              </strong>
              <span>
                {briefing
                  ? `${briefing.tempRange}${briefing.weatherSource ? ` · ${briefing.weatherSource}` : ''}`
                  : '默认城市：昆明（云南）'}
              </span>
            </div>
          </div>
        </section>

        <div className={styles.grid}>
          <section className={styles.card} aria-labelledby="self-check-heading">
            <div className={styles.cardHeader}>
              <h2 id="self-check-heading" className={styles.cardTitle}>
                本机自检状态
              </h2>
              <span
                className={styles.statusSummary}
                data-status={warnCount > 0 ? 'warn' : 'ok'}
              >
                {warnCount > 0 ? <AlertIcon size={15} /> : <CheckCircleIcon size={15} />}
                <span>
                  {checks.length === 0
                    ? '检测中…'
                    : warnCount === 0
                      ? `全部 ${checks.length} 项就绪`
                      : `${okCount} / ${checks.length} 项正常 · ${warnCount} 项留意`}
                </span>
              </span>
            </div>

            {checks.length === 0 ? (
              <p className={styles.emptyHint}>正在读取 CPU、内存、系统盘、网络与语音状态…</p>
            ) : (
              <ul className={styles.checkList}>
                {checks.map((item) => (
                  <li key={item.id} className={styles.checkRow}>
                    <div className={styles.checkMain}>
                      <span className={styles.checkLabel}>{item.label}</span>
                      <span className={styles.checkDetail}>{item.detail}</span>
                    </div>
                    <div className={styles.checkRight}>
                      <span className={styles.checkValue}>{item.value}</span>
                      <span className={styles.pill} data-status={item.status}>
                        {item.status === 'ok' ? (
                          <CheckCircleIcon size={13} />
                        ) : (
                          <AlertIcon size={13} />
                        )}
                        <span>
                          {item.status === 'ok' ? '正常' : item.status === 'warn' ? '留意' : '异常'}
                        </span>
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className={styles.card} aria-labelledby="briefing-heading">
            <div className={styles.cardHeader}>
              <h2 id="briefing-heading" className={styles.cardTitle}>
                今日简报要点
              </h2>
              <span className={styles.todoCountBadge}>
                今日待办 {briefing?.todoCount ?? 0} 项
              </span>
            </div>

            <div className={styles.tipBox}>
              <span className={styles.tipLabel}>出行与穿衣建议</span>
              <p className={styles.tipBody}>
                {briefing ? briefing.clothingTip : '正在根据实时气温生成建议…'}
              </p>
            </div>

            <div className={styles.todoSection}>
              <h3 className={styles.subHeading}>待办清单</h3>
              {briefing && briefing.todos.length > 0 ? (
                <ul className={styles.todoList}>
                  {briefing.todos.map((todo) => (
                    <li key={todo.id} className={styles.todoRow}>
                      <span className={styles.todoTime}>{todo.time}</span>
                      <span className={styles.todoTitle}>{todo.title}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className={styles.emptyHint}>
                  今天暂无已排期日程，进入主界面后可随时新增提醒。
                </p>
              )}
            </div>

            <div className={styles.highlightSection}>
              <h3 className={styles.subHeading}>简报结论</h3>
              <ul className={styles.highlightList}>
                {(briefing?.highlights ?? ['正在生成今日结论…']).map((text, idx) => (
                  <li key={idx}>{text}</li>
                ))}
              </ul>
            </div>
          </section>
        </div>
      </main>

      {/* 底部实时播报字幕条（无边框浮台 + 柔和阴影 + 统一切换动效） */}
      <footer className={styles.subtitleDock} aria-live="polite">
        <div className={styles.subtitleTop}>
          <span className={styles.speakerBadge}>
            东辰 ·{' '}
            {loading
              ? '加载简报中'
              : audioPlayer.needsWake
                ? '等待唤醒播放'
                : isPaused
                  ? '已暂停'
                  : finished
                    ? '播报完成'
                    : isMuted
                      ? '静音字幕中'
                      : isSubtitleFallback
                        ? '字幕降级播报中'
                        : '开机语音播报中'}
          </span>
          <span className={styles.progressText}>
            {finished
              ? isPaused
                ? '已暂停自动切换，可点击右上角随时进入主界面'
                : `${countdown} 秒后自动进入日常 HUD`
              : totalLines > 0
                ? `第 ${lineIndex + 1} / ${totalLines} 段 · 按 Esc 可随时跳过`
                : '按 Esc 可随时跳过'}
          </span>
        </div>

        <p key={currentLine} className={styles.subtitleText}>
          {currentLine}
        </p>

        <div
          className={styles.progressTrack}
          role="progressbar"
          aria-valuenow={progressPercent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="开机简报播报进度"
        >
          <div
            className={styles.progressFill}
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      </footer>
    </div>
  );
}
