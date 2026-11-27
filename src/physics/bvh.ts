/**
 * StaticGeometryGenerator + SAH MeshBVH compilation, LOS raycast, and teardown.
 * Executes headlessly in Node/Vitest as well as in the browser.
 */
import * as THREE from 'three';
import {
  acceleratedRaycast,
  computeBoundsTree,
  disposeBoundsTree,
  MeshBVH,
  SAH,
  StaticGeometryGenerator,
} from 'three-mesh-bvh';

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

const _rayDir = new THREE.Vector3();
const _ray = new THREE.Ray();

/**
 * Checks whether static BVH geometry leaves an unobstructed line of sight
 * from `origin` to `target`.
 */
export function hasBVHLineOfSight(
  bvh: MeshBVH,
  origin: THREE.Vector3,
  target: THREE.Vector3,
  margin = 0.05
): boolean {
  _rayDir.subVectors(target, origin);
  const dist = _rayDir.length();
  if (dist < 1e-5) return true;
  _rayDir.divideScalar(dist);
  _ray.set(origin, _rayDir);

  const hit = bvh.raycastFirst(_ray, THREE.DoubleSide);
  return hit === null || hit.distance >= dist - margin;
}
