/**
 * WebGL2 1-pass hardware-MSAA forward renderer, FogExp2, crimson Abyss horizon haze,
 * Checkpoint/Finish arches & sky-beams, and opt-in pmndrs/postprocessing BloomEffect.
 * Spec: docs/spec/sway-v1.md §8.1 & docs/adr/0001-threejs-rendering-and-traversal-stack.md.
 */
import { BloomEffect, EffectComposer, EffectPass, RenderPass } from 'postprocessing';
import * as THREE from 'three';
import type { BuiltCourseGeometry } from '../course/builder';
import type { CheckpointDef, CourseDefinition, FinishDef } from '../course/types';

const DEG_TO_RAD = Math.PI / 180;

export const SCENE_PALETTE = {
  sky: 0x070913,
  abyssHaze: 0xe11d48,
  checkpointActive: 0x00f5a0,
  checkpointCleared: 0x1a5e46,
  checkpointFuture: 0x38bdf8,
  finishCore: 0xffffff,
  finishCyan: 0x00f0ff,
  finishViolet: 0xa855f7,
} as const;

interface CheckpointVisual {
  readonly index: number;
  readonly archMat: THREE.MeshBasicMaterial;
  readonly beamMat: THREE.MeshBasicMaterial;
}

export interface SwaySceneRenderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly setBloomEnabled: (enabled: boolean) => void;
  readonly updateGateVisuals: (nextCheckpointIndex: number, elapsedSec: number) => void;
  readonly resize: (width: number, height: number) => void;
  readonly render: () => void;
  readonly dispose: () => void;
}

function addArchFrameMeshes(
  group: THREE.Group,
  gateSize: { readonly x: number; readonly y: number },
  thickness: number,
  mat: THREE.Material,
  geometriesToDispose: THREE.BufferGeometry[]
): void {
  const halfW = gateSize.x * 0.5;
  const halfH = gateSize.y * 0.5;
  const postGeo = new THREE.BoxGeometry(thickness, gateSize.y, thickness);
  const lintelGeo = new THREE.BoxGeometry(gateSize.x + thickness, thickness, thickness);
  geometriesToDispose.push(postGeo, lintelGeo);

  const leftPost = new THREE.Mesh(postGeo, mat);
  leftPost.position.set(-halfW, 0, 0);
  const rightPost = new THREE.Mesh(postGeo, mat);
  rightPost.position.set(halfW, 0, 0);
  const lintel = new THREE.Mesh(lintelGeo, mat);
  lintel.position.set(0, halfH, 0);
  group.add(leftPost, rightPost, lintel);
}

