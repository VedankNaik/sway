import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../config/params';
import {
  advanceAccumulator,
  createAccumulatorState,
  resetAccumulator,
  stepAccumulatorFromTimestamp,
} from './accumulator';

describe('120 Hz fixed-timestep accumulator', () => {
  it('advances fixed steps at 120 Hz and computes render interpolation alpha', () => {
    const acc = createAccumulatorState();
    let steps = 0;

    // 1.5 fixed steps => 1 step executed, alpha = 0.5
    const result = advanceAccumulator(acc, FIXED_DT * 1.5, () => {
      steps++;
    });

    expect(steps).toBe(1);
    expect(result.stepsRun).toBe(1);
    expect(result.alpha).toBeCloseTo(0.5, 5);
  });

  it('clamps incoming frameDt to MAX_FRAME_DT (0.1 s) to avoid spiral-of-death', () => {
    const acc = createAccumulatorState();
    let steps = 0;

    // 5 second tab stall should clamp to 0.1 s => 12 steps at 120 Hz
    const result = advanceAccumulator(acc, 5.0, () => {
      steps++;
    });

    expect(steps).toBe(12);
    expect(result.stepsRun).toBe(12);
    expect(result.alpha).toBeCloseTo(0, 5);
  });

  it('resets accumulated time and lastTimestamp on visibility/pause reset', () => {
    const acc = createAccumulatorState();
    advanceAccumulator(acc, FIXED_DT * 0.75, () => {});
    expect(acc.accumulator).toBeGreaterThan(0);

    resetAccumulator(acc);
    expect(acc.accumulator).toBe(0);
    expect(acc.lastTimestampMs).toBeNull();
  });

  it('tracks rAF timestamps cleanly via stepAccumulatorFromTimestamp', () => {
    const acc = createAccumulatorState();
    let steps = 0;

    // First timestamp initializes baseline without stepping
    const first = stepAccumulatorFromTimestamp(acc, 1000, () => {
      steps++;
    });
    expect(first.stepsRun).toBe(0);

    // +25 ms at 120 Hz (8.333 ms/step) -> 3 steps
    const second = stepAccumulatorFromTimestamp(acc, 1025, () => {
      steps++;
    });
    expect(second.stepsRun).toBe(3);
    expect(steps).toBe(3);
  });
});
