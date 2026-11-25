/**
 * PROTOTYPE (#6): Kinematic 120 Hz pendulum + parkour physics & BVH capsule collision.
 */
import * as THREE from 'three';
import { ExtendedTriangle } from 'three-mesh-bvh';
import type { AnchorNode, GreyboxCourse } from './course';
import type { FeelParams } from './params';

export interface PlayerInputState {
  forward: number; // -1..1
  right: number;   // -1..1
  jumpHeld: boolean;
  jumpPressed: boolean; // edge-triggered per fixed step or buffered
  grappleHeld: boolean;
  grapplePressed: boolean;
  slideHeld: boolean;
  yaw: number;
  pitch: number;
}

export type TraversalMode = 'GROUND' | 'SLIDE' | 'AIR' | 'SWING_TAUT' | 'SWING_SLACK';

export interface SimEvents {
  attached: boolean;
  detached: boolean;
  releaseBoosted: boolean;
  dryFired: boolean;
  landedHard: number; // impact speed if landed hard
  respawned: boolean;
}

export interface SimState {
  pos: THREE.Vector3;     // feet position
  prevPos: THREE.Vector3; // previous step feet position (for alpha interp)
  vel: THREE.Vector3;
  eyeHeight: number;
  prevEyeHeight: number;

  grounded: boolean;
  sliding: boolean;
  groundNormal: THREE.Vector3;

  coyoteTimer: number;       // seconds remaining
  jumpBufferTimer: number;   // seconds remaining
  landingGraceTimer: number; // seconds remaining

  // Grapple / Swing state
  targetAnchor: AnchorNode | null;
  targetAngleDeg: number;
  targetDist: number;
  inRangeAnchorIds: Set<number>;

  tetherAnchor: AnchorNode | null;
  tetherLength: number;
  tetherTaut: boolean;

  activeCheckpoint: number;
  peakSpeed: number;
  mode: TraversalMode;
}

const CAPSULE_RADIUS = 0.45;
const STANDING_HEIGHT = 1.8;
const SLIDE_HEIGHT = 1.0;
const STANDING_EYE = 1.62;
const SLIDE_EYE = 0.88;

// Reusable scratch objects (zero per-step allocations)
const _tempSegment = new THREE.Line3();
const _origStart = new THREE.Vector3();
const _tempBox = new THREE.Box3();
const _triPoint = new THREE.Vector3();
const _capsulePoint = new THREE.Vector3();
const _pushDir = new THREE.Vector3();
const _triNormal = new THREE.Vector3();
const _wishDir = new THREE.Vector3();
const _camForward = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _camLook = new THREE.Vector3();
const _toAnchor = new THREE.Vector3();
const _ray = new THREE.Ray();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');

export function createInitialSimState(): SimState {
  const start = new THREE.Vector3(0, 2, 8);
  return {
    pos: start.clone(),
    prevPos: start.clone(),
    vel: new THREE.Vector3(),
    eyeHeight: STANDING_EYE,
    prevEyeHeight: STANDING_EYE,
    grounded: true,
    sliding: false,
    groundNormal: new THREE.Vector3(0, 1, 0),
    coyoteTimer: 0,
    jumpBufferTimer: 0,
    landingGraceTimer: 0,
    targetAnchor: null,
    targetAngleDeg: 0,
    targetDist: 0,
    inRangeAnchorIds: new Set<number>(),
    tetherAnchor: null,
    tetherLength: 0,
    tetherTaut: false,
    activeCheckpoint: 0,
    peakSpeed: 0,
    mode: 'GROUND',
  };
}

export function resetSimToStart(state: SimState, checkpointIdx = 0, course?: GreyboxCourse): void {
  const spawn = course?.checkpoints[checkpointIdx]?.position ?? new THREE.Vector3(0, 2, 8);
  state.pos.copy(spawn);
  state.prevPos.copy(spawn);
  state.vel.set(0, 0, 0);
  state.eyeHeight = STANDING_EYE;
  state.prevEyeHeight = STANDING_EYE;
  state.grounded = true;
  state.sliding = false;
  state.groundNormal.set(0, 1, 0);
  state.coyoteTimer = 0;
  state.jumpBufferTimer = 0;
  state.landingGraceTimer = 0;
  state.tetherAnchor = null;
  state.tetherLength = 0;
  state.tetherTaut = false;
  state.activeCheckpoint = checkpointIdx;
  if (checkpointIdx === 0) state.peakSpeed = 0;
  state.mode = 'GROUND';
}