function buildCheckpointVisual(
  cp: CheckpointDef,
  parent: THREE.Group,
  geometriesToDispose: THREE.BufferGeometry[]
): CheckpointVisual {
  const group = new THREE.Group();
  group.position.set(cp.gateCenter.x, cp.gateCenter.y, cp.gateCenter.z);
  group.rotation.y = cp.gateYawDeg * DEG_TO_RAD;

  const archMat = new THREE.MeshBasicMaterial({
    color: SCENE_PALETTE.checkpointActive,
    transparent: true,
    opacity: 0.9,
  });
  const beamMat = new THREE.MeshBasicMaterial({
    color: SCENE_PALETTE.checkpointActive,
    transparent: true,
    opacity: 0.22,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  addArchFrameMeshes(group, cp.gateSize, 0.45, archMat, geometriesToDispose);

  const beamGeo = new THREE.CylinderGeometry(1.1, 2.2, 160, 12, 1, true);
  geometriesToDispose.push(beamGeo);
  const beam = new THREE.Mesh(beamGeo, beamMat);
  beam.position.set(0, 80, 0);

  group.add(beam);
  parent.add(group);

  return { index: cp.index, archMat, beamMat };
}

function buildFinishVisual(
  finish: FinishDef,
  parent: THREE.Group,
  geometriesToDispose: THREE.BufferGeometry[],
  materialsToDispose: THREE.Material[]
): { ringCyan: THREE.Mesh; ringViolet: THREE.Mesh } {
  const group = new THREE.Group();
  group.position.set(finish.gateCenter.x, finish.gateCenter.y, finish.gateCenter.z);
  group.rotation.y = finish.gateYawDeg * DEG_TO_RAD;

  const coreMat = new THREE.MeshBasicMaterial({ color: SCENE_PALETTE.finishCore });
  const cyanMat = new THREE.MeshBasicMaterial({
    color: SCENE_PALETTE.finishCyan,
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const violetMat = new THREE.MeshBasicMaterial({
    color: SCENE_PALETTE.finishViolet,
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const beamMat = new THREE.MeshBasicMaterial({
    color: SCENE_PALETTE.finishCyan,
    transparent: true,
    opacity: 0.28,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  materialsToDispose.push(coreMat, cyanMat, violetMat, beamMat);

  addArchFrameMeshes(group, finish.gateSize, 0.6, coreMat, geometriesToDispose);

  const ringCyanGeo = new THREE.TorusGeometry(6.5, 0.24, 8, 36);
  const ringVioletGeo = new THREE.TorusGeometry(8.0, 0.2, 8, 36);
  const beamGeo = new THREE.CylinderGeometry(1.8, 3.6, 260, 16, 1, true);
  geometriesToDispose.push(ringCyanGeo, ringVioletGeo, beamGeo);

  const ringCyan = new THREE.Mesh(ringCyanGeo, cyanMat);
  const ringViolet = new THREE.Mesh(ringVioletGeo, violetMat);
  const beam = new THREE.Mesh(beamGeo, beamMat);
  beam.position.set(0, 130, 0);

  group.add(ringCyan, ringViolet, beam);
  parent.add(group);

  return { ringCyan, ringViolet };
}

export function createSwayScene(
  container: HTMLElement,
  course: CourseDefinition,
  builtCourse: BuiltCourseGeometry,
  initialFov: number
): SwaySceneRenderer {
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.shadowMap.enabled = false;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.domElement.style.display = 'block';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(SCENE_PALETTE.sky);
  scene.fog = new THREE.FogExp2(SCENE_PALETTE.sky, 0.0028);

  const camera = new THREE.PerspectiveCamera(
    initialFov,
    window.innerWidth / window.innerHeight,
    0.1,
    1000
  );
  camera.rotation.order = 'YXZ';

  scene.add(new THREE.HemisphereLight(0x9ec5ff, 0x260918, 1.15));
  const sunLight = new THREE.DirectionalLight(0xe0f2fe, 0.85);
  sunLight.position.set(140, 240, 90);
  scene.add(sunLight);

  scene.add(builtCourse.staticGroup);

  const geometriesToDispose: THREE.BufferGeometry[] = [];
  const materialsToDispose: THREE.Material[] = [];

  // Crimson-magenta Abyss horizon haze sheet + perimeter glow
  const abyssGeo = new THREE.PlaneGeometry(1800, 1800);
  const abyssMat = new THREE.MeshBasicMaterial({
    color: SCENE_PALETTE.abyssHaze,
    transparent: true,
    opacity: 0.22,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const abyssMesh = new THREE.Mesh(abyssGeo, abyssMat);
  abyssMesh.rotation.x = -Math.PI / 2;
  abyssMesh.position.set(160, course.abyssY + 1.5, -40);
  scene.add(abyssMesh);
  geometriesToDispose.push(abyssGeo);
  materialsToDispose.push(abyssMat);

  const markersGroup = new THREE.Group();
  markersGroup.name = 'course-gates';
  scene.add(markersGroup);

  const checkpointVisuals = course.checkpoints.map((cp) =>
    buildCheckpointVisual(cp, markersGroup, geometriesToDispose)
  );
  const finishVisual = buildFinishVisual(
    course.finish,
    markersGroup,
    geometriesToDispose,
    materialsToDispose
  );

  // Opt-in pmndrs/postprocessing Bloom (default Off) with MSAA
  const composer = new EffectComposer(renderer, {
    frameBufferType: THREE.HalfFloatType,
    multisampling: 4,
  });
  composer.addPass(new RenderPass(scene, camera));
  const bloomEffect = new BloomEffect({
    mipmapBlur: true,
    luminanceThreshold: 0.72,
    intensity: 0.85,
  });
  composer.addPass(new EffectPass(camera, bloomEffect));

  let bloomEnabled = false;

  const setBloomEnabled = (enabled: boolean): void => {
    bloomEnabled = enabled;
  };

  const updateGateVisuals = (
    nextCheckpointIndex: number,
    elapsedSec: number
  ): void => {
    for (const cp of checkpointVisuals) {
      if (cp.index < nextCheckpointIndex) {
        cp.archMat.color.setHex(SCENE_PALETTE.checkpointCleared);
        cp.archMat.opacity = 0.28;
        cp.beamMat.color.setHex(SCENE_PALETTE.checkpointCleared);
        cp.beamMat.opacity = 0.04;
      } else if (cp.index === nextCheckpointIndex) {
        cp.archMat.color.setHex(SCENE_PALETTE.checkpointActive);
        cp.archMat.opacity = 0.95;
        cp.beamMat.color.setHex(SCENE_PALETTE.checkpointActive);
        cp.beamMat.opacity = 0.24 + 0.06 * Math.sin(elapsedSec * 4.5);
      } else {
        cp.archMat.color.setHex(SCENE_PALETTE.checkpointFuture);
        cp.archMat.opacity = 0.32;
        cp.beamMat.color.setHex(SCENE_PALETTE.checkpointFuture);
        cp.beamMat.opacity = 0.08;
      }
    }

    finishVisual.ringCyan.rotation.z = elapsedSec * 0.8;
    finishVisual.ringViolet.rotation.z = -elapsedSec * 0.55;
  };

  const resize = (width: number, height: number): void => {
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height);
    composer.setSize(width, height);
  };

  const render = (): void => {
    if (bloomEnabled) {
      composer.render();
    } else {
      renderer.render(scene, camera);
    }
  };

  const dispose = (): void => {
    for (const cp of checkpointVisuals) {
      cp.archMat.dispose();
      cp.beamMat.dispose();
    }
    for (const geo of geometriesToDispose) {
      geo.dispose();
    }
    for (const mat of materialsToDispose) {
      mat.dispose();
    }
    composer.dispose();
    renderer.dispose();
  };

  return {
    renderer,
    scene,
    camera,
    setBloomEnabled,
    updateGateVisuals,
    resize,
    render,
    dispose,
  };
}
