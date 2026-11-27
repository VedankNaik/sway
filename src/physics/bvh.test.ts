import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildCourseGeometry } from '../course/builder';
import { V1_SKYLINE_COURSE } from '../course/v1-skyline';
import { hasBVHLineOfSight } from './bvh';

describe('Course MeshBVH compilation and teardown', () => {
  it('compiles an SAH MeshBVH from Course colliders, checks LOS, and disposes cleanly', () => {
    const built = buildCourseGeometry(V1_SKYLINE_COURSE);

    try {
      const { compiledBvh, skylineGroup } = built;
      expect(compiledBvh.geometry.boundsTree).toBe(compiledBvh.bvh);
      expect(skylineGroup.children).toHaveLength(V1_SKYLINE_COURSE.skylineTowers.length);

      // Clear LOS from Start pad exit edge eye-height to Segment 1 first Anchor
      const startEye = new THREE.Vector3(0, 33.62, -14);
      const seg1Anchor = new THREE.Vector3(0, 32, -64);
      expect(hasBVHLineOfSight(compiledBvh.bvh, startEye, seg1Anchor)).toBe(true);

      // Blocked LOS straight through Segment 2's occluding hero tower
      const cp1Eye = new THREE.Vector3(14, 13.62, -136);
      const behindHeroTower = new THREE.Vector3(140, 16, -134);
      expect(hasBVHLineOfSight(compiledBvh.bvh, cp1Eye, behindHeroTower)).toBe(false);

      // Visual-only SkylineTower is excluded from BVH collision/LOS
      const tower = V1_SKYLINE_COURSE.skylineTowers[0];
      const beforeTower = new THREE.Vector3(tower.center.x - 40, tower.center.y, tower.center.z);
      const afterTower = new THREE.Vector3(tower.center.x + 40, tower.center.y, tower.center.z);
      expect(hasBVHLineOfSight(compiledBvh.bvh, beforeTower, afterTower)).toBe(true);
    } finally {
      built.dispose();
    }

    expect(built.compiledBvh.geometry.boundsTree).toBeNull();
  });
});
