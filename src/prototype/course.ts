/**
 * PROTOTYPE (#6): Greybox test course + BVH builder.
 * Throwaway level geometry using StaticGeometryGenerator + SAH MeshBVH.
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

THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
THREE.BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree;
THREE.Mesh.prototype.raycast = acceleratedRaycast;

export interface AnchorNode {
  id: number;
  position: THREE.Vector3;
  group: THREE.Group;
  coreMat: THREE.MeshBasicMaterial;
  haloMat: THREE.MeshBasicMaterial;
  coreMesh: THREE.Mesh;
  haloMesh: THREE.Mesh;
}

export interface CheckpointPad {
  index: number;
  position: THREE.Vector3; // spawn feet position
  boundsMin: THREE.Vector3;
  boundsMax: THREE.Vector3;
  ringMat: THREE.MeshBasicMaterial;
}

export interface GreyboxCourse {
  staticGroup: THREE.Group;
  colliderMesh: THREE.Mesh;
  bvh: MeshBVH;
  anchors: AnchorNode[];
  checkpoints: CheckpointPad[];
  abyssY: number;
  dispose: () => void;
}

function addBoxPlatform(
  colliders: THREE.Group,
  visuals: THREE.Group,
  cx: number,
  cy: number,
  cz: number,
  sx: number,
  sy: number,
  sz: number,
  bodyMat: THREE.Material,
  trimMat: THREE.Material,
  addTrim = true
): void {
  const geom = new THREE.BoxGeometry(sx, sy, sz);
  const mesh = new THREE.Mesh(geom, bodyMat);
  mesh.position.set(cx, cy, cz);
  colliders.add(mesh);

  if (addTrim) {
    // Ice-white perimeter trim along top edges for rooftop readability (#5)
    const topY = cy + sy * 0.5 + 0.03;
    const t = 0.22;
    const h = 0.06;
    const north = new THREE.Mesh(new THREE.BoxGeometry(sx, h, t), trimMat);
    north.position.set(cx, topY, cz - sz * 0.5 + t * 0.5);
    const south = new THREE.Mesh(new THREE.BoxGeometry(sx, h, t), trimMat);
    south.position.set(cx, topY, cz + sz * 0.5 - t * 0.5);
    const west = new THREE.Mesh(new THREE.BoxGeometry(t, h, sz), trimMat);
    west.position.set(cx - sx * 0.5 + t * 0.5, topY, cz);
    const east = new THREE.Mesh(new THREE.BoxGeometry(t, h, sz), trimMat);
    east.position.set(cx + sx * 0.5 - t * 0.5, topY, cz);
    visuals.add(north, south, west, east);
  }
}

function addRamp(
  colliders: THREE.Group,
  visuals: THREE.Group,
  startX: number,
  startY: number,
  startZ: number,
  endY: number,
  endZ: number,
  width: number,
  thickness: number,
  bodyMat: THREE.Material,
  chevronMat: THREE.Material
): void {
  const dz = endZ - startZ;
  const dy = endY - startY;
  const length = Math.hypot(dz, dy);
  const angleX = Math.atan2(dy, -dz); // negative dz is forward (-Z)

  const rampGeom = new THREE.BoxGeometry(width, thickness, length);
  const ramp = new THREE.Mesh(rampGeom, bodyMat);
  const midY = (startY + endY) * 0.5 - (Math.cos(angleX) * thickness) * 0.5;
  const midZ = (startZ + endZ) * 0.5;
  ramp.position.set(startX, midY, midZ);
  ramp.rotation.x = angleX;
  colliders.add(ramp);

  // Cyan chevron strips along slide ramp (#5)
  const chevronCount = 6;
  for (let i = 0; i < chevronCount; i++) {
    const t = (i + 0.5) / chevronCount;
    const cy = THREE.MathUtils.lerp(startY, endY, t) + 0.04;
    const cz = THREE.MathUtils.lerp(startZ, endZ, t);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(width * 0.55, 0.05, 0.45), chevronMat);
    strip.position.set(startX, cy, cz);
    strip.rotation.x = angleX;
    visuals.add(strip);
  }
}

export function buildGreyboxCourse(scene: THREE.Scene): GreyboxCourse {
  const colliders = new THREE.Group();
  const visuals = new THREE.Group();
  const staticGroup = new THREE.Group();
  staticGroup.add(colliders, visuals);
  scene.add(staticGroup);

  const rooftopMat = new THREE.MeshLambertMaterial({ color: 0x182034 });
  const pillarMat = new THREE.MeshLambertMaterial({ color: 0x222c44 });
  const bgTowerMat = new THREE.MeshBasicMaterial({ color: 0x0b1020 });
  const trimMat = new THREE.MeshBasicMaterial({ color: 0xcfefff });
  const slideChevronMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });

  // 1. Start Pad (Pad 0): top at y = 2, z = [+14, -14]
  addBoxPlatform(colliders, visuals, 0, 0, 0, 24, 4, 28, rooftopMat, trimMat);

  // 2. Slide Launch Ramp: (z = -14, y = 2) -> (z = -46, y = -8)
  addRamp(colliders, visuals, 0, 2, -14, -8, -46, 14, 2.5, rooftopMat, slideChevronMat);

  // 3. Mid-Air Recovery / Landing Grace Pad (Pad 1): top at y = -2, z = [-99, -125]
  addBoxPlatform(colliders, visuals, 0, -4, -112, 24, 4, 26, rooftopMat, trimMat);

  // 4. Corner-Turn & Occlusion Test Tower (Pad 2): top at y = 4, z = [-225, -259]
  addBoxPlatform(colliders, visuals, 0, 2, -242, 34, 4, 34, rooftopMat, trimMat);
  // Tall corner pillar for testing LOS check + mid-swing corner graze
  addBoxPlatform(colliders, visuals, 10, 14, -255, 6, 24, 6, pillarMat, trimMat, false);

  // 5. Low-Clearance Ground-Attach Runway (Pad 3): top at y = 4, z = [-288, -352]
  addBoxPlatform(colliders, visuals, 0, 2, -320, 22, 4, 64, rooftopMat, trimMat);

  // 6. Finale Practice Plaza (Pad 4): top at y = 12, z = [-463, -507]
  addBoxPlatform(colliders, visuals, 0, 10, -485, 44, 4, 44, rooftopMat, trimMat);

  // Side parkour step-platforms near start for quick ground/slide/jump testing
  addBoxPlatform(colliders, visuals, -18, 2.5, -2, 8, 5, 16, pillarMat, trimMat);
  addBoxPlatform(colliders, visuals, 18, 4.5, -6, 8, 9, 14, pillarMat, trimMat);

  // Background brutalist skyline silhouettes (non-collidable, recessed in fog)
  const bgSpecs: [number, number, number, number, number, number][] = [
    [-65, -20, -40, 26, 120, 26],
    [70, -25, -55, 32, 130, 28],
    [-80, -10, -140, 34, 150, 34],
    [82, -15, -165, 30, 140, 32],
    [-75, -15, -250, 38, 160, 38],
    [85, -10, -280, 34, 155, 34],
    [-70, -20, -375, 32, 145, 30],
    [72, -15, -400, 36, 150, 36],
    [-90, -10, -490, 40, 170, 40],
    [90, -10, -510, 40, 180, 40],
    [0, -15, -585, 60, 190, 35],
  ];
  for (const [x, y, z, w, h, d] of bgSpecs) {
    const bg = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), bgTowerMat);
    bg.position.set(x, y, z);
    visuals.add(bg);
  }

  // Crimson Abyss plane below skyline (#5)
  const abyssY = -28;
  const abyssMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1400, 1400),
    new THREE.MeshBasicMaterial({
      color: 0xe11d48,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  abyssMesh.rotation.x = -Math.PI / 2;
  abyssMesh.position.set(0, abyssY - 2, -250);
  visuals.add(abyssMesh);

  // Build single SAH MeshBVH over static colliders
  colliders.updateMatrixWorld(true);
  const generator = new StaticGeometryGenerator(colliders);
  generator.applyWorldTransforms = true;
  const mergedGeometry = generator.generate();
  const bvh = new MeshBVH(mergedGeometry, { strategy: SAH });
  mergedGeometry.boundsTree = bvh;

  // Invisible collider mesh used by Raycaster (firstHitOnly LOS checks)
  const colliderMesh = new THREE.Mesh(
    mergedGeometry,
    new THREE.MeshBasicMaterial({ visible: false })
  );
  staticGroup.add(colliderMesh);

  // Designated Anchors (#3 / #5)
  const anchorPositions: THREE.Vector3[] = [
    new THREE.Vector3(0, 18, -72),     // 0: Post-ramp canyon entry
    new THREE.Vector3(-14, 22, -148),  // 1: Left carve
    new THREE.Vector3(14, 24, -196),   // 2: Right carve
    new THREE.Vector3(22, 22, -278),   // 3: Behind/right of corner pillar (LOS test)
    new THREE.Vector3(-24, 22, -278),  // 4: Open left route past tower
    new THREE.Vector3(0, 14, -320),    // 5: Low-clearance above runway (tests auto-shorten)
    new THREE.Vector3(0, 30, -384),    // 6: Big pendulum 1
    new THREE.Vector3(0, 32, -434),    // 7: Big pendulum 2
    new THREE.Vector3(-26, 28, -485),  // 8: Finale plaza left
    new THREE.Vector3(26, 28, -485),   // 9: Finale plaza right
    new THREE.Vector3(0, 34, -515),    // 10: Finale plaza deep
  ];

  const anchorCoreGeo = new THREE.OctahedronGeometry(0.95, 0);
  const anchorHaloGeo = new THREE.TorusGeometry(1.75, 0.08, 8, 28);

  const anchors: AnchorNode[] = anchorPositions.map((pos, id) => {
    const group = new THREE.Group();
    group.position.copy(pos);

    const coreMat = new THREE.MeshBasicMaterial({
      color: 0x64748b,
      wireframe: true,
    });
    const haloMat = new THREE.MeshBasicMaterial({
      color: 0x64748b,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    const coreMesh = new THREE.Mesh(anchorCoreGeo, coreMat);
    const haloMesh = new THREE.Mesh(anchorHaloGeo, haloMat);
    group.add(coreMesh, haloMesh);
    visuals.add(group);

    return { id, position: pos, group, coreMat, haloMat, coreMesh, haloMesh };
  });

  // Practice respawn pads so falling into Abyss puts you back at the latest reached rooftop
  const checkpointDefs: Array<{ x: number; y: number; z: number; sx: number; sz: number }> = [
    { x: 0, y: 2, z: 8, sx: 24, sz: 28 },
    { x: 0, y: -2, z: -112, sx: 24, sz: 26 },
    { x: 0, y: 4, z: -242, sx: 34, sz: 34 },
    { x: 0, y: 4, z: -300, sx: 22, sz: 64 },
    { x: 0, y: 12, z: -485, sx: 44, sz: 44 },
  ];

  const checkpoints: CheckpointPad[] = checkpointDefs.map((def, index) => {
    const ringGeo = new THREE.RingGeometry(1.4, 1.75, 32);
    const ringMat = new THREE.MeshBasicMaterial({
      color: index === 0 ? 0x00f5a0 : 0x334155,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.75,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(def.x, def.y + 0.04, def.z);
    visuals.add(ring);

    return {
      index,
      position: new THREE.Vector3(def.x, def.y, def.z),
      boundsMin: new THREE.Vector3(def.x - def.sx * 0.5, def.y - 1, def.z - def.sz * 0.5),
      boundsMax: new THREE.Vector3(def.x + def.sx * 0.5, def.y + 6, def.z + def.sz * 0.5),
      ringMat,
    };
  });

  return {
    staticGroup,
    colliderMesh,
    bvh,
    anchors,
    checkpoints,
    abyssY,
    dispose: () => {
      mergedGeometry.disposeBoundsTree();
      mergedGeometry.dispose();
      scene.remove(staticGroup);
    },
  };
}
