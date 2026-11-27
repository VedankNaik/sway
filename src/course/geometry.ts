/**
 * Pure-TS oriented box math shared by Course geometry builders and invariants.
 * Uses Three.js right-handed YXZ Euler convention: R = R_y(yaw) * R_x(pitch).
 */
import type { OrientedBoxSpec, PlatformBox, Vec3 } from './types';

const DEG_TO_RAD = Math.PI / 180;

export function distanceVec3(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

export function localToWorldPoint(local: Vec3, box: OrientedBoxSpec): Vec3 {
  const yaw = (box.yawDeg ?? 0) * DEG_TO_RAD;
  const pitch = (box.pitchDeg ?? 0) * DEG_TO_RAD;
  const cosP = Math.cos(pitch);
  const sinP = Math.sin(pitch);
  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);

  // R_x(pitch)
  const x1 = local.x;
  const y1 = local.y * cosP - local.z * sinP;
  const z1 = local.y * sinP + local.z * cosP;

  // R_y(yaw)
  const x2 = x1 * cosY + z1 * sinY;
  const y2 = y1;
  const z2 = -x1 * sinY + z1 * cosY;

  return {
    x: box.center.x + x2,
    y: box.center.y + y2,
    z: box.center.z + z2,
  };
}

export function worldToLocalPoint(world: Vec3, box: OrientedBoxSpec): Vec3 {
  return worldDirToLocal(
    {
      x: world.x - box.center.x,
      y: world.y - box.center.y,
      z: world.z - box.center.z,
    },
    box
  );
}

export function worldDirToLocal(dir: Vec3, box: OrientedBoxSpec): Vec3 {
  const yaw = (box.yawDeg ?? 0) * DEG_TO_RAD;
  const pitch = (box.pitchDeg ?? 0) * DEG_TO_RAD;
  const cosP = Math.cos(pitch);
  const sinP = Math.sin(pitch);
  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);

  // R_y(-yaw)
  const x1 = dir.x * cosY - dir.z * sinY;
  const y1 = dir.y;
  const z1 = dir.x * sinY + dir.z * cosY;

  // R_x(-pitch)
  return {
    x: x1,
    y: y1 * cosP + z1 * sinP,
    z: -y1 * sinP + z1 * cosP,
  };
}

function sampleOrientedBoxCorners(
  box: OrientedBoxSpec,
  ySigns: readonly number[]
): Vec3[] {
  const hx = box.size.x * 0.5;
  const hy = box.size.y * 0.5;
  const hz = box.size.z * 0.5;
  const corners: Vec3[] = [];
  for (const sx of [-1, 1]) {
    for (const sy of ySigns) {
      for (const sz of [-1, 1]) {
        corners.push(localToWorldPoint({ x: sx * hx, y: sy * hy, z: sz * hz }, box));
      }
    }
  }
  return corners;
}

export function getOrientedBoxCorners(box: OrientedBoxSpec): Vec3[] {
  return sampleOrientedBoxCorners(box, [-1, 1]);
}

export function getOrientedBoxTopCorners(box: OrientedBoxSpec): Vec3[] {
  return sampleOrientedBoxCorners(box, [1]);
}

export function getPlatformTopY(platform: PlatformBox): number {
  return platform.center.y + platform.size.y * 0.5;
}

/**
 * Returns true if `point` sits horizontally inside `platform` and within
 * `[0, maxClearance]` vertically above its top surface.
 */
export function isPointSupportedByPlatform(
  point: Vec3,
  platform: PlatformBox,
  maxClearance: number,
  tolerance = 1e-4
): boolean {
  const local = worldToLocalPoint(point, platform);
  const hx = platform.size.x * 0.5 + tolerance;
  const hz = platform.size.z * 0.5 + tolerance;
  const clearance = local.y - platform.size.y * 0.5;
  return (
    Math.abs(local.x) <= hx &&
    Math.abs(local.z) <= hz &&
    clearance >= -tolerance &&
    clearance <= maxClearance + tolerance
  );
}

/**
 * Returns the closest point on the top perimeter of `platform` toward `target`.
 */
export function getPlatformExitEdgeToward(platform: PlatformBox, target: Vec3): Vec3 {
  const localTarget = worldToLocalPoint(target, platform);
  const hx = platform.size.x * 0.5;
  const hy = platform.size.y * 0.5;
  const hz = platform.size.z * 0.5;

  let clampedX = Math.max(-hx, Math.min(hx, localTarget.x));
  let clampedZ = Math.max(-hz, Math.min(hz, localTarget.z));

  if (Math.abs(localTarget.x) < hx && Math.abs(localTarget.z) < hz) {
    const dx = hx - Math.abs(localTarget.x);
    const dz = hz - Math.abs(localTarget.z);
    if (dx < dz) {
      clampedX = localTarget.x >= 0 ? hx : -hx;
    } else {
      clampedZ = localTarget.z >= 0 ? hz : -hz;
    }
  }

  return localToWorldPoint({ x: clampedX, y: hy, z: clampedZ }, platform);
}

/**
 * Exact ray-vs-OBB slab intersection test over `[minDist, maxDist]`.
 */
export function rayIntersectsOrientedBox(
  origin: Vec3,
  unitDir: Vec3,
  maxDist: number,
  box: OrientedBoxSpec,
  minDist = 1e-3
): boolean {
  const ro = worldToLocalPoint(origin, box);
  const rd = worldDirToLocal(unitDir, box);
  const hx = box.size.x * 0.5;
  const hy = box.size.y * 0.5;
  const hz = box.size.z * 0.5;

  let tMin = minDist;
  let tMax = maxDist;

  const axes: readonly [number, number, number][] = [
    [ro.x, rd.x, hx],
    [ro.y, rd.y, hy],
    [ro.z, rd.z, hz],
  ];

  for (const [o, d, half] of axes) {
    if (Math.abs(d) < 1e-8) {
      if (o < -half || o > half) return false;
      continue;
    }
    let t1 = (-half - o) / d;
    let t2 = (half - o) / d;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return false;
  }

  return tMax >= tMin;
}
