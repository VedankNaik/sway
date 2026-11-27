/**
 * StaticGeometryGenerator + SAH MeshBVH compilation, LOS raycast, capsule shapecast, and teardown.
 * Executes headlessly in Node/Vitest as well as in the browser.
 */
import * as THREE from 'three';
import {
  acceleratedRaycast,
  computeBoundsTree,
  disposeBoundsTree,
  ExtendedTriangle,
  MeshBVH,
  SAH,
  StaticGeometryGenerator,
} from 'three-mesh-bvh';
import { PLAYER_CAPSULE } from '../config/params';
import type { Vec3 } from '../course/types';
import type { CapsuleCollisionResult, ColliderWorld } from './types';

export type BVHBufferGeometry = THREE.BufferGeometry & {
  boundsTree?: MeshBVH | null;
  computeBoundsTree?: typeof computeBoundsTree;
  disposeBoundsTree?: typeof disposeBoundsTree;
};

export interface CompiledCourseBVH {
  readonly colliderMesh: THREE.Mesh;
  readonly geometry: BVHBufferGeometry;
  readonly bvh: MeshBVH;
  readonly dispose: () => void;
}

let extensionsRegistered = false;

export function registerBVHExtensions(): void {
  if (extensionsRegistered) return;
  const proto = THREE.BufferGeometry.prototype as BVHBufferGeometry;
  proto.computeBoundsTree = computeBoundsTree;
  proto.disposeBoundsTree = disposeBoundsTree;
  THREE.Mesh.prototype.raycast = acceleratedRaycast;
  extensionsRegistered = true;
}

export function compileCourseBVH(collidersGroup: THREE.Group): CompiledCourseBVH {
  registerBVHExtensions();
  collidersGroup.updateMatrixWorld(true);

  const generator = new StaticGeometryGenerator(collidersGroup);
  const geometry = generator.generate() as BVHBufferGeometry;
  const bvh = new MeshBVH(geometry, { strategy: SAH });
  geometry.boundsTree = bvh;

  const colliderMesh = new THREE.Mesh(geometry);
  colliderMesh.name = 'course-collider-bvh';

  const dispose = (): void => {
    if (geometry.boundsTree) {
      geometry.disposeBoundsTree?.();
    }
    geometry.dispose();
  };

  return { colliderMesh, geometry, bvh, dispose };
}

const _rayOrigin = new THREE.Vector3();
const _rayDir = new THREE.Vector3();
const _ray = new THREE.Ray();

/**
 * Checks whether static BVH geometry leaves an unobstructed line of sight
 * from `origin` to `target`.
 */
export function hasBVHLineOfSight(
  bvh: MeshBVH,
  origin: THREE.Vector3 | Vec3,
  target: THREE.Vector3 | Vec3,
  margin = 0.05
): boolean {
  _rayOrigin.set(origin.x, origin.y, origin.z);
  _rayDir.set(target.x - origin.x, target.y - origin.y, target.z - origin.z);
  const dist = _rayDir.length();
  if (dist < 1e-5) return true;
  _rayDir.divideScalar(dist);
  _ray.set(_rayOrigin, _rayDir);

  const hit = bvh.raycastFirst(_ray, THREE.DoubleSide, 0.2, Math.max(0.2, dist - margin));
  return hit === null;
}

const _capsuleSeg = new THREE.Line3();
const _capsuleBox = new THREE.Box3();
const _triPoint = new THREE.Vector3();
const _capsulePoint = new THREE.Vector3();
const _pushDir = new THREE.Vector3();
const _triNormal = new THREE.Vector3();
const _velVec = new THREE.Vector3();

function expandCapsuleBox(seg: THREE.Line3, radius: number, out: THREE.Box3): void {
  out.makeEmpty();
  out.expandByPoint(seg.start);
  out.expandByPoint(seg.end);
  out.min.addScalar(-radius);
  out.max.addScalar(radius);
}

/**
 * Resolves a vertical player capsule against static `MeshBVH` triangles via `shapecast`.
 */
export function resolveBVHCapsuleCollision(
  bvh: MeshBVH,
  pos: Vec3,
  vel: Vec3,
  radius: number,
  height: number
): CapsuleCollisionResult {
  _capsuleSeg.start.set(pos.x, pos.y + radius, pos.z);
  _capsuleSeg.end.set(pos.x, pos.y + height - radius, pos.z);
  expandCapsuleBox(_capsuleSeg, radius, _capsuleBox);

  _velVec.set(vel.x, vel.y, vel.z);

  let grounded = false;
  let bestGroundY = 0;
  const bestNormal = { x: 0, y: 1, z: 0 };
  let impactDownSpeed = 0;

  bvh.shapecast({
    intersectsBounds: (box) => box.intersectsBox(_capsuleBox),
    intersectsTriangle: (tri: ExtendedTriangle) => {
      const dist = tri.closestPointToSegment(_capsuleSeg, _triPoint, _capsulePoint);
      if (dist >= radius) return;

      const depth = radius - dist;
      if (dist > 1e-6) {
        _pushDir.subVectors(_capsulePoint, _triPoint).multiplyScalar(1 / dist);
      } else {
        tri.getNormal(_triNormal);
        _pushDir.copy(_triNormal);
      }

      _capsuleSeg.start.addScaledVector(_pushDir, depth);
      _capsuleSeg.end.addScaledVector(_pushDir, depth);
      expandCapsuleBox(_capsuleSeg, radius, _capsuleBox);

      if (_pushDir.y > 0.65) {
        grounded = true;
        if (_pushDir.y > bestGroundY) {
          bestGroundY = _pushDir.y;
          bestNormal.x = _pushDir.x;
          bestNormal.y = _pushDir.y;
          bestNormal.z = _pushDir.z;
        }
        if (_velVec.y < -impactDownSpeed) {
          impactDownSpeed = -_velVec.y;
        }
      }

      const vn = _velVec.dot(_pushDir);
      if (vn < 0) {
        _velVec.addScaledVector(_pushDir, -vn);
      }
    },
  });

  return {
    pos: {
      x: _capsuleSeg.start.x,
      y: _capsuleSeg.start.y - radius,
      z: _capsuleSeg.start.z,
    },
    vel: { x: _velVec.x, y: _velVec.y, z: _velVec.z },
    grounded,
    groundNormal: bestNormal,
    impactDownSpeed,
  };
}

export function computeSubstepCount(
  speed: number,
  dt: number,
  capsuleRadius = PLAYER_CAPSULE.radius
): number {
  const maxStepDisp = 0.5 * capsuleRadius;
  return Math.max(1, Math.min(32, Math.ceil((speed * dt) / maxStepDisp)));
}

export function createBVHColliderWorld(bvh: MeshBVH): ColliderWorld {
  return {
    hasLineOfSight(origin, target) {
      return hasBVHLineOfSight(bvh, origin, target);
    },
    resolveCapsule(pos, vel, radius, height) {
      return resolveBVHCapsuleCollision(bvh, pos, vel, radius, height);
    },
  };
}
