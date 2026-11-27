/**
 * Clamped 120 Hz Gaffer fixed-timestep accumulator (docs/spec/sway-v1.md §4.1).
 * Pure TypeScript — zero DOM or WebGL imports.
 */
import { FIXED_DT, MAX_FRAME_DT } from '../config/params';

export interface AccumulatorState {
  accumulator: number;
  lastTimestampMs: number | null;
}

export interface AccumulatorTickResult {
  readonly stepsRun: number;
  readonly alpha: number;
}

export function createAccumulatorState(): AccumulatorState {
  return {
    accumulator: 0,
    lastTimestampMs: null,
  };
}

export function resetAccumulator(state: AccumulatorState): void {
  state.accumulator = 0;
  state.lastTimestampMs = null;
}

export function advanceAccumulator(
  state: AccumulatorState,
  rawFrameDt: number,
  onFixedStep: (fixedDt: number) => void
): AccumulatorTickResult {
  const clampedDt = Math.max(0, Math.min(rawFrameDt, MAX_FRAME_DT));
  state.accumulator += clampedDt;

  let stepsRun = 0;
  while (state.accumulator >= FIXED_DT) {
    onFixedStep(FIXED_DT);
    state.accumulator -= FIXED_DT;
    stepsRun++;
  }

  return {
    stepsRun,
    alpha: state.accumulator / FIXED_DT,
  };
}

export function stepAccumulatorFromTimestamp(
  state: AccumulatorState,
  timestampMs: number,
  onFixedStep: (fixedDt: number) => void
): AccumulatorTickResult {
  if (state.lastTimestampMs === null) {
    state.lastTimestampMs = timestampMs;
    return {
      stepsRun: 0,
      alpha: state.accumulator / FIXED_DT,
    };
  }

  const rawDt = Math.max(0, (timestampMs - state.lastTimestampMs) / 1000);
  state.lastTimestampMs = timestampMs;
  return advanceAccumulator(state, rawDt, onFixedStep);
}
