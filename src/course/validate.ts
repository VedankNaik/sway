/**
 * Pure-TS Course invariant validator (docs/spec/sway-v1.md §7.3).
 * Zero DOM or WebGL dependencies so it executes headlessly in Node/Vitest.
 */
import { COURSE_BOUNDS, PLAYER_CAPSULE } from '../config/params';
import {
  distanceVec3,
  getOrientedBoxCorners,
  getOrientedBoxTopCorners,
  getPlatformExitEdgeToward,
  getPlatformTopY,
  isPointSupportedByPlatform,
  rayIntersectsOrientedBox,
} from './geometry';
import type {
  AnchorDef,
  CourseDefinition,
  OrientedBoxSpec,
  PlatformBox,
  Vec3,
} from './types';

export type CourseViolationCode =
  | 'OUT_OF_BOUNDS'
  | 'CHECKPOINT_UNGROUNDED'
  | 'ANCHOR_UNREACHABLE'
  | 'ANCHOR_TOO_LOW'
  | 'ABYSS_CLEARANCE';

export interface CourseViolation {
  readonly code: CourseViolationCode;
  readonly message: string;
}

export interface CourseValidationResult {
  readonly ok: boolean;
  readonly violations: readonly CourseViolation[];
}

function isWithinBounds(point: Vec3, limit: number): boolean {
  return (
    Math.abs(point.x) <= limit &&
    Math.abs(point.y) <= limit &&
    Math.abs(point.z) <= limit
  );
}

function checkPointBounds(
  label: string,
  point: Vec3,
  limit: number,
  violations: CourseViolation[]
): void {
  if (!isWithinBounds(point, limit)) {
    violations.push({
      code: 'OUT_OF_BOUNDS',
      message: `${label} lies outside ±${limit} m origin bounds.`,
    });
  }
}

function checkBoxBounds(
  label: string,
  box: OrientedBoxSpec,
  limit: number,
  violations: CourseViolation[]
): void {
  for (const corner of getOrientedBoxCorners(box)) {
    if (!isWithinBounds(corner, limit)) {
      violations.push({
        code: 'OUT_OF_BOUNDS',
        message: `${label} extends beyond ±${limit} m origin bounds (corner at ${corner.x.toFixed(1)}, ${corner.y.toFixed(1)}, ${corner.z.toFixed(1)}).`,
      });
      return;
    }
  }
}

function collectCollidableBoxes(course: CourseDefinition): readonly OrientedBoxSpec[] {
  return [...course.platforms, ...course.ramps, ...course.obstacles, course.finish.padBox];
}

function findSupportingPlatform(
  point: Vec3,
  platforms: readonly PlatformBox[],
  maxClearance: number
): PlatformBox | undefined {
  return platforms.find((platform) =>
    isPointSupportedByPlatform(point, platform, maxClearance)
  );
}

function checkBoundsInvariant(
  course: CourseDefinition,
  violations: CourseViolation[]
): void {
  const limit = COURSE_BOUNDS.maxAbsCoord;

  for (const platform of course.platforms) {
    checkBoxBounds(`PlatformBox "${platform.id}"`, platform, limit, violations);
  }
  for (const ramp of course.ramps) {
    checkBoxBounds(`SlideRamp "${ramp.id}"`, ramp, limit, violations);
  }
  for (const obstacle of course.obstacles) {
    checkBoxBounds(`ObstacleBox "${obstacle.id}"`, obstacle, limit, violations);
  }
  checkBoxBounds(`Finish pad "${course.finish.padBox.id}"`, course.finish.padBox, limit, violations);
  checkBoxBounds(
    'Finish gate',
    {
      center: course.finish.gateCenter,
      size: course.finish.gateSize,
      yawDeg: course.finish.gateYawDeg,
    },
    limit,
    violations
  );

  checkPointBounds('Start spawnPos', course.start.spawnPos, limit, violations);

  for (const anchor of course.anchors) {
    checkPointBounds(`Anchor "${anchor.id}"`, anchor.position, limit, violations);
  }

  for (const cp of course.checkpoints) {
    checkBoxBounds(
      `Checkpoint ${cp.index} gate`,
      { center: cp.gateCenter, size: cp.gateSize, yawDeg: cp.gateYawDeg },
      limit,
      violations
    );
    checkPointBounds(`Checkpoint ${cp.index} spawnPos`, cp.spawnPos, limit, violations);
  }
}

