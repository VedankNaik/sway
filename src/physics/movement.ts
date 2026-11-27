/**
 * Pure-TS 120 Hz traversal solver (docs/spec/sway-v1.md §5).
 * Zero DOM or WebGL imports so all simulation tests run headlessly in Vitest.
 */
import { type MovementParams, PLAYER_CAPSULE } from '../config/params';
import type { AnchorDef, Vec3 } from '../course/types';
import { computeSubstepCount } from './bvh';
import type {
  AnchorTarget,
  ColliderWorld,
  InputFrame,
  MutableVec3,
  PlayerState,
  StepEvents,
} from './types';

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const MIN_TETHER_LEN = 3.5;
const PENDULUM_PIVOT_OFFSET = PLAYER_CAPSULE.standingEyeHeight * 0.65;

export function resetPlayerState(
  state: PlayerState,
  spawnPos: Vec3,
  spawnYawDeg = 0
): void {
  const yawRad = spawnYawDeg * DEG_TO_RAD;
  state.pos = { ...spawnPos };
  state.prevPos = { ...spawnPos };
  state.vel = { x: 0, y: 0, z: 0 };
  state.yaw = yawRad;
  state.prevYaw = yawRad;
  state.pitch = 0;
  state.prevPitch = 0;
  state.eyeHeight = PLAYER_CAPSULE.standingEyeHeight;
  state.prevEyeHeight = PLAYER_CAPSULE.standingEyeHeight;
  state.grounded = true;
  state.sliding = false;
  state.groundNormal = { x: 0, y: 1, z: 0 };
  state.coyoteTimer = 0;
  state.jumpBufferTimer = 0;
  state.landingGraceTimer = 0;
  state.targetAnchor = null;
  state.inRangeAnchorIds.clear();
  state.swing = null;
  state.mode = 'GROUND';
  state.peakSpeed = 0;
}

export function createPlayerState(spawnPos: Vec3, spawnYawDeg = 0): PlayerState {
  const state: PlayerState = {
    pos: { ...spawnPos },
    prevPos: { ...spawnPos },
    vel: { x: 0, y: 0, z: 0 },
    yaw: 0,
    prevYaw: 0,
    pitch: 0,
    prevPitch: 0,
    eyeHeight: PLAYER_CAPSULE.standingEyeHeight,
    prevEyeHeight: PLAYER_CAPSULE.standingEyeHeight,
    grounded: true,
    sliding: false,
    groundNormal: { x: 0, y: 1, z: 0 },
    coyoteTimer: 0,
    jumpBufferTimer: 0,
    landingGraceTimer: 0,
    targetAnchor: null,
    inRangeAnchorIds: new Set<string>(),
    swing: null,
    mode: 'GROUND',
    peakSpeed: 0,
  };
  resetPlayerState(state, spawnPos, spawnYawDeg);
  return state;
}

export function getPlayerSpeed(player: PlayerState): number {
  return Math.hypot(player.vel.x, player.vel.y, player.vel.z);
}

export function computeCameraLookDir(yaw: number, pitch: number): Vec3 {
  const cosP = Math.cos(pitch);
  return {
    x: -Math.sin(yaw) * cosP,
    y: Math.sin(pitch),
    z: -Math.cos(yaw) * cosP,
  };
}

/**
 * Selects the unobstructed Anchor with the smallest angle inside `grappleConeDeg`,
 * breaking equal-angle ties by shortest distance.
 */
