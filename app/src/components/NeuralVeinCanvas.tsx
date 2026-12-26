import { useEffect, useRef } from 'react';
import {
  mountNeuralVein,
  type NeuralVeinController,
  type NeuralVeinScene
} from '../lib/neuralVeinEngine';
import styles from './NeuralVeinCanvas.module.css';

interface NeuralVeinCanvasProps {
  scene: NeuralVeinScene;
  exiting?: boolean;
  burstSignal?: { seq: number; anchorId?: string } | null;
}

export function NeuralVeinCanvas({
  scene,
  exiting = false,
  burstSignal = null
}: NeuralVeinCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const ctrlRef = useRef<NeuralVeinController | null>(null);

  useEffect(() => {
    if (!canvasRef.current) return;
    const ctrl = mountNeuralVein(canvasRef.current, scene);
    ctrlRef.current = ctrl;
    return () => {
      ctrl.destroy();
      ctrlRef.current = null;
    };
    // Mount once; live scene updates flow imperatively via updateScene
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    ctrlRef.current?.updateScene(scene);
  }, [scene]);

  useEffect(() => {
    if (burstSignal && burstSignal.seq > 0) {
      ctrlRef.current?.triggerSynapseBurst(burstSignal.anchorId);
    }
  }, [burstSignal]);

  return (
    <canvas
      ref={canvasRef}
      className={styles.veinCanvas}
      data-exiting={exiting}
      aria-hidden="true"
    />
  );
}
