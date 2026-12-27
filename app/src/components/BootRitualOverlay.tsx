import { useEffect, useRef, useState } from 'react';
import { TASSEL_SILVER_ART } from '../assets/art';
import type { ArcLayoutMetrics } from '../lib/arcGeometry';
import {
  type BootChoreographyController,
  type BootChoreographyState,
  type DiagnosticStation,
  mountBootCanvas
} from '../lib/bootChoreography';
import { soundEngine } from '../lib/soundEngine';
import styles from './BootRitualOverlay.module.css';

interface BootRitualOverlayProps {
  active: boolean;
  replayNonce: number;
  layout: ArcLayoutMetrics;
  stations: DiagnosticStation[];
  onGlobeAssemble: () => void;
  onDiagnosticScanChange: (scanning: boolean, sweepAngleRad?: number) => void;
  onLockIn: () => void;
  onComplete: () => void;
}

const STATUS_TAG: Record<DiagnosticStation['status'], string> = {
  pending: 'WAIT',
  scanning: 'SCAN',
  ok: 'OK',
  warn: 'WARN',
  error: 'ERR'
};

export function BootRitualOverlay({
  active,
  replayNonce,
  layout,
  stations,
  onGlobeAssemble,
  onDiagnosticScanChange,
  onLockIn,
  onComplete
}: BootRitualOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const ctrlRef = useRef<BootChoreographyController | null>(null);
  const astrolabeRef = useRef<HTMLImageElement | null>(null);
  const radarRef = useRef<HTMLImageElement | null>(null);
  const flareRef = useRef<HTMLImageElement | null>(null);
  const lastUiSyncRef = useRef(0);
  const wasScanningRef = useRef(false);
  const lockedStationsRef = useRef<Set<string>>(new Set());
  const radarSoundPlayedRef = useRef(false);

  const callbacksRef = useRef({
    onGlobeAssemble,
    onDiagnosticScanChange,
    onLockIn,
    onComplete
  });
  callbacksRef.current = {
    onGlobeAssemble,
    onDiagnosticScanChange,
    onLockIn,
    onComplete
  };

  const [uiState, setUiState] = useState<BootChoreographyState | null>(null);

  useEffect(() => {
    if (!active || !canvasRef.current) return;
    wasScanningRef.current = false;
    lockedStationsRef.current.clear();
    radarSoundPlayedRef.current = false;
    soundEngine.startBootActSingularity();

    const ctrl = mountBootCanvas(
      canvasRef.current,
      {
        cx: layout.cx,
        cy: layout.cy,
        globeRadius: layout.globeRadius,
        width: layout.width,
        height: layout.height
      },
      {
        onGlobeAssemble: () => {
          soundEngine.playBootActAssembly();
          callbacksRef.current.onGlobeAssemble();
        },
        onLockIn: () => {
          if (wasScanningRef.current) {
            wasScanningRef.current = false;
            callbacksRef.current.onDiagnosticScanChange(false, 0);
          }
          soundEngine.playBootCoreOnline();
          callbacksRef.current.onLockIn();
        },
        onComplete: () => {
          if (wasScanningRef.current) {
            wasScanningRef.current = false;
            callbacksRef.current.onDiagnosticScanChange(false, 0);
          }
          soundEngine.stopBootSequence();
          callbacksRef.current.onComplete();
        },
        onFrame: (state) => {
          // 60fps imperative DOM transforms for tken.lol transparent art layers
          if (flareRef.current) {
            // Peak supernova flare around t = 0.78s (progress ~0.12)
            const tSec = state.progress * 6.45;
            if (tSec >= 0.68 && tSec <= 1.48) {
              const p = (tSec - 0.68) / 0.8;
              const env = p < 0.16 ? p / 0.16 : Math.pow(1 - (p - 0.16) / 0.84, 2.2);
              const sc = 0.36 + p * 1.18;
              flareRef.current.style.opacity = Math.max(0, Math.min(1, env * 0.96)).toFixed(3);
              flareRef.current.style.transform = `translate3d(-50%, -50%, 0) scale(${sc.toFixed(3)}) rotate(${(p * 18).toFixed(1)}deg)`;
            } else {
              flareRef.current.style.opacity = '0';
            }
          }
          if (astrolabeRef.current) {
            const scale = state.astrolabeScale.toFixed(4);
            const rot = state.astrolabeRotationDeg.toFixed(2);
            astrolabeRef.current.style.opacity = (state.astrolabeOpacity * 0.86).toFixed(3);
            astrolabeRef.current.style.transform = `translate3d(-50%, -50%, 0) scale(${scale}) rotate(${rot}deg)`;
          }
          if (radarRef.current) {
            const isDiag = state.act === 'diagnostic';
            const deg = (state.sweepAngleRad * 180) / Math.PI + 90;
            radarRef.current.style.opacity = isDiag
              ? (state.astrolabeOpacity * 0.92).toFixed(3)
              : '0';
            radarRef.current.style.transform = `translate3d(-50%, -50%, 0) rotate(${deg.toFixed(2)}deg)`;
          }

          const scanning = state.act === 'diagnostic';
          if (scanning && !radarSoundPlayedRef.current) {
            radarSoundPlayedRef.current = true;
            soundEngine.playBootRadarStart();
          }
          if (scanning) {
            state.stations.forEach((st, idx) => {
              if (
                (st.status === 'ok' || st.status === 'warn' || st.status === 'error') &&
                !lockedStationsRef.current.has(st.id)
              ) {
                lockedStationsRef.current.add(st.id);
                soundEngine.playBootStationLock(idx, st.status);
              }
            });
          }
          if (scanning || wasScanningRef.current) {
            wasScanningRef.current = scanning;
            callbacksRef.current.onDiagnosticScanChange(scanning, state.sweepAngleRad);
          }

          // Throttle React station/seal UI state updates to ~15fps while canvas & GPU PNGs stay locked at 60fps
          const now = performance.now();
          if (
            now - lastUiSyncRef.current > 65 ||
            state.act === 'lockin' ||
            state.act === 'done'
          ) {
            lastUiSyncRef.current = now;
            setUiState(state);
          }
        }
      }
    );

    ctrl.updateStations(stations);
    ctrlRef.current = ctrl;

    return () => {
      soundEngine.stopBootSequence();
      if (wasScanningRef.current) {
        wasScanningRef.current = false;
        callbacksRef.current.onDiagnosticScanChange(false, 0);
      }
      ctrl.destroy();
      ctrlRef.current = null;
    };
    // Mount per active ritual cycle / replay nonce
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, replayNonce]);

  useEffect(() => {
    ctrlRef.current?.updateStations(stations);
  }, [stations]);

  useEffect(() => {
    ctrlRef.current?.updateLayout(
      layout.cx,
      layout.cy,
      layout.globeRadius,
      layout.width,
      layout.height
    );
  }, [layout.cx, layout.cy, layout.globeRadius, layout.height, layout.width]);

  if (!active) return null;

  const astrolabeSize = Math.round(layout.globeRadius * 2.58);
  const radarSize = Math.round(layout.globeRadius * 2.74);
  const flareSize = Math.round(layout.globeRadius * 3.15);
  const act = uiState?.act ?? 'singularity';
  const showStations = act === 'diagnostic' || act === 'lockin';
  const progressPct = Math.round((uiState?.progress ?? 0) * 100);

  const actCaption =
    act === 'singularity'
      ? 'SINGULARITY // 正在汇聚流苏星核'
      : act === 'assembly'
        ? 'CORE ASSEMBLY // 2.5D 经纬球体铸造中'
        : act === 'diagnostic'
          ? 'FULL DIAGNOSTIC // 六维感知与神经记忆全检'
          : 'SYNAPSE LOCKED // 东辰核心已就绪';

  return (
    <div
      className={styles.overlay}
      data-act={act}
      role="status"
      aria-live="polite"
      aria-label="东辰入场与系统自检动画"
    >
      {/* 暗夜入场帷幕：奇点汇聚期深邃聚焦，进入自检后自然淡透让 2.5D 球体主视觉浮现 */}
      <div className={styles.backdrop} data-act={act} aria-hidden="true" />

      {/* Act I 奇点爆发超新星流苏银星芒（60fps GPU 临界瞬爆） */}
      <img
        ref={flareRef}
        src={TASSEL_SILVER_ART.bootSingularityFlare}
        alt=""
        aria-hidden="true"
        className={styles.flareImg}
        style={{
          left: `${layout.cx}px`,
          top: `${layout.cy}px`,
          width: `${flareSize}px`,
          height: `${flareSize}px`
        }}
      />

      {/* tken.lol 精密刻度冰银星盘外环（60fps GPU 旋转缩放） */}
      <img
        ref={astrolabeRef}
        src={TASSEL_SILVER_ART.bootAstrolabeRing}
        alt=""
        aria-hidden="true"
        className={styles.astrolabeImg}
        style={{
          left: `${layout.cx}px`,
          top: `${layout.cy}px`,
          width: `${astrolabeSize}px`,
          height: `${astrolabeSize}px`
        }}
      />

      {/* tken.lol 90° 全息冰蓝雷达扫描脉冲光弧（与 2.5D 球体高光波峰同步旋转） */}
      <img
        ref={radarRef}
        src={TASSEL_SILVER_ART.diagnosticPulseArc}
        alt=""
        aria-hidden="true"
        className={styles.radarImg}
        style={{
          left: `${layout.cx}px`,
          top: `${layout.cy}px`,
          width: `${radarSize}px`,
          height: `${radarSize}px`
        }}
      />

      {/* Codex 高帧率 Canvas 2D：黄金螺旋微尘奇点 + 双反向星盘刻度 + 六路贝塞尔神经脉冲 */}
      <canvas ref={canvasRef} className={styles.canvas} aria-hidden="true" />

      {/* 顶部仪式进度微标 */}
      <div className={styles.topBanner}>
        <span className={styles.bannerCode}>{actCaption}</span>
        <span className={styles.bannerPct}>{progressPct}%</span>
      </div>

      {/* Act II 六路真实子系统神经突触遥测节点 */}
      {showStations && uiState && (
        <div className={styles.stationsLayer}>
          {uiState.stations.map((st) => {
            if (st.status === 'pending') return null;
            return (
              <div
                key={st.id}
                className={styles.stationCard}
                data-align={st.align}
                data-status={st.status}
                style={{
                  left: `${st.x.toFixed(1)}px`,
                  top: `${st.y.toFixed(1)}px`
                }}
              >
                <div className={styles.stationHead}>
                  <span className={styles.stationCode}>{st.code}</span>
                  <span className={styles.stationStatus} data-status={st.status}>
                    {STATUS_TAG[st.status]}
                  </span>
                </div>
                <div className={styles.stationLabel}>{st.label}</div>
                <div className={styles.stationDetail}>{st.detail || '通道校准中…'}</div>
              </div>
            );
          })}
        </div>
      )}

      {/* Act III 终章核验封印：DONGCHEN // CORE ONLINE */}
      {uiState?.sealVisible && (
        <div
          className={styles.onlineSeal}
          style={{
            left: `${layout.cx}px`,
            top: `${Math.round(layout.cy + layout.globeRadius * 1.12)}px`
          }}
        >
          <img
            src={TASSEL_SILVER_ART.bootCoreSealEmblem}
            alt=""
            aria-hidden="true"
            className={styles.sealEmblem}
          />
          <span className={styles.sealTitle}>DONGCHEN // CORE ONLINE</span>
          <img
            src={TASSEL_SILVER_ART.somaFilamentBar}
            alt=""
            aria-hidden="true"
            className={styles.sealBar}
          />
          <span className={styles.sealSub}>神经时态记忆与主动预判引擎已上线</span>
        </div>
      )}

      {/* 右下角极简跳过触点 */}
      <button
        type="button"
        className={styles.skipBtn}
        onClick={() => {
          soundEngine.play('click');
          soundEngine.stopBootSequence();
          ctrlRef.current?.skip();
        }}
      >
        跳过自检
      </button>
    </div>
  );
}