export function selectBestAnchorTarget(
  eyeOrigin: Vec3,
  camLook: Vec3,
  anchors: readonly AnchorDef[],
  world: ColliderWorld,
  params: MovementParams
): { target: AnchorTarget | null; inRangeIds: Set<string> } {
  const inRangeIds = new Set<string>();
  const maxRangeSq = params.grappleRange * params.grappleRange;
  const maxConeRad = params.grappleConeDeg * DEG_TO_RAD;

  let bestTarget: AnchorTarget | null = null;
  let bestAngle = Infinity;
  let bestDist = Infinity;

  for (const anchor of anchors) {
    const dx = anchor.position.x - eyeOrigin.x;
    const dy = anchor.position.y - eyeOrigin.y;
    const dz = anchor.position.z - eyeOrigin.z;
    const distSq = dx * dx + dy * dy + dz * dz;
    if (distSq > maxRangeSq || distSq < 4.0) continue;

    if (!world.hasLineOfSight(eyeOrigin, anchor.position)) continue;

    inRangeIds.add(anchor.id);

    const dist = Math.sqrt(distSq);
    const dot = Math.max(
      -1,
      Math.min(1, (dx * camLook.x + dy * camLook.y + dz * camLook.z) / dist)
    );
    const angle = Math.acos(dot);
    if (angle > maxConeRad) continue;

    const isStrictlySmallerAngle = angle < bestAngle - 1e-5;
    const isTieCloser =
      Math.abs(angle - bestAngle) <= 1e-5 && dist < bestDist;

    if (isStrictlySmallerAngle || isTieCloser) {
      bestAngle = angle;
      bestDist = dist;
      bestTarget = {
        anchor,
        angleDeg: angle * RAD_TO_DEG,
        distance: dist,
      };
    }
  }

  return { target: bestTarget, inRangeIds };
}

function computeWishDir(input: InputFrame): { wish: Vec3; camFwd: Vec3 } {
  const camFwd: Vec3 = {
    x: -Math.sin(input.yaw),
    y: 0,
    z: -Math.cos(input.yaw),
  };
  const camRight: Vec3 = {
    x: Math.cos(input.yaw),
    y: 0,
    z: -Math.sin(input.yaw),
  };

  const wx = camFwd.x * input.forward + camRight.x * input.right;
  const wz = camFwd.z * input.forward + camRight.z * input.right;
  const len = Math.hypot(wx, wz);

  return {
    wish: len > 1e-6 ? { x: wx / len, y: 0, z: wz / len } : { x: 0, y: 0, z: 0 },
    camFwd,
  };
}

function applyQuadraticAirDrag(vel: MutableVec3, airDragQuad: number, dt: number): void {
  const speed = Math.hypot(vel.x, vel.y, vel.z);
  if (speed <= 0.01) return;
  const drag = airDragQuad * speed * speed * dt;
  const scale = Math.max(0, speed - drag) / speed;
  vel.x *= scale;
  vel.y *= scale;
  vel.z *= scale;
}

function applySwingForces(
  state: PlayerState,
  wish: Vec3,
  params: MovementParams,
  dt: number
): void {
  state.vel.y -= params.gravity * dt;

  if (wish.x !== 0 || wish.z !== 0) {
    const anchorPos = state.swing!.anchor.position;
    const rx = state.pos.x - anchorPos.x;
    const ry = state.pos.y + PENDULUM_PIVOT_OFFSET - anchorPos.y;
    const rz = state.pos.z - anchorPos.z;
    const rLen = Math.hypot(rx, ry, rz);

    let px = wish.x;
    let py = 0;
    let pz = wish.z;
    if (rLen > 0.01) {
      const nx = rx / rLen;
      const ny = ry / rLen;
      const nz = rz / rLen;
      const dot = px * nx + pz * nz;
      px -= nx * dot;
      py -= ny * dot;
      pz -= nz * dot;
      const pLen = Math.hypot(px, py, pz);
      if (pLen > 1e-6) {
        px /= pLen;
        py /= pLen;
        pz /= pLen;
      }
    }

    state.vel.x += px * params.swingPumpAccel * dt;
    state.vel.y += py * params.swingPumpAccel * dt;
    state.vel.z += pz * params.swingPumpAccel * dt;
  }

  applyQuadraticAirDrag(state.vel, params.airDragQuad, dt);
}

