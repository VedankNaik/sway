/**
 * Procedural Course geometry builders & MeshBVH compilation.
 * Spec: docs/spec/sway-v1.md §7.1 & §8.1.
 */
import * as THREE from 'three';
import { compileCourseBVH, type CompiledCourseBVH } from '../physics/bvh';
import type {
  CourseDefinition,
  OrientedBoxSpec,
  PlatformBox,
  SlideRamp,
} from './types';

const DEG_TO_RAD = Math.PI / 180;

export const COURSE_COLORS = {
  rooftop: 0x182034,
  obstacle: 0x222c44,
  skylineTower: 0x0b1020,
  perimeterTrim: 0xcfefff,
  slideChevron: 0x38bdf8,
} as const;

export interface BuiltCourseGeometry {
  readonly staticGroup: THREE.Group;
  readonly collidersGroup: THREE.Group;
  readonly visualsGroup: THREE.Group;
  readonly skylineGroup: THREE.Group;
  readonly compiledBvh: CompiledCourseBVH;
  readonly dispose: () => void;
}

function applyBoxTransform(
  object: THREE.Object3D,
  box: OrientedBoxSpec
): void {
  object.position.set(box.center.x, box.center.y, box.center.z);
  object.rotation.order = 'YXZ';
  object.rotation.y = (box.yawDeg ?? 0) * DEG_TO_RAD;
  object.rotation.x = (box.pitchDeg ?? 0) * DEG_TO_RAD;
}

function createOrientedBoxMesh(
  name: string,
  box: OrientedBoxSpec,
  material: THREE.Material
): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(box.size.x, box.size.y, box.size.z),
    material
  );
  mesh.name = name;
  applyBoxTransform(mesh, box);
  return mesh;
}

function buildPlatformBox(
  platform: PlatformBox,
  colliders: THREE.Group,
  visuals: THREE.Group,
  rooftopMat: THREE.Material,
  trimMat: THREE.Material
): void {
  const { x: sx, y: sy, z: sz } = platform.size;
  colliders.add(createOrientedBoxMesh(platform.id, platform, rooftopMat));

  // Cool ice-white (#CFEFFF) perimeter lip trim rotated with the platform
  const trimGroup = new THREE.Group();
  trimGroup.name = `${platform.id}-trim`;
  applyBoxTransform(trimGroup, platform);

  const trimY = sy * 0.5 + 0.03;
  const thickness = 0.24;
  const height = 0.06;

  const edges: Array<[number, number, number, number, number]> = [
    [sx, thickness, 0, trimY, -sz * 0.5 + thickness * 0.5],
    [sx, thickness, 0, trimY, sz * 0.5 - thickness * 0.5],
    [thickness, sz, -sx * 0.5 + thickness * 0.5, trimY, 0],
    [thickness, sz, sx * 0.5 - thickness * 0.5, trimY, 0],
  ];

  for (const [w, d, px, py, pz] of edges) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(w, height, d), trimMat);
    strip.position.set(px, py, pz);
    trimGroup.add(strip);
  }

  visuals.add(trimGroup);
}

function buildSlideRamp(
  ramp: SlideRamp,
  colliders: THREE.Group,
  visuals: THREE.Group,
  rooftopMat: THREE.Material,
  chevronMat: THREE.Material
): void {
  const { x: sx, y: sy, z: sz } = ramp.size;
  colliders.add(createOrientedBoxMesh(ramp.id, ramp, rooftopMat));

  // Cyan (#38BDF8) directional V-chevron strips pointing down-ramp (-Z)
  const chevronGroup = new THREE.Group();
  chevronGroup.name = `${ramp.id}-chevrons`;
  applyBoxTransform(chevronGroup, ramp);

  const count = Math.max(3, Math.floor(sz / 5.5));
  const topY = sy * 0.5 + 0.035;
  const wingLen = sx * 0.3;
  const wingAngle = 32 * DEG_TO_RAD;
  const wingOffsetX = wingLen * 0.42;

  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count - 0.5;
    const centerZ = -t * sz;

    for (const side of [-1, 1] as const) {
      const wing = new THREE.Mesh(
        new THREE.BoxGeometry(wingLen, 0.05, 0.42),
        chevronMat
      );
      wing.position.set(side * wingOffsetX, topY, centerZ);
      wing.rotation.y = side * wingAngle;
      chevronGroup.add(wing);
    }
  }

  visuals.add(chevronGroup);
}

export function buildCourseGeometry(course: CourseDefinition): BuiltCourseGeometry {
  const staticGroup = new THREE.Group();
  const collidersGroup = new THREE.Group();
  const visualsGroup = new THREE.Group();
  const skylineGroup = new THREE.Group();

  staticGroup.name = `course-${course.id}`;
  collidersGroup.name = 'course-colliders';
  visualsGroup.name = 'course-visuals';
  skylineGroup.name = 'course-skyline-towers';
  staticGroup.add(collidersGroup, visualsGroup, skylineGroup);

  const rooftopMat = new THREE.MeshLambertMaterial({ color: COURSE_COLORS.rooftop });
  const obstacleMat = new THREE.MeshLambertMaterial({ color: COURSE_COLORS.obstacle });
  const skylineMat = new THREE.MeshBasicMaterial({ color: COURSE_COLORS.skylineTower });
  const trimMat = new THREE.MeshBasicMaterial({ color: COURSE_COLORS.perimeterTrim });
  const chevronMat = new THREE.MeshBasicMaterial({ color: COURSE_COLORS.slideChevron });

  for (const platform of course.platforms) {
    buildPlatformBox(platform, collidersGroup, visualsGroup, rooftopMat, trimMat);
  }
  buildPlatformBox(
    course.finish.padBox,
    collidersGroup,
    visualsGroup,
    rooftopMat,
    trimMat
  );

  for (const ramp of course.ramps) {
    buildSlideRamp(ramp, collidersGroup, visualsGroup, rooftopMat, chevronMat);
  }

  for (const obstacle of course.obstacles) {
    collidersGroup.add(createOrientedBoxMesh(obstacle.id, obstacle, obstacleMat));
  }

  for (const tower of course.skylineTowers) {
    skylineGroup.add(createOrientedBoxMesh(tower.id, tower, skylineMat));
  }

  const compiledBvh = compileCourseBVH(collidersGroup);

  const dispose = (): void => {
    compiledBvh.dispose();
    staticGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
      }
    });
    rooftopMat.dispose();
    obstacleMat.dispose();
    skylineMat.dispose();
    trimMat.dispose();
    chevronMat.dispose();
  };

  return {
    staticGroup,
    collidersGroup,
    visualsGroup,
    skylineGroup,
    compiledBvh,
    dispose,
  };
}
