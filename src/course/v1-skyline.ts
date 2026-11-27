/**
 * Authored 5-segment dogleg/S-curve v1 Course ('v1-skyline').
 * Spec: docs/spec/sway-v1.md §7.2.
 */
import { COURSE_BOUNDS } from '../config/params';
import type { CourseDefinition } from './types';

export const V1_SKYLINE_COURSE: CourseDefinition = {
  id: 'v1-skyline',
  name: 'v1 Skyline',
  abyssY: COURSE_BOUNDS.defaultAbyssY,

  start: {
    padId: 'start-pad',
    spawnPos: { x: 0, y: 32, z: 6 },
    spawnYawDeg: 0,
  },

  platforms: [
    // Start Pad: top at y = +32 m
    {
      id: 'start-pad',
      center: { x: 0, y: 28, z: 0 },
      size: { x: 26, y: 8, z: 28 },
      yawDeg: 0,
    },
    // CP 1 Pad: top at y = +12 m (75.9 m single-Swing gap past seg1-ramp exit)
    {
      id: 'cp-1-pad',
      center: { x: 0, y: 8, z: -136 },
      size: { x: 28, y: 8, z: 32 },
      yawDeg: 0,
    },
    // CP 2 Pad: top at y = +10 m, oriented along +X (-90 deg) after ~141 m canyon carve
    {
      id: 'cp-2-pad',
      center: { x: 170, y: 6, z: -155 },
      size: { x: 30, y: 8, z: 32 },
      yawDeg: -90,
    },
    // Segment 3 low-profile speed deck runway: top at y = -6.1 m
    {
      id: 'seg3-runway',
      center: { x: 241.8, y: -9.1, z: -155 },
      size: { x: 32, y: 6, z: 18 },
      yawDeg: 0,
    },
    // CP 3 Pad: top at y = -4 m (81.2 m gap past seg3-runway)
    {
      id: 'cp-3-pad',
      center: { x: 354, y: -8, z: -155 },
      size: { x: 30, y: 8, z: 30 },
      yawDeg: 0,
    },
    // CP 4 Pad: top at y = +6 m (190 m continuous aerial canyon from CP 3)
    {
      id: 'cp-4-pad',
      center: { x: 354, y: 2, z: 66 },
      size: { x: 30, y: 8, z: 32 },
      yawDeg: 180,
    },
  ],

  ramps: [
    // Segment 1: -20 deg downward SlideRamp from Start Pad (y=32, z=-14) to (y=21.06, z=-44.07)
    {
      id: 'seg1-ramp',
      center: { x: 0, y: 25.118, z: -28.522 },
      size: { x: 16, y: 3, z: 32 },
      yawDeg: 0,
      pitchDeg: -20,
    },
    // Segment 3: -22 deg downward SlideRamp from CP 2 (x=186, y=10) to seg3-runway (x=225.87, y=-6.1)
    {
      id: 'seg3-ramp',
      center: { x: 205.373, y: 0.555, z: -155 },
      size: { x: 18, y: 3, z: 43 },
      yawDeg: -90,
      pitchDeg: -22,
    },
    // Segment 5: +14 deg upward Slide kicker from CP 4 (x=339, y=6) toward Spire Ascent
    {
      id: 'seg5-kicker',
      center: { x: 329.904, y: 6.722, z: 66 },
      size: { x: 16, y: 3, z: 18 },
      yawDeg: 90,
      pitchDeg: 14,
    },
  ],

  obstacles: [
    // Segment 2: occluding hero tower inside the ~75 deg right carve
    {
      id: 'obs-hero-tower',
      center: { x: 88, y: 16, z: -134 },
      size: { x: 18, y: 56, z: 18 },
      yawDeg: -15,
    },
    // Segment 3: overhead beam over the low-profile speed deck (3.0 m Slide clearance)
    {
      id: 'obs-seg3-beam',
      center: { x: 243, y: -1.6, z: -155 },
      size: { x: 4, y: 3, z: 20 },
      yawDeg: 0,
    },
  ],

  skylineTowers: [
    { id: 'sky-01', center: { x: -72, y: -8, z: -58 }, size: { x: 28, y: 92, z: 28 } },
    { id: 'sky-02', center: { x: 64, y: -4, z: -48 }, size: { x: 32, y: 84, z: 30 } },
    { id: 'sky-03', center: { x: -64, y: -12, z: -176 }, size: { x: 34, y: 96, z: 34 } },
    { id: 'sky-04', center: { x: 128, y: -6, z: -228 }, size: { x: 38, y: 108, z: 38 }, yawDeg: 18 },
    { id: 'sky-05', center: { x: 263, y: -10, z: -232 }, size: { x: 36, y: 100, z: 32 } },
    { id: 'sky-06', center: { x: 427, y: -8, z: -130 }, size: { x: 40, y: 112, z: 40 }, yawDeg: -12 },
    { id: 'sky-07', center: { x: 283, y: -14, z: -60 }, size: { x: 30, y: 86, z: 30 } },
    { id: 'sky-08', center: { x: 431, y: -6, z: 18 }, size: { x: 36, y: 104, z: 36 } },
    { id: 'sky-09', center: { x: 260, y: 0, z: 142 }, size: { x: 38, y: 118, z: 38 }, yawDeg: 22 },
    { id: 'sky-10', center: { x: 120, y: 6, z: 118 }, size: { x: 34, y: 124, z: 34 } },
  ],

  anchors: [
    // Segment 1 (Start -> CP 1)
    {
      id: 'seg1-a1',
      position: { x: 0, y: 32, z: -64 },
      segmentIndex: 0,
      receivingPlatformId: 'cp-1-pad',
    },
    {
      id: 'shortcut-1',
      position: { x: 20, y: 30, z: -92 },
      isShortcut: true,
      segmentIndex: 0,
    },

    // Segment 2 (CP 1 -> CP 2): 2 staggered Anchors around hero tower
    {
      id: 'seg2-a1',
      position: { x: 54, y: 28, z: -162 },
      segmentIndex: 1,
    },
    {
      id: 'seg2-a2',
      position: { x: 118, y: 30, z: -152 },
      segmentIndex: 1,
      receivingPlatformId: 'cp-2-pad',
    },

    // Segment 3 (CP 2 -> CP 3): low-clearance runway Anchor + gap landing Anchor
    {
      id: 'seg3-a1',
      position: { x: 233, y: 14, z: -155 },
      segmentIndex: 2,
      receivingPlatformId: 'cp-3-pad',
    },
    {
      id: 'seg3-a2',
      position: { x: 299, y: 15, z: -155 },
      segmentIndex: 2,
      receivingPlatformId: 'cp-3-pad',
    },

    // Segment 4 (CP 3 -> CP 4): 3 alternating left/right Anchors in deep canyon S-curve
    {
      id: 'seg4-a1',
      position: { x: 334, y: 14, z: -104 },
      segmentIndex: 3,
    },
    {
      id: 'seg4-a2',
      position: { x: 374, y: 8, z: -44 },
      segmentIndex: 3,
    },
    {
      id: 'seg4-a3',
      position: { x: 337, y: 24, z: 16 },
      segmentIndex: 3,
      receivingPlatformId: 'cp-4-pad',
    },
    {
      id: 'shortcut-2',
      position: { x: 375, y: 26, z: -42 },
      isShortcut: true,
      segmentIndex: 3,
    },

    // Segment 5 (CP 4 -> Finish): ascending 2-Anchor climb
    {
      id: 'seg5-a1',
      position: { x: 297, y: 26, z: 66 },
      segmentIndex: 4,
    },
    {
      id: 'seg5-a2',
      position: { x: 241, y: 41, z: 66 },
      segmentIndex: 4,
      receivingPlatformId: 'finish-pad',
    },
  ],

  checkpoints: [
    {
      index: 1,
      gateCenter: { x: 0, y: 16, z: -128 },
      gateSize: { x: 24, y: 8, z: 4 },
      gateYawDeg: 0,
      spawnPos: { x: 0, y: 12, z: -136 },
      spawnYawDeg: -75,
    },
    {
      index: 2,
      gateCenter: { x: 161, y: 14, z: -155 },
      gateSize: { x: 26, y: 8, z: 4 },
      gateYawDeg: -90,
      spawnPos: { x: 170, y: 10, z: -155 },
      spawnYawDeg: -90,
    },
    {
      index: 3,
      gateCenter: { x: 343, y: 0, z: -155 },
      gateSize: { x: 26, y: 8, z: 4 },
      gateYawDeg: -90,
      spawnPos: { x: 354, y: -4, z: -155 },
      spawnYawDeg: 180,
    },
    {
      index: 4,
      gateCenter: { x: 354, y: 10, z: 54 },
      gateSize: { x: 26, y: 8, z: 4 },
      gateYawDeg: 180,
      spawnPos: { x: 354, y: 6, z: 66 },
      spawnYawDeg: 90,
    },
  ],

  finish: {
    gateCenter: { x: 189, y: 28, z: 66 },
    gateSize: { x: 26, y: 10, z: 4 },
    gateYawDeg: 90,
    padBox: {
      id: 'finish-pad',
      center: { x: 181, y: 20, z: 66 },
      size: { x: 32, y: 8, z: 32 },
      yawDeg: 90,
    },
  },
};
