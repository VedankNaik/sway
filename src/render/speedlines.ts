/**
 * Peripheral radial speedlines 2D canvas overlay above threshold speed (22 m/s).
 * Spec: docs/spec/sway-v1.md §8.1.
 */
import { CAMERA_PARAMS } from '../config/params';

export interface SpeedlinesOverlay {
  readonly canvas: HTMLCanvasElement;
  readonly setEnabled: (enabled: boolean) => void;
  readonly resize: (width: number, height: number) => void;
  readonly draw: (speed: number, boostKickAlpha: number, nowMs: number) => void;
  readonly dispose: () => void;
}

export function createSpeedlinesOverlay(container: HTMLElement): SpeedlinesOverlay {
  const canvas = document.createElement('canvas');
  canvas.style.cssText =
    'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:2;';
  container.appendChild(canvas);

  const ctx = canvas.getContext('2d');
  let enabled = true;

  const resize = (width: number, height: number): void => {
    canvas.width = width;
    canvas.height = height;
  };
  resize(window.innerWidth, window.innerHeight);

  const setEnabled = (next: boolean): void => {
    enabled = next;
    if (!enabled && ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  };

  const draw = (speed: number, boostKickAlpha: number, nowMs: number): void => {
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    if (!enabled) return;

    const over =
      Math.max(0, speed - CAMERA_PARAMS.speedlinesThreshold) / 22 +
      boostKickAlpha * 0.35;
    const intensity = Math.max(0, Math.min(1, over));
    if (intensity <= 0.02) return;

    const cx = w * 0.5;
    const cy = h * 0.5;
    const outerR = Math.hypot(cx, cy);
    const innerR = outerR * (0.58 - intensity * 0.14);
    const lineCount = 32;
    const t = nowMs * 0.008;

    ctx.save();
    ctx.strokeStyle = `rgba(0, 240, 255, ${(intensity * 0.28).toFixed(3)})`;
    ctx.lineWidth = 1.5;

    for (let i = 0; i < lineCount; i++) {
      const angle = (i / lineCount) * Math.PI * 2 + Math.sin(t + i * 3.1) * 0.03;
      const jitter = 0.85 + 0.3 * Math.abs(Math.sin(t * 2.3 + i * 7.7));
      const r0 = innerR * jitter;
      const r1 = outerR * 1.02;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(angle) * r0, cy + Math.sin(angle) * r0);
      ctx.lineTo(cx + Math.cos(angle) * r1, cy + Math.sin(angle) * r1);
      ctx.stroke();
    }

    ctx.restore();
  };

  const dispose = (): void => {
    canvas.remove();
  };

  return {
    canvas,
    setEnabled,
    resize,
    draw,
    dispose,
  };
}
