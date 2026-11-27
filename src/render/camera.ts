/**
 * Camera readability cues: dynamic FOV warp, toggleable lateral bank roll,
 * and spring-damped landing / Slide eye-height dips (no screen shake or CA).
 * Spec: docs/spec/sway-v1.md §8.1.
 */
import * as THREE from 'three';
import { CAMERA_PARAMS } from '../config/params';
import { getPlayerSpeed } from '../physics/movement';
import type { PlayerState } from '../physics/types';

const DEG_TO_RAD = Math.PI / 180;

export interface CameraRigOptions {
  baseFov: number;
  cameraRoll: boolean;
}

export class CameraRig {
  private currentFov: number;
  private currentRoll = 0;
  private dipOffset = 0;
  private dipVel = 0;
  private wasSliding = false;

  baseFov: number;
  cameraRoll: boolean;

  constructor(options: CameraRigOptions) {
    this.baseFov = options.baseFov;
    this.cameraRoll = options.cameraRoll;
    this.currentFov = options.baseFov;
  }

  triggerHardLanding(impactSpeed: number): void {
    if (impactSpeed <= 0) return;
    this.dipVel -= Math.min(8, impactSpeed * 0.22);
  }

  reset(baseFov = this.baseFov): void {
    this.baseFov = baseFov;
    this.currentFov = baseFov;
    this.currentRoll = 0;
    this.dipOffset = 0;
    this.dipVel = 0;
    this.wasSliding = false;
  }

  update(
    camera: THREE.PerspectiveCamera,
    player: PlayerState,
    alpha: number,
    boostKickAlpha: number,
    frameDt: number
  ): void {
    const dt = Math.min(frameDt, 0.05);

    if (!this.wasSliding && player.sliding) {
      this.dipVel -= 1.8;
    }
    this.wasSliding = player.sliding;

    // Spring-damped landing & Slide eye-height dip
    const springK = 140;
    const damping = 18;
    this.dipVel += (-springK * this.dipOffset - damping * this.dipVel) * dt;
    this.dipOffset += this.dipVel * dt;

    const interpX = player.prevPos.x + (player.pos.x - player.prevPos.x) * alpha;
    const interpY = player.prevPos.y + (player.pos.y - player.prevPos.y) * alpha;
    const interpZ = player.prevPos.z + (player.pos.z - player.prevPos.z) * alpha;
    const interpEye =
      player.prevEyeHeight + (player.eyeHeight - player.prevEyeHeight) * alpha;
    const interpYaw = player.prevYaw + (player.yaw - player.prevYaw) * alpha;
    const interpPitch = player.prevPitch + (player.pitch - player.prevPitch) * alpha;

    camera.position.set(interpX, interpY + interpEye + this.dipOffset, interpZ);

    // Dynamic FOV warp (up to +20 deg above baseFov)
    const speed = getPlayerSpeed(player);
    const speedRatio = Math.max(0, Math.min(1, (speed - 14) / 30));
    const targetFov =
      this.baseFov + speedRatio * CAMERA_PARAMS.fovWarpMax + boostKickAlpha * 4.5;
    this.currentFov += (targetFov - this.currentFov) * (1 - Math.exp(-8 * dt));
    if (Math.abs(camera.fov - this.currentFov) > 0.01) {
      camera.fov = this.currentFov;
      camera.updateProjectionMatrix();
    }

    // Lateral velocity bank roll (max 5.5 deg)
    let targetRoll = 0;
    if (this.cameraRoll) {
      const rightX = Math.cos(interpYaw);
      const rightZ = -Math.sin(interpYaw);
      const lateralSpeed = player.vel.x * rightX + player.vel.z * rightZ;
      const maxRollRad = CAMERA_PARAMS.bankRollMaxDeg * DEG_TO_RAD;
      targetRoll = Math.max(-1, Math.min(1, -lateralSpeed / 36)) * maxRollRad;
    }
    this.currentRoll += (targetRoll - this.currentRoll) * (1 - Math.exp(-10 * dt));

    camera.rotation.set(interpPitch, interpYaw, this.currentRoll, 'YXZ');
  }
}
