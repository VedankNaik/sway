/**
 * Pure-TS hardened Pointer Lock & input state controller (docs/spec/sway-v1.md §4.2).
 * Handles first-packet mousemove drop, outlier clamping, acquisition-click safety,
 * live LMB state tracking across pauses, and unadjustedMovement fallback.
 */
import { CAMERA_PARAMS } from '../config/params';
import type { InputFrame } from '../physics/types';

const DEG_TO_RAD = Math.PI / 180;
const MAX_PITCH_RAD = 88 * DEG_TO_RAD;
const MAX_MOUSE_DELTA_PX = 120;

export interface InputControllerConfig {
  sensitivity?: number;
  invertY?: boolean;
}

export class InputController {
  private readonly keysDown = new Set<string>();
  private jumpQueued = false;
  private grappleQueued = false;
  private restartQueued = false;
  private lmbDown = false;
  private lmbArmed = false;
  private pointerLocked = false;
  private dropNextMouseMove = false;

  yaw = 0;
  pitch = 0;
  sensitivity: number;
  invertY: boolean;

  constructor(config: InputControllerConfig = {}) {
    this.sensitivity = config.sensitivity ?? CAMERA_PARAMS.defaultMouseSensitivity;
    this.invertY = config.invertY ?? false;
  }

  get isPointerLocked(): boolean {
    return this.pointerLocked;
  }

  setYawDeg(yawDeg: number): void {
    this.yaw = yawDeg * DEG_TO_RAD;
    this.pitch = 0;
  }

  /**
   * Requests Pointer Lock with `{ unadjustedMovement: true }` and falls back to
   * standard `requestPointerLock()` when unsupported.
   */
  async requestLock(canvas: HTMLCanvasElement): Promise<void> {
    // Disarm any button held during the lock-acquisition click so it never fires Tether.
    this.lmbArmed = false;
    this.grappleQueued = false;

    const req = canvas.requestPointerLock as unknown as (
      options?: { unadjustedMovement?: boolean }
    ) => Promise<void> | void;

    try {
      const maybePromise = req.call(canvas, { unadjustedMovement: true });
      if (maybePromise && typeof maybePromise.then === 'function') {
        await maybePromise;
      }
    } catch {
      try {
        const fallback = req.call(canvas);
        if (fallback && typeof fallback.then === 'function') {
          await fallback;
        }
      } catch {
        // User or browser declined Pointer Lock; caller remains paused.
      }
    }
  }

  onPointerLockChange(isLocked: boolean): void {
    this.pointerLocked = isLocked;
    this.keysDown.clear();
    this.jumpQueued = false;
    this.grappleQueued = false;
    if (isLocked) {
      this.dropNextMouseMove = true;
    }
  }

  clearTransientInputs(): void {
    this.keysDown.clear();
    this.jumpQueued = false;
    this.grappleQueued = false;
  }

  onWindowBlur(): void {
    this.keysDown.clear();
    this.jumpQueued = false;
    this.grappleQueued = false;
    this.lmbDown = false;
    this.lmbArmed = false;
  }

  onKeyDown(code: string, repeat: boolean): void {
    this.keysDown.add(code);
    if (repeat) return;

    if (code === 'Space') {
      this.jumpQueued = true;
    } else if (code === 'KeyR') {
      this.restartQueued = true;
    }
  }

  onKeyUp(code: string): void {
    this.keysDown.delete(code);
  }

  onMouseDown(button: number): void {
    if (button !== 0) return; // RMB and other buttons intentionally unbound
    this.lmbDown = true;

    // Only arm Tether if this press began while Pointer Lock was already active.
    if (this.pointerLocked) {
      this.lmbArmed = true;
      this.grappleQueued = true;
    } else {
      this.lmbArmed = false;
    }
  }

  onMouseUp(button: number): void {
    if (button !== 0) return;
    this.lmbDown = false;
    this.lmbArmed = false;
  }

  onMouseMove(movementX: number, movementY: number, buttons?: number): void {
    if (buttons !== undefined) {
      const buttonZeroHeld = (buttons & 1) !== 0;
      this.lmbDown = buttonZeroHeld;
      if (!buttonZeroHeld) {
        this.lmbArmed = false;
      }
    }
    if (!this.pointerLocked) return;

    if (this.dropNextMouseMove) {
      this.dropNextMouseMove = false;
      return;
    }

    const dx = Math.max(-MAX_MOUSE_DELTA_PX, Math.min(MAX_MOUSE_DELTA_PX, movementX));
    const dy = Math.max(-MAX_MOUSE_DELTA_PX, Math.min(MAX_MOUSE_DELTA_PX, movementY));
    const ySign = this.invertY ? 1 : -1;

    this.yaw -= dx * this.sensitivity;
    this.pitch = Math.max(
      -MAX_PITCH_RAD,
      Math.min(MAX_PITCH_RAD, this.pitch + dy * this.sensitivity * ySign)
    );
  }

  consumeRestartRequested(): boolean {
    const requested = this.restartQueued;
    this.restartQueued = false;
    return requested;
  }

  /**
   * Samples current input state for one 120 Hz fixed simulation tick.
   */
  sampleFrame(): InputFrame {
    const forward =
      (this.keysDown.has('KeyW') ? 1 : 0) - (this.keysDown.has('KeyS') ? 1 : 0);
    const right =
      (this.keysDown.has('KeyD') ? 1 : 0) - (this.keysDown.has('KeyA') ? 1 : 0);

    const frame: InputFrame = {
      forward,
      right,
      jumpHeld: this.keysDown.has('Space'),
      jumpPressed: this.jumpQueued,
      grappleHeld: this.lmbDown && this.lmbArmed,
      grapplePressed: this.grappleQueued,
      // ShiftLeft or KeyC only; ControlLeft intentionally avoided (browser shortcut hazard)
      slideHeld: this.keysDown.has('ShiftLeft') || this.keysDown.has('KeyC'),
      yaw: this.yaw,
      pitch: this.pitch,
    };

    this.jumpQueued = false;
    this.grappleQueued = false;
    return frame;
  }
}