function checkGroundedSpawnsInvariant(
  course: CourseDefinition,
  violations: CourseViolation[]
): Map<number, PlatformBox> {
  const checkpointPlatforms = new Map<number, PlatformBox>();
  const maxClearance = COURSE_BOUNDS.maxCheckpointSpawnClearance;

  const startPad =
    course.platforms.find((p) => p.id === course.start.padId) ??
    findSupportingPlatform(course.start.spawnPos, course.platforms, maxClearance);

  if (!startPad || !isPointSupportedByPlatform(course.start.spawnPos, startPad, maxClearance)) {
    violations.push({
      code: 'CHECKPOINT_UNGROUNDED',
      message: `Start spawnPos is not supported within ${maxClearance} m above a PlatformBox.`,
    });
  } else {
    checkpointPlatforms.set(0, startPad);
  }

  for (const cp of course.checkpoints) {
    const pad = findSupportingPlatform(cp.spawnPos, course.platforms, maxClearance);
    if (!pad) {
      violations.push({
        code: 'CHECKPOINT_UNGROUNDED',
        message: `Checkpoint ${cp.index} spawnPos is not supported within ${maxClearance} m above a PlatformBox.`,
      });
    } else {
      checkpointPlatforms.set(cp.index, pad);
    }
  }

  return checkpointPlatforms;
}

function resolveSegmentFirstAnchor(
  course: CourseDefinition,
  segmentIndex: number,
  spawnYawDeg: number,
  pad: PlatformBox
): AnchorDef | undefined {
  const primary = course.anchors.filter((a) => !a.isShortcut);
  const bySegment = primary.find((a) => a.segmentIndex === segmentIndex);
  if (bySegment) return bySegment;

  // Fallback when segmentIndex is omitted: closest primary Anchor ahead of the pad's spawn facing.
  const yawRad = (spawnYawDeg * Math.PI) / 180;
  const fwdX = -Math.sin(yawRad);
  const fwdZ = -Math.cos(yawRad);

  let best: AnchorDef | undefined;
  let bestDist = Infinity;
  for (const anchor of primary) {
    const dx = anchor.position.x - pad.center.x;
    const dz = anchor.position.z - pad.center.z;
    if (dx * fwdX + dz * fwdZ <= 0) continue;

    const edge = getPlatformExitEdgeToward(pad, anchor.position);
    const d = distanceVec3(edge, anchor.position);
    if (d < bestDist) {
      bestDist = d;
      best = anchor;
    }
  }
  return best;
}

function hasClearStaticLOS(
  origin: Vec3,
  target: Vec3,
  colliders: readonly OrientedBoxSpec[]
): boolean {
  const dist = distanceVec3(origin, target);
  if (dist < 1e-5) return true;
  const unitDir: Vec3 = {
    x: (target.x - origin.x) / dist,
    y: (target.y - origin.y) / dist,
    z: (target.z - origin.z) / dist,
  };
  const maxCheckDist = Math.max(1e-3, dist - 0.05);
  return !colliders.some((box) =>
    rayIntersectsOrientedBox(origin, unitDir, maxCheckDist, box)
  );
}

function checkSegmentReachabilityInvariant(
  course: CourseDefinition,
  segmentPads: Map<number, PlatformBox>,
  colliders: readonly OrientedBoxSpec[],
  violations: CourseViolation[]
): void {
  const orderedCheckpoints = [...course.checkpoints].sort((a, b) => a.index - b.index);
  const segments: Array<{ segmentIndex: number; spawnYawDeg: number; label: string }> = [
    { segmentIndex: 0, spawnYawDeg: course.start.spawnYawDeg, label: 'Start pad' },
    ...orderedCheckpoints.map((cp) => ({
      segmentIndex: cp.index,
      spawnYawDeg: cp.spawnYawDeg,
      label: `Checkpoint ${cp.index}`,
    })),
  ];

  for (const { segmentIndex, spawnYawDeg, label } of segments) {
    const pad = segmentPads.get(segmentIndex);
    if (!pad) continue;

    const firstAnchor = resolveSegmentFirstAnchor(course, segmentIndex, spawnYawDeg, pad);
    if (!firstAnchor) {
      violations.push({
        code: 'ANCHOR_UNREACHABLE',
        message: `${label} has no reachable first Anchor for segment ${segmentIndex}.`,
      });
      continue;
    }

    const exitEdge = getPlatformExitEdgeToward(pad, firstAnchor.position);
    const exitDist = distanceVec3(exitEdge, firstAnchor.position);
    if (exitDist > COURSE_BOUNDS.maxExitToAnchorDist) {
      violations.push({
        code: 'ANCHOR_UNREACHABLE',
        message: `${label} exit edge is ${exitDist.toFixed(1)} m from Anchor "${firstAnchor.id}" (max ${COURSE_BOUNDS.maxExitToAnchorDist} m).`,
      });
    }

    const eyeOrigin: Vec3 = {
      x: exitEdge.x,
      y: getPlatformTopY(pad) + PLAYER_CAPSULE.standingEyeHeight,
      z: exitEdge.z,
    };
    if (!hasClearStaticLOS(eyeOrigin, firstAnchor.position, colliders)) {
      violations.push({
        code: 'ANCHOR_UNREACHABLE',
        message: `${label} exit edge lacks clear static LOS to Anchor "${firstAnchor.id}".`,
      });
    }
  }
}