function updateAnchorTargeting(
  state: SimState,
  input: PlayerInputState,
  course: GreyboxCourse,
  params: FeelParams
): void {
  _euler.set(input.pitch, input.yaw, 0, 'YXZ');
  _camLook.set(0, 0, -1).applyEuler(_euler).normalize();
  const eyeOrigin = _origStart.set(state.pos.x, state.pos.y + state.eyeHeight, state.pos.z);

  state.inRangeAnchorIds.clear();
  let bestAnchor: AnchorNode | null = null;
  let bestAngle = Infinity;
  let bestDist = Infinity;

  const maxRangeSq = params.grappleRange * params.grappleRange;
  const maxConeRad = THREE.MathUtils.degToRad(params.grappleConeDeg);

  for (const anchor of course.anchors) {
    _toAnchor.subVectors(anchor.position, eyeOrigin);
    const distSq = _toAnchor.lengthSq();
    if (distSq > maxRangeSq || distSq < 4.0) continue;

    const dist = Math.sqrt(distSq);
    _toAnchor.multiplyScalar(1 / dist);

    // Check unobstructed line-of-sight via three-mesh-bvh raycastFirst
    _ray.set(eyeOrigin, _toAnchor);
    const hit = course.bvh.raycastFirst(_ray, THREE.DoubleSide, 0.2, dist - 0.5);
    if (hit !== null) continue;

    state.inRangeAnchorIds.add(anchor.id);

    const cosAngle = THREE.MathUtils.clamp(_camLook.dot(_toAnchor), -1, 1);
    const angle = Math.acos(cosAngle);
    if (angle <= maxConeRad) {
      // Smallest angle to crosshair center; break near-ties by distance
      if (angle < bestAngle - 0.004 || (Math.abs(angle - bestAngle) <= 0.004 && dist < bestDist)) {
        bestAnchor = anchor;
        bestAngle = angle;
        bestDist = dist;
      }
    }
  }

  state.targetAnchor = bestAnchor;
  state.targetAngleDeg = bestAnchor ? THREE.MathUtils.radToDeg(bestAngle) : 0;
  state.targetDist = bestAnchor ? bestDist : 0;
}

function resolveCapsuleCollision(
  state: SimState,
  course: GreyboxCourse,
  capsuleHeight: number
): { grounded: boolean; groundNormal: THREE.Vector3; impactDownSpeed: number } {
  const r = CAPSULE_RADIUS;
  _tempSegment.start.set(state.pos.x, state.pos.y + r, state.pos.z);
  _tempSegment.end.set(state.pos.x, state.pos.y + capsuleHeight - r, state.pos.z);

  _tempBox.makeEmpty();
  _tempBox.expandByPoint(_tempSegment.start);
  _tempBox.expandByPoint(_tempSegment.end);
  _tempBox.min.addScalar(-r);
  _tempBox.max.addScalar(r);

  let grounded = false;
  let bestGroundY = 0;
  const bestNormal = new THREE.Vector3(0, 1, 0);
  let impactDownSpeed = 0;

  course.bvh.shapecast({
    intersectsBounds: (box) => box.intersectsBox(_tempBox),
    intersectsTriangle: (tri: ExtendedTriangle) => {
      const dist = tri.closestPointToSegment(_tempSegment, _triPoint, _capsulePoint);
      if (dist < r) {
        const depth = r - dist;
        if (dist > 1e-6) {
          _pushDir.subVectors(_capsulePoint, _triPoint).multiplyScalar(1 / dist);
        } else {
          tri.getNormal(_triNormal);
          _pushDir.copy(_triNormal);
        }

        // Push capsule out immediately
        _tempSegment.start.addScaledVector(_pushDir, depth);
        _tempSegment.end.addScaledVector(_pushDir, depth);

        // Keep bounding box synced so subsequent triangles test against resolved capsule
        _tempBox.makeEmpty();
        _tempBox.expandByPoint(_tempSegment.start);
        _tempBox.expandByPoint(_tempSegment.end);
        _tempBox.min.addScalar(-r);
        _tempBox.max.addScalar(r);

        if (_pushDir.y > 0.65) {
          grounded = true;
          if (_pushDir.y > bestGroundY) {
            bestGroundY = _pushDir.y;
            bestNormal.copy(_pushDir);
          }
          if (state.vel.y < -impactDownSpeed) {
            impactDownSpeed = -state.vel.y;
          }
        }

        // Project out inward velocity along contact normal
        const vn = state.vel.dot(_pushDir);
        if (vn < 0) {
          state.vel.addScaledVector(_pushDir, -vn);
        }
      }
    },
  });

  state.pos.set(_tempSegment.start.x, _tempSegment.start.y - r, _tempSegment.start.z);
  return { grounded, groundNormal: bestNormal, impactDownSpeed };
}

