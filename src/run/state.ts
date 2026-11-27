/**
 * Pure-TS Run state machine (docs/spec/sway-v1.md §6).
 * Zero DOM or WebGL dependencies.
 */
import { worldToLocalPoint } from '../course/geometry';
import type { CourseDefinition, OrientedBoxSpec, Vec3 } from '../course/types';
import type { InputFrame } from '../physics/types';

export type RunPhase = 'READY' | 'RUNNING' | 'PAUSED' | 'FINISHED';

export interface RunState {
  phase: RunPhase;
  pausedFrom: 'READY' | 'RUNNING';
  elapsedMs: number;
  nextCheckpointIndex: number;
  checkpointSplitsMs: number[];
  activeRespawnPos: Vec3;
  activeRespawnYawDeg: number;
}

export interface RunStepEvents {
  readonly started: boolean;
  readonly checkpointCleared: { readonly index: number; readonly splitMs: number } | null;
  readonly respawned: { readonly spawnPos: Vec3; readonly spawnYawDeg: number } | null;
  readonly finished: boolean;
}

export function resetRunState(run: RunState, course: CourseDefinition): void {
  run.phase = 'READY';
  run.pausedFrom = 'READY';
  run.elapsedMs = 0;
  run.nextCheckpointIndex = 1;
  run.checkpointSplitsMs = [];
  run.activeRespawnPos = { ...course.start.spawnPos };
  run.activeRespawnYawDeg = course.start.spawnYawDeg;
}

export function createRunState(course: CourseDefinition): RunState {
  const run: RunState = {
    phase: 'READY',
    pausedFrom: 'READY',
    elapsedMs: 0,
    nextCheckpointIndex: 1,
    checkpointSplitsMs: [],
    activeRespawnPos: { ...course.start.spawnPos },
    activeRespawnYawDeg: course.start.spawnYawDeg,
  };
  resetRunState(run, course);
  return run;
}

export function pauseRun(run: RunState): void {
  if (run.phase === 'READY' || run.phase === 'RUNNING') {
    run.pausedFrom = run.phase;
    run.phase = 'PAUSED';
  }
}

export function resumeRun(run: RunState): void {
  if (run.phase === 'PAUSED') {
    run.phase = run.pausedFrom;
  }
}

export function hasTraversalInput(input: InputFrame): boolean {
  return (
    input.forward !== 0 ||
    input.right !== 0 ||
    input.jumpHeld ||
    input.jumpPressed ||
    input.grappleHeld ||
    input.grapplePressed ||
    input.slideHeld
  );
}

function isPlayerInsideGate(playerFeetPos: Vec3, gate: OrientedBoxSpec): boolean {
  const hx = gate.size.x * 0.5;
  const hy = gate.size.y * 0.5;
  const hz = gate.size.z * 0.5;

  for (const offsetY of [0, 0.9]) {
    const local = worldToLocalPoint(
      { x: playerFeetPos.x, y: playerFeetPos.y + offsetY, z: playerFeetPos.z },
      gate
    );
    if (
      Math.abs(local.x) <= hx &&
      Math.abs(local.y) <= hy &&
      Math.abs(local.z) <= hz
    ) {
      return true;
    }
  }
  return false;
}

export function stepRunState(
  run: RunState,
  course: CourseDefinition,
  playerFeetPos: Vec3,
  input: InputFrame,
  dt: number
): RunStepEvents {
  let started = false;
  let checkpointCleared: RunStepEvents['checkpointCleared'] = null;
  let respawned: RunStepEvents['respawned'] = null;
  let finished = false;

  if (run.phase === 'PAUSED' || run.phase === 'FINISHED') {
    return { started, checkpointCleared, respawned, finished };
  }

  if (run.phase === 'READY' && hasTraversalInput(input)) {
    run.phase = 'RUNNING';
    started = true;
  }

  if (run.phase === 'RUNNING') {
    run.elapsedMs += dt * 1000;
  }

  // Sequential Checkpoint activation (1 -> 2 -> 3 -> 4)
  const expectedCp = course.checkpoints.find(
    (cp) => cp.index === run.nextCheckpointIndex
  );
  if (
    expectedCp &&
    isPlayerInsideGate(playerFeetPos, {
      center: expectedCp.gateCenter,
      size: expectedCp.gateSize,
      yawDeg: expectedCp.gateYawDeg,
    })
  ) {
    run.checkpointSplitsMs.push(run.elapsedMs);
    run.nextCheckpointIndex++;
    run.activeRespawnPos = { ...expectedCp.spawnPos };
    run.activeRespawnYawDeg = expectedCp.spawnYawDeg;
    checkpointCleared = {
      index: expectedCp.index,
      splitMs: run.elapsedMs,
    };
  }

  // Finish activates only after all Checkpoints are cleared
  const allCheckpointsCleared =
    run.nextCheckpointIndex > course.checkpoints.length;
  if (
    allCheckpointsCleared &&
    isPlayerInsideGate(playerFeetPos, {
      center: course.finish.gateCenter,
      size: course.finish.gateSize,
      yawDeg: course.finish.gateYawDeg,
    })
  ) {
    run.phase = 'FINISHED';
    finished = true;
    return { started, checkpointCleared, respawned, finished };
  }

  // Abyss fail/respawn (y <= abyssY): instant respawn, clock keeps ticking
  if (playerFeetPos.y <= course.abyssY) {
    respawned = {
      spawnPos: { ...run.activeRespawnPos },
      spawnYawDeg: run.activeRespawnYawDeg,
    };
  }

  return { started, checkpointCleared, respawned, finished };
}