function checkPrimaryAnchorElevationInvariant(
  course: CourseDefinition,
  segmentPads: Map<number, PlatformBox>,
  violations: CourseViolation[]
): void {
  const allPlatforms = [...course.platforms, course.finish.padBox];
  const platformById = new Map(allPlatforms.map((p) => [p.id, p]));
  const maxCheckpointIndex = course.checkpoints.reduce(
    (max, cp) => Math.max(max, cp.index),
    0
  );

  const lastPrimaryBySegment = new Map<number, AnchorDef>();
  for (const anchor of course.anchors) {
    if (!anchor.isShortcut && anchor.segmentIndex !== undefined) {
      lastPrimaryBySegment.set(anchor.segmentIndex, anchor);
    }
  }

  for (const anchor of course.anchors) {
    if (anchor.isShortcut) continue;

    let receivingDeck: PlatformBox | undefined;
    if (anchor.receivingPlatformId !== undefined) {
      receivingDeck = platformById.get(anchor.receivingPlatformId);
      if (!receivingDeck) {
        violations.push({
          code: 'ANCHOR_TOO_LOW',
          message: `Primary Anchor "${anchor.id}" references unknown receivingPlatformId "${anchor.receivingPlatformId}".`,
        });
        continue;
      }
    } else if (anchor.segmentIndex !== undefined) {
      if (lastPrimaryBySegment.get(anchor.segmentIndex)?.id !== anchor.id) {
        continue;
      }
      const nextSeg = anchor.segmentIndex + 1;
      receivingDeck =
        nextSeg <= maxCheckpointIndex
          ? segmentPads.get(nextSeg)
          : course.finish.padBox;
    } else {
      // Fallback when metadata is omitted: check against nearest receiving deck.
      receivingDeck = allPlatforms.reduce<PlatformBox | undefined>((best, candidate) => {
        if (!best) return candidate;
        const dCand = distanceVec3(anchor.position, candidate.center);
        const dBest = distanceVec3(anchor.position, best.center);
        return dCand < dBest ? candidate : best;
      }, undefined);
    }

    if (!receivingDeck) continue;

    const deckTopY = getPlatformTopY(receivingDeck);
    const elevation = anchor.position.y - deckTopY;
    if (elevation < COURSE_BOUNDS.minPrimaryAnchorElevation) {
      violations.push({
        code: 'ANCHOR_TOO_LOW',
        message: `Primary landing Anchor "${anchor.id}" is +${elevation.toFixed(1)} m above "${receivingDeck.id}" (requires >= +${COURSE_BOUNDS.minPrimaryAnchorElevation} m).`,
      });
    }
  }
}

function checkAbyssClearanceInvariant(
  course: CourseDefinition,
  violations: CourseViolation[]
): void {
  let minPlayableY = Infinity;

  for (const platform of course.platforms) {
    minPlayableY = Math.min(minPlayableY, getPlatformTopY(platform));
  }
  for (const obstacle of course.obstacles) {
    minPlayableY = Math.min(minPlayableY, getPlatformTopY(obstacle));
  }
  for (const ramp of course.ramps) {
    for (const corner of getOrientedBoxTopCorners(ramp)) {
      minPlayableY = Math.min(minPlayableY, corner.y);
    }
  }
  minPlayableY = Math.min(minPlayableY, getPlatformTopY(course.finish.padBox));

  const clearance = minPlayableY - course.abyssY;
  if (clearance < COURSE_BOUNDS.minAbyssClearance) {
    violations.push({
      code: 'ABYSS_CLEARANCE',
      message: `Lowest playable surface (y = ${minPlayableY.toFixed(1)} m) is only ${clearance.toFixed(1)} m above abyssY (${course.abyssY} m); requires >= ${COURSE_BOUNDS.minAbyssClearance} m.`,
    });
  }
}

export function validateCourse(course: CourseDefinition): CourseValidationResult {
  const violations: CourseViolation[] = [];
  const colliders = collectCollidableBoxes(course);

  checkBoundsInvariant(course, violations);
  const segmentPads = checkGroundedSpawnsInvariant(course, violations);
  checkSegmentReachabilityInvariant(course, segmentPads, colliders, violations);
  checkPrimaryAnchorElevationInvariant(course, segmentPads, violations);
  checkAbyssClearanceInvariant(course, violations);

  return {
    ok: violations.length === 0,
    violations,
  };
}
