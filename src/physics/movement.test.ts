import { describe, expect, it } from 'vitest';
import { FIXED_DT, MOVEMENT_PARAMS, PLAYER_CAPSULE } from '../config/params';
import { buildCourseGeometry } from '../course/builder';
import type { AnchorDef, Vec3 } from '../course/types';
import { V1_SKYLINE_COURSE } from '../course/v1-skyline';
import { computeSubstepCount, createBVHColliderWorld } from './bvh';
import {
  createPlayerState,
  selectBestAnchorTarget,
  stepPlayerMovement,
} from './movement';
import type { CapsuleCollisionResult, ColliderWorld, InputFrame } from './types';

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

function makeFlatFloorWorld(floorY = 0, blockedLOS = false): ColliderWorld {
  return {
    hasLineOfSight: () => !blockedLOS,
    resolveCapsule(pos, vel, _radius, _height): CapsuleCollisionResult {
      if (pos.y <= floorY) {
        return {
          pos: { x: pos.x, y: floorY, z: pos.z },
          vel: { x: vel.x, y: Math.max(0, vel.y), z: vel.z },
          grounded: true,
          groundNormal: { x: 0, y: 1, z: 0 },
          impactDownSpeed: vel.y < 0 ? -vel.y : 0,
        };
      }
      return {
        pos: { ...pos },
        vel: { ...vel },
        grounded: false,
        groundNormal: { x: 0, y: 1, z: 0 },
        impactDownSpeed: 0,
      };
    },
  };
}

function makeSlopedFloorWorld(slopeDeg: number): ColliderWorld {
  const rad = (slopeDeg * Math.PI) / 180;
  // Normal tilted toward -Z (downhill along -Z)
  const normal: Vec3 = { x: 0, y: Math.cos(rad), z: -Math.sin(rad) };
  const slopeFactor = Math.tan(rad);
  return {
    hasLineOfSight: () => true,
    resolveCapsule(pos, vel): CapsuleCollisionResult {
      // Top surface drops along -Z: floorY(z) = z * tan(slopeDeg)
      const floorY = pos.z * slopeFactor;
      if (pos.y <= floorY + 0.05) {
        const vn = vel.x * normal.x + vel.y * normal.y + vel.z * normal.z;
        const nextVel =
          vn < 0
            ? {
                x: vel.x - normal.x * vn,
                y: vel.y - normal.y * vn,
                z: vel.z - normal.z * vn,
              }
            : { ...vel };
        return {
          pos: { x: pos.x, y: floorY, z: pos.z },
          vel: nextVel,
          grounded: true,
          groundNormal: normal,
          impactDownSpeed: 0,
        };
      }
      return {
        pos: { ...pos },
        vel: { ...vel },
        grounded: false,
        groundNormal: { x: 0, y: 1, z: 0 },
        impactDownSpeed: 0,
      };
    },
  };
}