function applySlideForces(
  state: PlayerState,
  wish: Vec3,
  params: MovementParams,
  dt: number
): void {
  const ny = state.groundNormal.y;
  const slopeSin = Math.sqrt(Math.max(0, 1 - ny * ny));
  const isOnSlope = slopeSin > 0.05;

  if (isOnSlope) {
    const dx = state.groundNormal.x * ny;
    const dy = -1 + ny * ny;
    const dz = state.groundNormal.z * ny;
    const dLen = Math.hypot(dx, dy, dz);
    if (dLen > 1e-6) {
      const accel = params.slideSlopeAccel * slopeSin * dt;
      state.vel.x += (dx / dLen) * accel;
      state.vel.y += (dy / dLen) * accel;
      state.vel.z += (dz / dLen) * accel;
    }
  } else {
    // Flat Slide: gentle slideFloorDecel preserving momentum down to slideMinSpeed
    const horizSpeed = Math.hypot(state.vel.x, state.vel.z);
    if (horizSpeed > 0.01) {
      const targetSpeed = Math.max(params.slideMinSpeed, horizSpeed - params.slideFloorDecel * dt);
      const nextSpeed = Math.min(horizSpeed, targetSpeed);
      const factor = nextSpeed / horizSpeed;
      state.vel.x *= factor;
      state.vel.z *= factor;
    }
  }

  // Steer direction without adding net horizontal speed on flats
  if (wish.x !== 0 || wish.z !== 0) {
    const beforeSpeed = Math.hypot(state.vel.x, state.vel.z);
    state.vel.x += wish.x * 12 * dt;
    state.vel.z += wish.z * 12 * dt;
    if (!isOnSlope && beforeSpeed > 0.01) {
      const afterSpeed = Math.hypot(state.vel.x, state.vel.z);
      const cap = Math.max(beforeSpeed, params.slideMinSpeed);
      if (afterSpeed > cap) {
        const scale = cap / afterSpeed;
        state.vel.x *= scale;
        state.vel.z *= scale;
      }
    }
  }

  state.vel.y -= params.gravity * dt;
}

function applyGroundForces(
  state: PlayerState,
  wish: Vec3,
  params: MovementParams,
  dt: number
): void {
  const hasWish = wish.x !== 0 || wish.z !== 0;
  const horizSpeed = Math.hypot(state.vel.x, state.vel.z);

  if (state.landingGraceTimer <= 0 && horizSpeed > 0.001) {
    const targetSpeed = hasWish ? params.baseRunSpeed : 0;
    if (horizSpeed > targetSpeed || targetSpeed === 0) {
      const drop = Math.max(horizSpeed, 6) * params.groundFriction * dt;
      const newSpeed = Math.max(targetSpeed, horizSpeed - drop);
      const ratio = newSpeed / horizSpeed;
      state.vel.x *= ratio;
      state.vel.z *= ratio;
    }
  }

  if (hasWish) {
    const currentAlongWish = state.vel.x * wish.x + state.vel.z * wish.z;
    const addSpeed = params.baseRunSpeed - currentAlongWish;
    if (addSpeed > 0) {
      const accel = Math.min(addSpeed, params.groundAccel * dt);
      state.vel.x += wish.x * accel;
      state.vel.z += wish.z * accel;
    }
  }

  state.vel.y = Math.min(state.vel.y, -2.0);
}

function applyAirForces(
  state: PlayerState,
  wish: Vec3,
  params: MovementParams,
  dt: number
): void {
  state.vel.y -= params.gravity * dt;

  if (wish.x !== 0 || wish.z !== 0) {
    const currentAlongWish = state.vel.x * wish.x + state.vel.z * wish.z;
    const maxAirWish = Math.max(
      params.airStrafeMaxSpeed,
      Math.hypot(state.vel.x, state.vel.z)
    );
    const addSpeed = maxAirWish - currentAlongWish;
    if (addSpeed > 0) {
      const accel = Math.min(addSpeed, params.airStrafeAccel * dt);
      state.vel.x += wish.x * accel;
      state.vel.z += wish.z * accel;
    }
  }

  applyQuadraticAirDrag(state.vel, params.airDragQuad, dt);
}

