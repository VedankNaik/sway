/**
 * Locked v1 physics, grapple, camera, and settings constants.
 * Values originate from the Floaty / Long Arc profile in docs/spec/sway-v1.md §5.1.
 */

export const FIXED_HZ = 120;
export const FIXED_DT = 1 / FIXED_HZ;
export const MAX_FRAME_DT = 0.1;

export const PLAYER_CAPSULE = {
  radius: 0.45,
  standingHeight: 1.8,
  slideHeight: 1.0,
  standingEyeHeight: 1.62,
  slideEyeHeight: 0.88,
} as const;

export interface MovementParams {
  readonly gravity: number;
  readonly baseRunSpeed: number;
  readonly groundAccel: number;
  readonly groundFriction: number;
  readonly jumpVelocity: number;
  readonly coyoteMs: number;
  readonly jumpBufferMs: number;
  readonly landingGraceMs: number;
  readonly airStrafeAccel: number;
  readonly airStrafeMaxSpeed: number;
  readonly airDragQuad: number;
  readonly grappleRange: number;
  readonly grappleConeDeg: number;
  readonly lowAttachShorten: number;
  readonly swingPumpAccel: number;
  readonly releaseBoostUp: number;
  readonly releaseBoostFwd: number;
  readonly slideFloorDecel: number;
  readonly slideSlopeAccel: number;
  readonly slideMinSpeed: number;
}

export const MOVEMENT_PARAMS: MovementParams = {
  gravity: 19.5,
  baseRunSpeed: 15.0,
  groundAccel: 115.0,
  groundFriction: 10.5,
  jumpVelocity: 10.0,
  coyoteMs: 120,
  jumpBufferMs: 120,
  landingGraceMs: 150,
  airStrafeAccel: 20.0,
  airStrafeMaxSpeed: 18.0,
  airDragQuad: 0.0028,
  grappleRange: 60.0,
  grappleConeDeg: 14.0,
  lowAttachShorten: 1.8,
  swingPumpAccel: 10.5,
  releaseBoostUp: 5.5,
  releaseBoostFwd: 3.5,
  slideFloorDecel: 2.2,
  slideSlopeAccel: 30.0,
  slideMinSpeed: 15.0,
};

export interface CameraParams {
  readonly baseFovMin: number;
  readonly baseFovMax: number;
  readonly defaultBaseFov: number;
  readonly fovWarpMax: number;
  readonly bankRollMaxDeg: number;
  readonly speedlinesThreshold: number;
  readonly defaultMouseSensitivity: number;
}

export const CAMERA_PARAMS: CameraParams = {
  baseFovMin: 80,
  baseFovMax: 105,
  defaultBaseFov: 90,
  fovWarpMax: 20,
  bankRollMaxDeg: 5.5,
  speedlinesThreshold: 22,
  defaultMouseSensitivity: 0.002,
};

export const COURSE_BOUNDS = {
  maxAbsCoord: 600,
  maxCheckpointSpawnClearance: 0.5,
  maxExitToAnchorDist: 55,
  minPrimaryAnchorElevation: 16,
  minAbyssClearance: 20,
  defaultAbyssY: -40,
} as const;