describe('Movement & Grapple physics solver', () => {
  it('selects visible Anchor with smallest angle and breaks equal-angle ties by shortest distance', () => {
    const anchors: AnchorDef[] = [
      { id: 'wide-close', position: { x: 4, y: 0, z: -20 } },
      { id: 'center-far', position: { x: 0, y: 0, z: -45 } },
      { id: 'center-near', position: { x: 0, y: 0, z: -25 } },
      { id: 'out-of-range', position: { x: 0, y: 0, z: -65 } },
    ];
    const world = makeFlatFloorWorld();
    const result = selectBestAnchorTarget(
      { x: 0, y: 0, z: 0 },
      { x: 0, y: 0, z: -1 },
      anchors,
      world,
      MOVEMENT_PARAMS
    );

    expect(result.target?.anchor.id).toBe('center-near');
    expect(result.inRangeIds.has('out-of-range')).toBe(false);
    expect(result.inRangeIds.has('center-far')).toBe(true);
  });

  it('enforces taut-or-slack inextensible Tether projection redirecting radial speed into swing velocity', () => {
    const world = makeFlatFloorWorld(-100);
    const anchor: AnchorDef = { id: 'a1', position: { x: 0, y: 20, z: -20 } };
    const state = createPlayerState({ x: 0, y: 0, z: 0 });
    state.grounded = false;
    state.vel = { x: 0, y: -15, z: -20 };

    const aimPitch = Math.atan2(20 - state.eyeHeight, 20);
    const attachEvt = stepPlayerMovement(
      state,
      idleInput({ grapplePressed: true, grappleHeld: true, pitch: aimPitch }),
      [anchor],
      world,
      MOVEMENT_PARAMS,
      FIXED_DT
    );
    expect(attachEvt.attached).toBe(true);
    expect(state.swing).not.toBeNull();

    const lockedLen = state.swing!.length;

    // Step several ticks so player falls past lockedLen and pulls Tether taut
    for (let i = 0; i < 40; i++) {
      stepPlayerMovement(
        state,
        idleInput({ grappleHeld: true }),
        [anchor],
        world,
        MOVEMENT_PARAMS,
        FIXED_DT
      );
    }

    const pivotY = state.pos.y + PLAYER_CAPSULE.standingEyeHeight * 0.65;
    const dist = Math.hypot(
      state.pos.x - anchor.position.x,
      pivotY - anchor.position.y,
      state.pos.z - anchor.position.z
    );
    expect(dist).toBeLessThanOrEqual(lockedLen + 0.05);
    expect(state.vel.z).toBeLessThan(-10); // tangential forward swing preserved
  });

  it('triggers Release Boost upward and camera-forward impulses on Space during Swing', () => {
    const world = makeFlatFloorWorld(-100);
    const anchor: AnchorDef = { id: 'a1', position: { x: 0, y: 20, z: -20 } };
    const state = createPlayerState({ x: 0, y: 0, z: 0 });
    state.grounded = false;
    state.vel = { x: 0, y: 0, z: -20 };

    const aimPitch = Math.atan2(20 - state.eyeHeight, 20);
    stepPlayerMovement(
      state,
      idleInput({ grapplePressed: true, grappleHeld: true, pitch: aimPitch }),
      [anchor],
      world,
      MOVEMENT_PARAMS,
      FIXED_DT
    );
    expect(state.swing).not.toBeNull();

    const beforeZ = state.vel.z;
    const boostEvt = stepPlayerMovement(
      state,
      idleInput({ grappleHeld: true, jumpPressed: true, jumpHeld: true, yaw: 0 }),
      [anchor],
      world,
      MOVEMENT_PARAMS,
      FIXED_DT
    );

    expect(boostEvt.releaseBoosted).toBe(true);
    expect(state.swing).toBeNull();
    expect(state.vel.y).toBeGreaterThanOrEqual(MOVEMENT_PARAMS.releaseBoostUp - 0.5);
    expect(state.vel.z).toBeCloseTo(beforeZ - MOVEMENT_PARAMS.releaseBoostFwd, 0);
  });

  it('preserves high landing momentum during 150 ms landing grace and accelerates Slide down slopes', () => {
    // 1. Landing speed grace test on flat ground
    const flatWorld = makeFlatFloorWorld(0);
    const landed = createPlayerState({ x: 0, y: 0.02, z: 0 });
    landed.grounded = false;
    landed.vel = { x: 0, y: -5, z: -32 };

    stepPlayerMovement(landed, idleInput(), [], flatWorld, MOVEMENT_PARAMS, FIXED_DT);
    expect(landed.grounded).toBe(true);
    expect(landed.landingGraceTimer).toBeGreaterThan(0.1);
    // Horizontal speed remains > 30 m/s during landing grace window
    for (let i = 0; i < 10; i++) {
      stepPlayerMovement(landed, idleInput({ forward: 1 }), [], flatWorld, MOVEMENT_PARAMS, FIXED_DT);
    }
    expect(Math.hypot(landed.vel.x, landed.vel.z)).toBeGreaterThan(30);

    // 2. Downhill Slide slope acceleration test
    const slopeWorld = makeSlopedFloorWorld(20);
    const slider = createPlayerState({ x: 0, y: 0, z: 0 });
    slider.grounded = true;
    slider.vel = { x: 0, y: 0, z: -15 };

    for (let i = 0; i < 60; i++) {
      stepPlayerMovement(
        slider,
        idleInput({ slideHeld: true, forward: 1 }),
        [],
        slopeWorld,
        MOVEMENT_PARAMS,
        FIXED_DT
      );
    }
    expect(slider.mode).toBe('SLIDE');
    expect(Math.hypot(slider.vel.x, slider.vel.z)).toBeGreaterThan(19);

    // 3. Flat Slide decays gently without accelerating above slideMinSpeed
    const flatSlide = createPlayerState({ x: 0, y: 0, z: 0 });
    flatSlide.grounded = true;
    flatSlide.vel = { x: 0, y: 0, z: -20 };
    for (let i = 0; i < 120; i++) {
      stepPlayerMovement(
        flatSlide,
        idleInput({ slideHeld: true, forward: 1 }),
        [],
        flatWorld,
        MOVEMENT_PARAMS,
        FIXED_DT
      );
    }
    const flatSlideSpeed = Math.hypot(flatSlide.vel.x, flatSlide.vel.z);
    expect(flatSlideSpeed).toBeLessThan(20);
    expect(flatSlideSpeed).toBeGreaterThanOrEqual(MOVEMENT_PARAMS.slideMinSpeed - 0.05);
  });

  it('enforces substeps with per-substep displacement <= 0.5 * capsuleRadius and resolves BVH floors without tunneling', () => {
    const substepsAt45 = computeSubstepCount(45, FIXED_DT, PLAYER_CAPSULE.radius);
    expect((45 * FIXED_DT) / substepsAt45).toBeLessThanOrEqual(
      0.5 * PLAYER_CAPSULE.radius + 1e-6
    );

    const built = buildCourseGeometry(V1_SKYLINE_COURSE);
    try {
      const world = createBVHColliderWorld(built.compiledBvh.bvh);
      // Drop fast onto Start Pad (top at y = +32)
      const state = createPlayerState({ x: 0, y: 32.3, z: 6 });
      state.grounded = false;
      state.vel = { x: 0, y: -50, z: 0 };

      stepPlayerMovement(state, idleInput(), V1_SKYLINE_COURSE.anchors, world, MOVEMENT_PARAMS, FIXED_DT);
      expect(state.pos.y).toBeGreaterThanOrEqual(31.95);
      expect(state.grounded).toBe(true);
    } finally {
      built.dispose();
    }
  });

  it('produces identical state trajectories across repeated deterministic 120 Hz runs', () => {
    const runTrial = () => {
      const world = makeFlatFloorWorld(0);
      const state = createPlayerState({ x: 0, y: 0, z: 0 });
      const anchor: AnchorDef = { id: 'a1', position: { x: 5, y: 24, z: -30 } };
      for (let i = 0; i < 120; i++) {
        const input = idleInput({
          forward: 1,
          right: i % 2 === 0 ? 0.5 : -0.2,
          jumpPressed: i === 5 || i === 65,
          jumpHeld: i >= 5 && i <= 15,
          grapplePressed: i === 25,
          grappleHeld: i >= 25 && i < 65,
          yaw: 0.15,
        });
        stepPlayerMovement(state, input, [anchor], world, MOVEMENT_PARAMS, FIXED_DT);
      }
      return state;
    };

    const a = runTrial();
    const b = runTrial();
    expect(a.pos).toEqual(b.pos);
    expect(a.vel).toEqual(b.vel);
    expect(a.mode).toBe(b.mode);
  });
});