export function stepPhysics(
  state: SimState,
  input: PlayerInputState,
  course: GreyboxCourse,
  params: FeelParams,
  dt: number
): SimEvents {
  const events: SimEvents = {
    attached: false,
    detached: false,
    releaseBoosted: false,
    dryFired: false,
    landedHard: 0,
    respawned: false,
  };

  state.prevPos.copy(state.pos);
  state.prevEyeHeight = state.eyeHeight;

  // Update Anchor targeting before evaluating grapple press
  updateAnchorTargeting(state, input, course, params);

  // Camera planar basis (for WASD movement / Air-Strafe / Release Boost)
  _camForward.set(-Math.sin(input.yaw), 0, -Math.cos(input.yaw)).normalize();
  _camRight.set(Math.cos(input.yaw), 0, -Math.sin(input.yaw)).normalize();
  _wishDir
    .set(0, 0, 0)
    .addScaledVector(_camForward, input.forward)
    .addScaledVector(_camRight, input.right);
  if (_wishDir.lengthSq() > 1e-6) _wishDir.normalize();

  // Timers
  if (input.jumpPressed) {
    state.jumpBufferTimer = params.jumpBufferMs / 1000;
  } else {
    state.jumpBufferTimer = Math.max(0, state.jumpBufferTimer - dt);
  }

  if (state.grounded) {
    state.coyoteTimer = params.coyoteMs / 1000;
  } else {
    state.coyoteTimer = Math.max(0, state.coyoteTimer - dt);
  }

  if (state.landingGraceTimer > 0) {
    state.landingGraceTimer = Math.max(0, state.landingGraceTimer - dt);
  }

  // Handle Grapple attach / hold / release
  if (input.grapplePressed && !state.tetherAnchor) {
    if (state.targetAnchor) {
      state.tetherAnchor = state.targetAnchor;
      const eyeY = state.pos.y + state.eyeHeight;
      const rawDist = Math.hypot(
        state.targetAnchor.position.x - state.pos.x,
        state.targetAnchor.position.y - eyeY,
        state.targetAnchor.position.z - state.pos.z
      );
      // Slight clearance shorten when attaching low/grounded so you lift off rooftops (#3)
      const shorten = state.grounded || state.pos.y > state.targetAnchor.position.y - 10
        ? params.lowAttachShorten
        : 0.4;
      state.tetherLength = Math.max(3.5, rawDist - shorten);
      state.tetherTaut = false;
      state.sliding = false;
      events.attached = true;
    } else {
      events.dryFired = true;
    }
  }

  if (state.tetherAnchor && !input.grappleHeld) {
    state.tetherAnchor = null;
    state.tetherTaut = false;
    events.detached = true;
  }

  // Handle Jump or Release Boost
  if (state.tetherAnchor && input.jumpPressed) {
    // Jump-triggered Release Boost (#3)
    state.tetherAnchor = null;
    state.tetherTaut = false;
    state.jumpBufferTimer = 0;
    state.coyoteTimer = 0;

    // Upward vault + forward impulse along camera horizontal look
    state.vel.y = Math.max(state.vel.y * 0.5 + params.releaseBoostUp, params.releaseBoostUp);
    state.vel.addScaledVector(_camForward, params.releaseBoostFwd);
    events.releaseBoosted = true;
  } else if (!state.tetherAnchor && state.jumpBufferTimer > 0 && state.coyoteTimer > 0) {
    // Ground / Coyote Jump (including full-speed Slide-Jump!)
    state.vel.y = params.jumpVelocity;
    state.grounded = false;
    state.sliding = false;
    state.coyoteTimer = 0;
    state.jumpBufferTimer = 0;
  }

  // Determine Slide state (air-buffered!)
  const wantsSlide = input.slideHeld && !state.tetherAnchor;
  if (state.grounded && wantsSlide) {
    if (!state.sliding) {
      state.sliding = true;
      // Ensure Slide enters cleanly with at least slideMinSpeed if moving forward
      const horizSq = state.vel.x * state.vel.x + state.vel.z * state.vel.z;
      if (horizSq < params.slideMinSpeed * params.slideMinSpeed && _wishDir.lengthSq() > 0) {
        const boostDir = horizSq > 1 ? new THREE.Vector3(state.vel.x, 0, state.vel.z).normalize() : _wishDir;
        state.vel.x = boostDir.x * params.slideMinSpeed;
        state.vel.z = boostDir.z * params.slideMinSpeed;
      }
    }
  } else if (!wantsSlide || !state.grounded) {
    state.sliding = false;
  }

  // Acceleration & Forces
  if (state.tetherAnchor) {
    // Swinging: gravity + gentle camera-relative tangential steering/pumping
    state.vel.y -= params.gravity * dt;

    if (_wishDir.lengthSq() > 0) {
      // Project wishDir onto plane perpendicular to tether radial vector so pumping feels crisp
      const anchorPos = state.tetherAnchor.position;
      const radial = _toAnchor.set(
        state.pos.x - anchorPos.x,
        state.pos.y + STANDING_EYE * 0.65 - anchorPos.y,
        state.pos.z - anchorPos.z
      );
      const rLen = radial.length();
      if (rLen > 0.01) {
        radial.multiplyScalar(1 / rLen);
        const dot = _wishDir.dot(radial);
        _wishDir.addScaledVector(radial, -dot);
        if (_wishDir.lengthSq() > 1e-6) _wishDir.normalize();
      }
      state.vel.addScaledVector(_wishDir, params.swingPumpAccel * dt);
    }

    // Gentle quadratic air drag soft-capping swing speed (~35-45 m/s)
    const speed = state.vel.length();
    if (speed > 0.01) {
      const drag = params.airDragQuad * speed * speed * dt;
      const nextSpeed = Math.max(0, speed - drag);
      state.vel.multiplyScalar(nextSpeed / speed);
    }
  } else if (state.grounded && state.sliding) {
    // Slide: low flat decay, accelerates down slopes!
    const slopeSin = Math.sqrt(Math.max(0, 1 - state.groundNormal.y * state.groundNormal.y));
    if (slopeSin > 0.05) {
      // Downhill vector along ground plane: projection of (0,-1,0) onto plane with normal n
      const downhill = _toAnchor
        .set(0, -1, 0)
        .addScaledVector(state.groundNormal, state.groundNormal.y)
        .normalize();
      state.vel.addScaledVector(downhill, params.slideSlopeAccel * slopeSin * dt);
    }

    // Very gentle flat decay + subtle lateral steer
    const horizSpeed = Math.hypot(state.vel.x, state.vel.z);
    if (horizSpeed > 0.01) {
      const drop = params.slideFloorDecel * dt;
      const factor = Math.max(0, horizSpeed - drop) / horizSpeed;
      state.vel.x *= factor;
      state.vel.z *= factor;
    }
    if (_wishDir.lengthSq() > 0) {
      state.vel.x += _wishDir.x * 12 * dt;
      state.vel.z += _wishDir.z * 12 * dt;
    }
    state.vel.y -= params.gravity * dt;
  } else if (state.grounded) {
    // Ground Run + 150 ms Landing Speed Grace (#3)
    const horizSpeed = Math.hypot(state.vel.x, state.vel.z);
    if (state.landingGraceTimer <= 0 && horizSpeed > 0.001) {
      // Apply friction only toward baseRunSpeed (or full stop if no input)
      const targetSpeed = _wishDir.lengthSq() > 0 ? params.baseRunSpeed : 0;
      if (horizSpeed > targetSpeed || targetSpeed === 0) {
        const drop = Math.max(horizSpeed, 6) * params.groundFriction * dt;
        const newSpeed = Math.max(targetSpeed, horizSpeed - drop);
        const ratio = newSpeed / horizSpeed;
        state.vel.x *= ratio;
        state.vel.z *= ratio;
      }
    }

    if (_wishDir.lengthSq() > 0) {
      // Accelerate up to baseRunSpeed without cutting existing overspeed during grace!
      const currentAlongWish = state.vel.x * _wishDir.x + state.vel.z * _wishDir.z;
      const addSpeed = params.baseRunSpeed - currentAlongWish;
      if (addSpeed > 0) {
        const accel = Math.min(addSpeed, params.groundAccel * dt);
        state.vel.x += _wishDir.x * accel;
        state.vel.z += _wishDir.z * accel;
      }
    }
    // Small downward stick force so running down shallow slopes stays grounded
    state.vel.y = Math.min(state.vel.y, -2.0);
  } else {
    // Airborne (unattached): Snappy gravity + camera-relative Air-Strafe
    state.vel.y -= params.gravity * dt;

    if (_wishDir.lengthSq() > 0) {
      const currentAlongWish = state.vel.x * _wishDir.x + state.vel.z * _wishDir.z;
      const maxAirWish = Math.max(params.airStrafeMaxSpeed, Math.hypot(state.vel.x, state.vel.z));
      const addSpeed = maxAirWish - currentAlongWish;
      if (addSpeed > 0) {
        // Responsive steering even at high speed (turns momentum without artificial cap loss)
        const accel = Math.min(addSpeed, params.airStrafeAccel * dt);
        state.vel.x += _wishDir.x * accel;
        state.vel.z += _wishDir.z * accel;
      }
    }

    // Gentle quadratic air drag
    const speed = state.vel.length();
    if (speed > 0.01) {
      const drag = params.airDragQuad * speed * speed * dt;
      state.vel.multiplyScalar(Math.max(0, speed - drag) / speed);
    }
  }

  // Substepped integration + BVH capsule collision (displacement <= 0.5 * radius)
  const capsuleHeight = state.sliding ? SLIDE_HEIGHT : STANDING_HEIGHT;
  const totalDisp = state.vel.length() * dt;
  const maxStepDisp = CAPSULE_RADIUS * 0.45;
  const substeps = Math.max(1, Math.min(12, Math.ceil(totalDisp / maxStepDisp)));
  const subDt = dt / substeps;

  let anyGrounded = false;
  let maxImpactDown = 0;
  const lastGroundNormal = new THREE.Vector3(0, 1, 0);

  for (let s = 0; s < substeps; s++) {
    state.pos.addScaledVector(state.vel, subDt);

    // Enforce taut-or-slack inextensible pendulum constraint during Swing (#3)
    if (state.tetherAnchor) {
      const anchorPos = state.tetherAnchor.position;
      const centerOffset = STANDING_EYE * 0.65;
      const cx = state.pos.x;
      const cy = state.pos.y + centerOffset;
      const cz = state.pos.z;

      const dx = cx - anchorPos.x;
      const dy = cy - anchorPos.y;
      const dz = cz - anchorPos.z;
      const dist = Math.hypot(dx, dy, dz);

      if (dist >= state.tetherLength && dist > 0.001) {
        state.tetherTaut = true;
        const nx = dx / dist;
        const ny = dy / dist;
        const nz = dz / dist;

        // Pull back onto sphere of radius tetherLength
        state.pos.set(
          anchorPos.x + nx * state.tetherLength,
          anchorPos.y + ny * state.tetherLength - centerOffset,
          anchorPos.z + nz * state.tetherLength
        );

        // Redirect outward radial velocity into tangential swing velocity
        const vRad = state.vel.x * nx + state.vel.y * ny + state.vel.z * nz;
        if (vRad > 0) {
          state.vel.x -= nx * vRad;
          state.vel.y -= ny * vRad;
          state.vel.z -= nz * vRad;
        }
      } else {
        state.tetherTaut = false;
      }
    }

    const col = resolveCapsuleCollision(state, course, capsuleHeight);
    if (col.grounded) {
      anyGrounded = true;
      lastGroundNormal.copy(col.groundNormal);
      if (col.impactDownSpeed > maxImpactDown) maxImpactDown = col.impactDownSpeed;
    }
  }

  const wasGrounded = state.grounded;
  state.grounded = anyGrounded;
  state.groundNormal.copy(lastGroundNormal);

  if (!wasGrounded && state.grounded) {
    // Just landed: open 150 ms landing speed-grace window (#3)
    state.landingGraceTimer = params.landingGraceMs / 1000;
    if (maxImpactDown > 8.5) {
      events.landedHard = maxImpactDown;
    }
  }

  // Smooth eye height interpolation for Slide / Stand
  const targetEye = state.sliding ? SLIDE_EYE : STANDING_EYE;
  state.eyeHeight = THREE.MathUtils.lerp(state.eyeHeight, targetEye, 1 - Math.exp(-18 * dt));

  // Checkpoint activation & Abyss check
  for (const cp of course.checkpoints) {
    if (
      cp.index > state.activeCheckpoint &&
      state.pos.x >= cp.boundsMin.x &&
      state.pos.x <= cp.boundsMax.x &&
      state.pos.y >= cp.boundsMin.y &&
      state.pos.y <= cp.boundsMax.y &&
      state.pos.z >= cp.boundsMin.z &&
      state.pos.z <= cp.boundsMax.z
    ) {
      state.activeCheckpoint = cp.index;
      cp.ringMat.color.setHex(0x00f5a0);
    }
  }

  if (state.pos.y < course.abyssY) {
    resetSimToStart(state, state.activeCheckpoint, course);
    events.respawned = true;
  }

  const speed = state.vel.length();
  if (speed > state.peakSpeed) state.peakSpeed = speed;

  if (state.tetherAnchor) {
    state.mode = state.tetherTaut ? 'SWING_TAUT' : 'SWING_SLACK';
  } else if (state.grounded && state.sliding) {
    state.mode = 'SLIDE';
  } else if (state.grounded) {
    state.mode = 'GROUND';
  } else {
    state.mode = 'AIR';
  }

  return events;
}
