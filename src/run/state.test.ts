import { describe, expect, it } from 'vitest';
import { V1_SKYLINE_COURSE } from '../course/v1-skyline';
import type { InputFrame } from '../physics/types';
import {
  createRunState,
  pauseRun,
  resumeRun,
  stepRunState,
} from './state';

function idleInput(overrides: Partial<InputFrame> = {}): InputFrame {
  return {
    forward: 0,
    right: 0,
    jumpHeld: false,
    jumpPressed: false,
    grappleHeld: false,
    grapplePressed: false,
    slideHeld: false,
    yaw: 0,
    pitch: 0,
    ...overrides,
  };
}

describe('Run state machine', () => {
  it('starts stationary at 0:00.00 and only begins timing on first traversal input', () => {
    const run = createRunState(V1_SKYLINE_COURSE);
    expect(run.phase).toBe('READY');
    expect(run.elapsedMs).toBe(0);
    expect(run.nextCheckpointIndex).toBe(1);

    // Mouse look alone keeps timer at 0
    stepRunState(run, V1_SKYLINE_COURSE, V1_SKYLINE_COURSE.start.spawnPos, idleInput({ yaw: 0.7, pitch: -0.2 }), 1 / 120);
    expect(run.phase).toBe('READY');
    expect(run.elapsedMs).toBe(0);

    // First traversal input starts clock immediately without countdown
    stepRunState(run, V1_SKYLINE_COURSE, V1_SKYLINE_COURSE.start.spawnPos, idleInput({ forward: 1 }), 1 / 120);
    expect(run.phase).toBe('RUNNING');
    expect(run.elapsedMs).toBeCloseTo(1000 / 120, 4);
  });

  it('enforces sequential Checkpoints 1 -> 2 -> 3 -> 4 and blocks Finish if any Checkpoint is skipped', () => {
    const run = createRunState(V1_SKYLINE_COURSE);
    const moveInput = idleInput({ forward: 1 });

    // Start run
    stepRunState(run, V1_SKYLINE_COURSE, V1_SKYLINE_COURSE.start.spawnPos, moveInput, 0.5);

    // Skipping CP 1 directly to CP 2 must not activate CP 2
    const skipCp2 = stepRunState(run, V1_SKYLINE_COURSE, V1_SKYLINE_COURSE.checkpoints[1].gateCenter, moveInput, 0.5);
    expect(skipCp2.checkpointCleared).toBeNull();
    expect(run.nextCheckpointIndex).toBe(1);

    // Crossing Finish early must not finish
    const skipFinish = stepRunState(run, V1_SKYLINE_COURSE, V1_SKYLINE_COURSE.finish.gateCenter, moveInput, 0.5);
    expect(skipFinish.finished).toBe(false);
    expect(run.phase).toBe('RUNNING');

    // Clear CP 1..4 in strict order
    for (let i = 0; i < V1_SKYLINE_COURSE.checkpoints.length; i++) {
      const cp = V1_SKYLINE_COURSE.checkpoints[i];
      const evt = stepRunState(run, V1_SKYLINE_COURSE, cp.gateCenter, moveInput, 1.0);
      expect(evt.checkpointCleared).toEqual({ index: cp.index, splitMs: run.elapsedMs });
      expect(run.nextCheckpointIndex).toBe(cp.index + 1);
    }

    expect(run.checkpointSplitsMs).toHaveLength(4);

    // Now Finish activates and stops the clock
    const finishEvt = stepRunState(run, V1_SKYLINE_COURSE, V1_SKYLINE_COURSE.finish.gateCenter, moveInput, 1.0);
    expect(finishEvt.finished).toBe(true);
    expect(run.phase).toBe('FINISHED');
    const finalMs = run.elapsedMs;

    // Clock remains stopped after Finish
    stepRunState(run, V1_SKYLINE_COURSE, V1_SKYLINE_COURSE.finish.gateCenter, moveInput, 2.0);
    expect(run.elapsedMs).toBe(finalMs);
  });

  it('respawns at active Checkpoint spawnPos/yaw when falling to abyssY while keeping clock ticking', () => {
    const run = createRunState(V1_SKYLINE_COURSE);
    const moveInput = idleInput({ forward: 1 });

    stepRunState(run, V1_SKYLINE_COURSE, V1_SKYLINE_COURSE.start.spawnPos, moveInput, 1.0);
    const cp1 = V1_SKYLINE_COURSE.checkpoints[0];
    stepRunState(run, V1_SKYLINE_COURSE, cp1.gateCenter, moveInput, 1.0);

    const beforeAbyssMs = run.elapsedMs;
    const abyssEvt = stepRunState(
      run,
      V1_SKYLINE_COURSE,
      { x: 10, y: V1_SKYLINE_COURSE.abyssY, z: -100 },
      idleInput(),
      0.5
    );

    expect(abyssEvt.respawned).toEqual({
      spawnPos: cp1.spawnPos,
      spawnYawDeg: cp1.spawnYawDeg,
    });
    expect(run.phase).toBe('RUNNING');
    expect(run.elapsedMs).toBeGreaterThan(beforeAbyssMs);
    expect(run.checkpointSplitsMs).toHaveLength(1);
  });

  it('freezes the Run clock when paused and restores prior phase on resume', () => {
    const run = createRunState(V1_SKYLINE_COURSE);
    stepRunState(run, V1_SKYLINE_COURSE, V1_SKYLINE_COURSE.start.spawnPos, idleInput({ forward: 1 }), 1.0);
    const timeAtPause = run.elapsedMs;

    pauseRun(run);
    expect(run.phase).toBe('PAUSED');

    stepRunState(run, V1_SKYLINE_COURSE, V1_SKYLINE_COURSE.start.spawnPos, idleInput({ forward: 1 }), 5.0);
    expect(run.elapsedMs).toBe(timeAtPause);

    resumeRun(run);
    expect(run.phase).toBe('RUNNING');
  });
});
