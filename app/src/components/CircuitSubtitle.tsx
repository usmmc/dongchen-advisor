import { useEffect, useLayoutEffect, useRef } from 'react';
import {
  type CircuitGlyphController,
  mountCircuitGlyphOverlay
} from '../lib/circuitGlyphEngine';
import type { LeftSubtitleGeometry } from '../lib/arcGeometry';
import { soundEngine } from '../lib/soundEngine';
import type { AssistantState } from '../types/dongchen';
import styles from './CircuitSubtitle.module.css';

interface CircuitSubtitleProps {
  text: string;
  state: AssistantState;
  geometry: LeftSubtitleGeometry;
  globeAnchor?: { cx: number; cy: number; radius: number };
  viewport?: { width: number; height: number };
  onAnimationActiveChange?: (active: boolean) => void;
  hidden?: boolean;
  compact?: boolean;
  /** 可选供父级 60fps 球体缩放驱动实时左移避让（零 React 重渲染） */
  containerRef?: React.RefObject<HTMLElement>;
}

const CHANNEL_LABELS: Record<AssistantState, string> = {
  idle: 'VOICE // LIVE',
  listening: 'VOICE // INPUT',
  thinking: 'VOICE // SYNC',
  speaking: 'VOICE // STREAM'
};

export function CircuitSubtitle({
  text,
  state,
  geometry,
  hidden = false,
  compact = false,
  globeAnchor, viewport, onAnimationActiveChange, containerRef
}: CircuitSubtitleProps) {
  const callback = useRef(onAnimationActiveChange);
  useLayoutEffect(() => { callback.current = onAnimationActiveChange; }, [onAnimationActiveChange]);
  const beamCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const textCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const spectrumCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const controllerRef = useRef<CircuitGlyphController | null>(null);
  const animActiveRef = useRef(false);
  const fontSize = compact ? 14 : 15;
  const lineHeight = compact ? 24 : 26;
  const maxWidth = Math.max(160, Math.round(geometry.width));

  useLayoutEffect(() => {
    const canvas = textCanvasRef.current;
    const beams = beamCanvasRef.current;
    if (!canvas || !beams) return;
    const ctrl = mountCircuitGlyphOverlay(beams, canvas, hidden ? '' : text, {
      viewport, globeAnchor,
      onActiveChange: active => {
        animActiveRef.current = active;
        callback.current?.(active);
      },
      onCharLaunch: idx => {
        if (!hidden) soundEngine.playCircuitGlyphPulse(idx);
      },
      font: '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", system-ui, sans-serif',
      fontSize,
      lineHeight,
      maxWidth,
      maxLines: compact ? 4 : 5,
      charStaggerMs: 55,
      charAssembleMs: 430,
      maxTotalMs: 1850,
      rayLengthPx: 9,
      raysPerSide: 1,
      particleDensity: 0.9,
      state
    });
    controllerRef.current = ctrl;
    return () => {
      ctrl.destroy();
      controllerRef.current = null;
    };
    // Mount once per canvas; subsequent text/state/size updates go through imperative controller methods
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useLayoutEffect(() => {
    const sync = () => {
      const width = viewport?.width ?? window.innerWidth;
      const height = viewport?.height ?? window.innerHeight;
      controllerRef.current?.updateViewport(width, height);
      if (globeAnchor) {
        controllerRef.current?.updateGlobeAnchor(globeAnchor.cx, globeAnchor.cy, globeAnchor.radius);
      }
    };
    sync();
    window.addEventListener('resize', sync);
    return () => window.removeEventListener('resize', sync);
  }, [viewport, globeAnchor]);

  useLayoutEffect(() => {
    controllerRef.current?.setText(hidden ? '' : text);
  }, [text, hidden]);

  useLayoutEffect(() => {
    controllerRef.current?.setState(state);
  }, [state]);

  useLayoutEffect(() => {
    controllerRef.current?.setOptions({
      fontSize,
      lineHeight,
      maxWidth,
      maxLines: compact ? 4 : 5
    });
  }, [compact, fontSize, lineHeight, maxWidth]);

  useEffect(() => {
    const canvas = spectrumCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const barCount = 7;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = 44;
    const h = 12;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const tint =
      state === 'speaking'
        ? '#7be8c6'
        : state === 'listening'
          ? '#78ccff'
          : state === 'thinking'
            ? '#f3c878'
            : '#a8d2fa';

    const drawStatic = () => {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = tint;
      for (let i = 0; i < barCount; i++) {
        ctx.globalAlpha = 0.28 + (i === 3 ? 0.14 : 0);
        const bh = i === 3 ? 3 : 2;
        ctx.fillRect(i * 6 + 1, (h - bh) * 0.5, 2.2, bh);
      }
      ctx.globalAlpha = 1;
    };

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (hidden || reduced) {
      drawStatic();
      return;
    }

    let raf = 0;
    let lastDraw = 0;
    const render = (now: number) => {
      if (now - lastDraw >= 33) {
        lastDraw = now;
        const active =
          state === 'speaking' ||
          state === 'listening' ||
          state === 'thinking' ||
          animActiveRef.current;
        const levels = soundEngine.sampleSpectrumBars(barCount, state === 'speaking' || state === 'listening');
        ctx.clearRect(0, 0, w, h);
        ctx.fillStyle = tint;
        for (let i = 0; i < barCount; i++) {
          const base = active ? Math.max(0.16, levels[i]) : 0.14;
          const bh = Math.max(2, Math.round(base * (h - 1)));
          ctx.globalAlpha = active ? 0.42 + base * 0.54 : 0.28;
          ctx.fillRect(i * 6 + 1, (h - bh) * 0.5, 2.2, bh);
        }
        ctx.globalAlpha = 1;
      }
      raf = requestAnimationFrame(render);
    };
    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  }, [hidden, state]);

  return (
    <>
      <canvas ref={beamCanvasRef} className={styles.beamCanvas} hidden={hidden} aria-hidden="true" />
      <section
        ref={containerRef as React.RefObject<HTMLElement> | undefined}
        className={styles.root}
        data-state={state}
        data-hidden={hidden}
        aria-live="polite"
        aria-label="东辰实时字幕"
        style={{
          left: `${Math.round(geometry.left)}px`,
          top: `${Math.round(geometry.top)}px`,
          width: `${maxWidth}px`,
          maxHeight: `${Math.max(96, Math.round(geometry.maxHeight))}px`
        }}
      >
        <div className={styles.headerRow} aria-hidden="true">
          <span className={styles.leadLine} />
          <span className={styles.channelTag}>{CHANNEL_LABELS[state]}</span>
          <canvas ref={spectrumCanvasRef} className={styles.spectrumCanvas} width={44} height={12} />
        </div>
  
        <canvas ref={textCanvasRef} className={styles.textCanvas} aria-hidden="true" />
        <p className={styles.srOnly}>{text}</p>
      </section>
    </>
  );
}
