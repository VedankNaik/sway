import { describe, expect, it } from 'vitest';
import { InputController } from './controls';

describe('Hardened InputController & Pointer Lock guards', () => {
  it('drops the first mousemove delta after Pointer Lock acquisition and clamps outlier spikes', () => {
    const input = new InputController({ sensitivity: 0.002 });
    input.onPointerLockChange(true);

    // First packet after lock acquisition must be dropped
    input.onMouseMove(500, -400);
    expect(input.yaw).toBe(0);
    expect(input.pitch).toBe(0);

    // Subsequent large spike is clamped to ±120 px
    input.onMouseMove(1000, 0);
    expect(input.yaw).toBeCloseTo(-120 * 0.002, 6);
  });

  it('prevents the lock-acquisition click from firing Tether while allowing the next real click', async () => {
    const input = new InputController();
    const fakeCanvas = {
      requestPointerLock: () => {},
    } as unknown as HTMLCanvasElement;

    // Simulate click-to-lock sequence (mousedown while unlocked -> click -> pointerlockchange)
    input.onMouseDown(0);
    await input.requestLock(fakeCanvas);
    input.onPointerLockChange(true);

    const frameDuringAcquisition = input.sampleFrame();
    expect(frameDuringAcquisition.grapplePressed).toBe(false);
    expect(frameDuringAcquisition.grappleHeld).toBe(false);

    // Release acquisition click, then perform an intentional grapple click
    input.onMouseUp(0);
    input.onMouseDown(0);
    const nextFrame = input.sampleFrame();
    expect(nextFrame.grapplePressed).toBe(true);
    expect(nextFrame.grappleHeld).toBe(true);
  });

  it('re-samples live LMB state across pause so releasing LMB while paused detaches on resume', () => {
    const input = new InputController();
    input.onPointerLockChange(true);

    // Hold LMB while active
    input.onMouseDown(0);
    expect(input.sampleFrame().grappleHeld).toBe(true);

    // Pause (unlock) and release LMB while unlocked
    input.onPointerLockChange(false);
    input.onMouseUp(0);

    // Re-lock: live LMB is false
    input.onPointerLockChange(true);
    expect(input.sampleFrame().grappleHeld).toBe(false);
  });

  it('ignores RMB and Left Ctrl while binding ShiftLeft / KeyC to Slide', () => {
    const input = new InputController();
    input.onPointerLockChange(true);

    input.onMouseDown(2); // RMB unbound
    input.onKeyDown('ControlLeft', false); // avoided shortcut hazard
    let frame = input.sampleFrame();
    expect(frame.grapplePressed).toBe(false);
    expect(frame.grappleHeld).toBe(false);
    expect(frame.slideHeld).toBe(false);

    input.onKeyDown('KeyC', false);
    frame = input.sampleFrame();
    expect(frame.slideHeld).toBe(true);
  });

  it('falls back to standard requestPointerLock when unadjustedMovement throws NotSupportedError', async () => {
    const input = new InputController();
    let calls = 0;
    const fakeCanvas = {
      requestPointerLock: (opts?: { unadjustedMovement?: boolean }) => {
        calls++;
        if (opts?.unadjustedMovement) {
          return Promise.reject(new DOMException('Not supported', 'NotSupportedError'));
        }
        return Promise.resolve();
      },
    } as unknown as HTMLCanvasElement;

    await input.requestLock(fakeCanvas);
    expect(calls).toBe(2);
  });

  it('clears held movement keys on Pointer Lock acquisition so player spawns stationary', () => {
    const input = new InputController();
    input.onKeyDown('KeyW', false);
    input.onPointerLockChange(true);

    const frame = input.sampleFrame();
    expect(frame.forward).toBe(0);
    expect(frame.right).toBe(0);
  });
});
