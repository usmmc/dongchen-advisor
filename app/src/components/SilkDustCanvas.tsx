import { useEffect, useRef } from 'react';
import {
  mountSilkDust,
  type SilkDustController,
  type SilkDustDock
} from '../lib/silkDustEngine';
import type { AssistantState } from '../types/dongchen';
import styles from './SilkDustCanvas.module.css';

interface SilkDustCanvasProps {
  layer: 'back' | 'front';
  cx: number;
  cy: number;
  globeRadius: number;
  state: AssistantState;
  wakeSignal?: number;
  dock?: SilkDustDock | null;
  transitioning?: boolean;
  throttled?: boolean;
}

export function SilkDustCanvas({
  layer,
  cx,
  cy,
  globeRadius,
  state,
  wakeSignal = 0,
  dock = null,
  transitioning = false,
  throttled = false
}: SilkDustCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const ctrlRef = useRef<SilkDustController | null>(null);

  useEffect(() => {
    if (!canvasRef.current) return;
    const ctrl = mountSilkDust(
      canvasRef.current,
      layer,
      { cx, cy, globeRadius },
      state
    );
    ctrlRef.current = ctrl;
    return () => {
      ctrl.destroy();
      ctrlRef.current = null;
    };
    // Mount once per layer; anchor & state flow imperatively
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layer]);

  useEffect(() => {
    ctrlRef.current?.setAnchor({ cx, cy, globeRadius });
  }, [cx, cy, globeRadius]);

  useEffect(() => {
    ctrlRef.current?.setState(state);
  }, [state]);

  useEffect(() => {
    ctrlRef.current?.setDocked(dock);
  }, [dock]);

  useEffect(() => {
    ctrlRef.current?.setTransitioning(transitioning);
  }, [transitioning]);

  useEffect(() => {
    ctrlRef.current?.setThrottled?.(throttled);
  }, [throttled]);

  useEffect(() => {
    if (wakeSignal > 0) {
      ctrlRef.current?.triggerWakeGust();
    }
  }, [wakeSignal]);

  return (
    <canvas
      ref={canvasRef}
      className={layer === 'back' ? styles.backLayer : styles.frontLayer}
      aria-hidden="true"
    />
  );
}