function enforceTetherConstraint(state: PlayerState): void {
  if (!state.swing) return;
  const anchorPos = state.swing.anchor.position;
  const dx = state.pos.x - anchorPos.x;
  const dy = state.pos.y + PENDULUM_PIVOT_OFFSET - anchorPos.y;
  const dz = state.pos.z - anchorPos.z;
  const dist = Math.hypot(dx, dy, dz);

  if (dist >= state.swing.length && dist > 0.001) {
    const nx = dx / dist;
    const ny = dy / dist;
    const nz = dz / dist;

    state.pos = {
      x: anchorPos.x + nx * state.swing.length,
      y: anchorPos.y + ny * state.swing.length - PENDULUM_PIVOT_OFFSET,
      z: anchorPos.z + nz * state.swing.length,
    };

    const vRad = state.vel.x * nx + state.vel.y * ny + state.vel.z * nz;
    if (vRad > 0) {
      state.vel.x -= nx * vRad;
      state.vel.y -= ny * vRad;
      state.vel.z -= nz * vRad;
      state.swing = { ...state.swing, taut: true };
      return;
    }
  }

  state.swing = { ...state.swing, taut: false };
}

export function stepPlayerMovement(
  state: PlayerState,
  input: InputFrame,
  anchors: readonly AnchorDef[],
  world: ColliderWorld,
  params: MovementParams,
  dt: number
): StepEvents {
  let attached = false;
  let detached = false;
  let releaseBoosted = false;
  let dryFired = false;

  state.prevPos = { ...state.pos };
  state.prevYaw = state.yaw;
  state.prevPitch = state.pitch;
  state.yaw = input.yaw;
  state.pitch = input.pitch;
  state.prevEyeHeight = state.eyeHeight;

  const eyeOrigin: Vec3 = {
    x: state.pos.x,
    y: state.pos.y + state.eyeHeight,
    z: state.pos.z,
  };
  const camLook = computeCameraLookDir(input.yaw, input.pitch);
  const targeting = selectBestAnchorTarget(eyeOrigin, camLook, anchors, world, params);
  state.targetAnchor = targeting.target;
  state.inRangeAnchorIds = targeting.inRangeIds;

  const { wish, camFwd } = computeWishDir(input);

  state.jumpBufferTimer = input.jumpPressed
    ? params.jumpBufferMs / 1000
    : Math.max(0, state.jumpBufferTimer - dt);
  state.coyoteTimer = state.grounded
    ? params.coyoteMs / 1000
    : Math.max(0, state.coyoteTimer - dt);
  if (state.landingGraceTimer > 0) {
    state.landingGraceTimer = Math.max(0, state.landingGraceTimer - dt);
  }

  // Grapple attach / release
  if (input.grapplePressed && !state.swing) {
    if (state.targetAnchor) {
      const targetPos = state.targetAnchor.anchor.position;
      const pivotY = state.pos.y + PENDULUM_PIVOT_OFFSET;
      const rawDist = Math.hypot(
        targetPos.x - state.pos.x,
        targetPos.y - pivotY,
        targetPos.z - state.pos.z
      );
      const isLowAttach = state.grounded || state.pos.y > targetPos.y - 10;
      const shorten = isLowAttach ? params.lowAttachShorten : 0;
      state.swing = {
        anchor: state.targetAnchor.anchor,
        length: Math.max(MIN_TETHER_LEN, rawDist - shorten),
        taut: false,
      };
      state.sliding = false;
      attached = true;
    } else {
      dryFired = true;
    }
  }

  if (state.swing && !input.grappleHeld) {
    state.swing = null;
    detached = true;
  }

  // Jump or Release Boost
  if (state.swing && input.jumpPressed) {
    state.swing = null;
    state.jumpBufferTimer = 0;
    state.coyoteTimer = 0;
    state.vel.y = Math.max(state.vel.y, 0) + params.releaseBoostUp;
    state.vel.x += camFwd.x * params.releaseBoostFwd;
    state.vel.z += camFwd.z * params.releaseBoostFwd;
    releaseBoosted = true;
  } else if (!state.swing && state.jumpBufferTimer > 0 && state.coyoteTimer > 0) {
    state.vel.y = params.jumpVelocity;
    state.grounded = false;
    state.sliding = false;
    state.coyoteTimer = 0;
    state.jumpBufferTimer = 0;
  }

  // Air-buffered Slide
  const wantsSlide = input.slideHeld && !state.swing;
  if (state.grounded && wantsSlide) {
    if (!state.sliding) {
      state.sliding = true;
      const horizSq = state.vel.x * state.vel.x + state.vel.z * state.vel.z;
      const hasMove = horizSq > 1 || wish.x !== 0 || wish.z !== 0;
      if (horizSq < params.slideMinSpeed * params.slideMinSpeed && hasMove) {
        const horizLen = Math.sqrt(horizSq);
        const dirX = horizLen > 1 ? state.vel.x / horizLen : wish.x;
        const dirZ = horizLen > 1 ? state.vel.z / horizLen : wish.z;
        state.vel.x = dirX * params.slideMinSpeed;
        state.vel.z = dirZ * params.slideMinSpeed;
      }
    }
  } else if (!wantsSlide || !state.grounded) {
    state.sliding = false;
  }

  // Apply forces (slack Tether applies no constraint force, using Air-Strafe)
  if (state.swing && state.swing.taut) {
    applySwingForces(state, wish, params, dt);
  } else if (state.grounded && state.sliding) {
    applySlideForces(state, wish, params, dt);
  } else if (state.grounded) {
    applyGroundForces(state, wish, params, dt);
  } else {
    applyAirForces(state, wish, params, dt);
  }

  // Substepped integration + Tether constraint + capsule collision
  const capsuleHeight = state.sliding
    ? PLAYER_CAPSULE.slideHeight
    : PLAYER_CAPSULE.standingHeight;
  const speed = Math.hypot(state.vel.x, state.vel.y, state.vel.z);
  const substeps = computeSubstepCount(speed, dt, PLAYER_CAPSULE.radius);
  const subDt = dt / substeps;

  let anyGrounded = false;
  let maxImpactDown = 0;
  let lastGroundNormal: Vec3 = { x: 0, y: 1, z: 0 };

  for (let s = 0; s < substeps; s++) {
    state.pos = {
      x: state.pos.x + state.vel.x * subDt,
      y: state.pos.y + state.vel.y * subDt,
      z: state.pos.z + state.vel.z * subDt,
    };

    enforceTetherConstraint(state);

    const col = world.resolveCapsule(
      state.pos,
      state.vel,
      PLAYER_CAPSULE.radius,
      capsuleHeight
    );
    state.pos = col.pos;
    state.vel = col.vel;
    if (col.grounded) {
      anyGrounded = true;
      lastGroundNormal = col.groundNormal;
      if (col.impactDownSpeed > maxImpactDown) {
        maxImpactDown = col.impactDownSpeed;
      }
    }
  }

  const wasGrounded = state.grounded;
  state.grounded = anyGrounded;
  state.groundNormal = lastGroundNormal;

  let landedHard = 0;
  if (!wasGrounded && state.grounded) {
    state.landingGraceTimer = params.landingGraceMs / 1000;
    if (maxImpactDown > 8.5) {
      landedHard = maxImpactDown;
    }
  }

  const targetEye = state.sliding
    ? PLAYER_CAPSULE.slideEyeHeight
    : PLAYER_CAPSULE.standingEyeHeight;
  const eyeAlpha = 1 - Math.exp(-18 * dt);
  state.eyeHeight += (targetEye - state.eyeHeight) * eyeAlpha;

  const finalSpeed = Math.hypot(state.vel.x, state.vel.y, state.vel.z);
  if (finalSpeed > state.peakSpeed) {
    state.peakSpeed = finalSpeed;
  }

  if (state.swing) {
    state.mode = state.swing.taut ? 'SWING_TAUT' : 'SWING_SLACK';
  } else if (state.grounded && state.sliding) {
    state.mode = 'SLIDE';
  } else if (state.grounded) {
    state.mode = 'GROUND';
  } else {
    state.mode = 'AIR';
  }

  return {
    attached,
    detached,
    releaseBoosted,
    dryFired,
    landedHard,
  };
}
