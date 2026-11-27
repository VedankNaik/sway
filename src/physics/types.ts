/**
 * Pure-TS traversal & collision domain types (zero DOM or WebGL imports).
 */
import type { AnchorDef, Vec3 } from '../course/types';

export type TraversalMode = 'GROUND' | 'SLIDE' | 'AIR' | 'SWING_TAUT' | 'SWING_SLACK';

export interface InputFrame {
  readonly forward: number;
  readonly right: number;
  readonly jumpHeld: boolean;
  readonly jumpPressed: boolean;
  readonly grappleHeld: boolean;
  readonly grapplePressed: boolean;
  readonly slideHeld: boolean;
  readonly yaw: number;
  readonly pitch: number;
}

export interface AnchorTarget {
  readonly anchor: AnchorDef;
  readonly angleDeg: number;
  readonly distance: number;
}

export interface SwingState {
  readonly anchor: AnchorDef;
  readonly length: number;
  readonly taut: boolean;
}

export interface MutableVec3 {
  x: number;
  y: number;
  z: number;
}

export interface PlayerState {
  pos: MutableVec3;
  prevPos: MutableVec3;
  vel: MutableVec3;
  yaw: number;
  prevYaw: number;
  pitch: number;
  prevPitch: number;
  eyeHeight: number;
  prevEyeHeight: number;

  grounded: boolean;
  sliding: boolean;
  groundNormal: Vec3;

  coyoteTimer: number;
  jumpBufferTimer: number;
  landingGraceTimer: number;

  targetAnchor: AnchorTarget | null;
  inRangeAnchorIds: Set<string>;
  swing: SwingState | null;

  mode: TraversalMode;
  peakSpeed: number;
}

export interface StepEvents {
  readonly attached: boolean;
  readonly detached: boolean;
  readonly releaseBoosted: boolean;
  readonly dryFired: boolean;
  readonly landedHard: number;
}

export interface CapsuleCollisionResult {
  readonly pos: Vec3;
  readonly vel: Vec3;
  readonly grounded: boolean;
  readonly groundNormal: Vec3;
  readonly impactDownSpeed: number;
}

export interface ColliderWorld {
  hasLineOfSight(origin: Vec3, target: Vec3): boolean;
  resolveCapsule(
    pos: Vec3,
    vel: Vec3,
    radius: number,
    height: number
  ): CapsuleCollisionResult;
}
