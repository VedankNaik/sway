import { describe, expect, it } from 'vitest';
import type { CourseDefinition } from './types';
import { validateCourse } from './validate';

function makeMinimalValidCourse(): CourseDefinition {
  return {
    id: 'test-course',
    name: 'Test Course',
    abyssY: -40,
    start: {
      padId: 'start-pad',
      spawnPos: { x: 0, y: 10, z: 0 },
      spawnYawDeg: 0,
    },
    platforms: [
      {
        id: 'start-pad',
        center: { x: 0, y: 8, z: 0 },
        size: { x: 24, y: 4, z: 24 },
      },
      {
        id: 'cp-1-pad',
        center: { x: 0, y: 8, z: -90 },
        size: { x: 24, y: 4, z: 24 },
      },
    ],
    ramps: [],
    obstacles: [],
    skylineTowers: [],
    anchors: [
      {
        id: 'anchor-0',
        position: { x: 0, y: 30, z: -45 },
        segmentIndex: 0,
        receivingPlatformId: 'cp-1-pad',
      },
      {
        id: 'anchor-1',
        position: { x: 0, y: 30, z: -135 },
        segmentIndex: 1,
        receivingPlatformId: 'finish-pad',
      },
    ],
    checkpoints: [
      {
        index: 1,
        gateCenter: { x: 0, y: 12, z: -82 },
        gateSize: { x: 20, y: 8, z: 4 },
        gateYawDeg: 0,
        spawnPos: { x: 0, y: 10, z: -90 },
        spawnYawDeg: 0,
      },
    ],
    finish: {
      gateCenter: { x: 0, y: 12, z: -175 },
      gateSize: { x: 20, y: 8, z: 4 },
      gateYawDeg: 0,
      padBox: {
        id: 'finish-pad',
        center: { x: 0, y: 8, z: -180 },
        size: { x: 24, y: 4, z: 24 },
      },
    },
  };
}

describe('validateCourse', () => {
  it('accepts a Course satisfying all five invariants', () => {
    const result = validateCourse(makeMinimalValidCourse());
    expect(result.ok).toBe(true);
    expect(result.violations).toEqual([]);
  });

  it('rejects collidable boxes or markers outside ±600 m origin bounds', () => {
    const base = makeMinimalValidCourse();
    const outOfBounds: CourseDefinition = {
      ...base,
      obstacles: [
        {
          id: 'far-pillar',
          center: { x: 598, y: 0, z: 0 },
          size: { x: 10, y: 20, z: 10 }, // corners reach x = 603 > 600
        },
      ],
    };

    const result = validateCourse(outOfBounds);
    expect(result.ok).toBe(false);
    expect(result.violations.some((v) => v.code === 'OUT_OF_BOUNDS')).toBe(true);
  });

  it('rejects a Checkpoint whose spawnPos is not grounded within 0.5 m of a PlatformBox', () => {
    const base = makeMinimalValidCourse();
    const floatingSpawn: CourseDefinition = {
      ...base,
      checkpoints: [
        {
          ...base.checkpoints[0],
          spawnPos: { x: 0, y: 10.75, z: -90 }, // 0.75 m above topY = 10
        },
      ],
    };

    const result = validateCourse(floatingSpawn);
    expect(result.ok).toBe(false);
    expect(result.violations.some((v) => v.code === 'CHECKPOINT_UNGROUNDED')).toBe(true);
  });

  it('rejects a segment whose first Anchor is farther than 55 m from the pad exit edge', () => {
    const base = makeMinimalValidCourse();
    const tooFar: CourseDefinition = {
      ...base,
      anchors: [
        {
          ...base.anchors[0],
          position: { x: 0, y: 30, z: -75 }, // 63 m from start-pad exit edge at z = -12
        },
        base.anchors[1],
      ],
    };

    const result = validateCourse(tooFar);
    expect(result.ok).toBe(false);
    expect(result.violations.some((v) => v.code === 'ANCHOR_UNREACHABLE')).toBe(true);
  });

  it('rejects a segment whose first Anchor is occluded by static geometry from the pad exit edge', () => {
    const base = makeMinimalValidCourse();
    const occluded: CourseDefinition = {
      ...base,
      obstacles: [
        {
          id: 'los-blocker',
          center: { x: 0, y: 18, z: -24 },
          size: { x: 20, y: 24, z: 4 },
        },
      ],
    };

    const result = validateCourse(occluded);
    expect(result.ok).toBe(false);
    expect(result.violations.some((v) => v.code === 'ANCHOR_UNREACHABLE')).toBe(true);
  });

  it('rejects a primary landing Anchor less than +16 m above its receiving deck', () => {
    const base = makeMinimalValidCourse();
    const lowAnchor: CourseDefinition = {
      ...base,
      anchors: [
        {
          ...base.anchors[0],
          position: { x: 0, y: 24, z: -45 }, // 24 - 10 = 14 m < 16 m
        },
        base.anchors[1],
      ],
    };

    const result = validateCourse(lowAnchor);
    expect(result.ok).toBe(false);
    expect(result.violations.some((v) => v.code === 'ANCHOR_TOO_LOW')).toBe(true);
  });

  it('rejects a primary landing Anchor less than +16 m above its receiving deck even without metadata', () => {
    const base = makeMinimalValidCourse();
    const lowBareAnchor: CourseDefinition = {
      ...base,
      anchors: [
        {
          id: 'bare-low-anchor',
          position: { x: 0, y: 24, z: -45 }, // 14 m above cp-1-pad (topY = 10)
        },
        base.anchors[1],
      ],
    };

    const result = validateCourse(lowBareAnchor);
    expect(result.ok).toBe(false);
    expect(result.violations.some((v) => v.code === 'ANCHOR_TOO_LOW')).toBe(true);
  });

  it('allows shortcut Anchors below +16 m without failing primary landing elevation', () => {
    const base = makeMinimalValidCourse();
    const withShortcut: CourseDefinition = {
      ...base,
      anchors: [
        ...base.anchors,
        {
          id: 'shortcut-low',
          position: { x: 18, y: 20, z: -50 },
          isShortcut: true,
          segmentIndex: 0,
        },
      ],
    };

    const result = validateCourse(withShortcut);
    expect(result.ok).toBe(true);
  });

  it('rejects a Course whose lowest playable surface is under 20 m above abyssY', () => {
    const base = makeMinimalValidCourse();
    const lowAbyssClearance: CourseDefinition = {
      ...base,
      ramps: [
        {
          id: 'low-ramp',
          center: { x: 40, y: -23, z: -40 },
          size: { x: 12, y: 2, z: 16 },
          pitchDeg: 0,
        },
      ],
    };

    const result = validateCourse(lowAbyssClearance);
    expect(result.ok).toBe(false);
    expect(result.violations.some((v) => v.code === 'ABYSS_CLEARANCE')).toBe(true);
  });
});
