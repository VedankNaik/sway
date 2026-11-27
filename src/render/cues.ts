/**
 * 3-state Anchor visuals, slack/taut off-hand Tether beam, attach ripple,
 * and Release Boost / dry-fire cue timers (docs/spec/sway-v1.md §8.1).
 */
import * as THREE from 'three';
import type { AnchorDef, Vec3 } from '../course/types';
import type { PlayerState, StepEvents } from '../physics/types';

export const CUE_COLORS = {
  slate: 0x64748b,
  cyan: 0x00f0ff,
  slackCyan: 0x7dd3fc,
  amber: 0xff8c00,
} as const;

const TETHER_SEGMENTS = 20;

interface AnchorVisual {
  readonly id: string;
  readonly position: THREE.Vector3;
  readonly pylonMesh: THREE.Mesh;
  readonly haloMesh: THREE.Mesh;
  readonly pylonMat: THREE.MeshBasicMaterial;
  readonly haloMat: THREE.MeshBasicMaterial;
}

export interface TraversalCues {
  readonly group: THREE.Group;
  readonly boostKickAlpha: () => number;
  readonly isDryFiring: () => boolean;
  readonly recordStepEvents: (events: StepEvents, player: PlayerState, cameraPos: THREE.Vector3) => void;
  readonly update: (
    player: PlayerState,
    camera: THREE.PerspectiveCamera,
    frameDt: number
  ) => void;
  readonly reset: () => void;
  readonly dispose: () => void;
}

export function createTraversalCues(anchors: readonly AnchorDef[]): TraversalCues {
  const group = new THREE.Group();
  group.name = 'traversal-cues';

  const pylonGeo = new THREE.OctahedronGeometry(1.15, 0);
  const haloGeo = new THREE.RingGeometry(1.55, 2.05, 24);
  const anchorVisuals: AnchorVisual[] = [];

  for (const anchor of anchors) {
    const pylonMat = new THREE.MeshBasicMaterial({
      color: CUE_COLORS.slate,
      wireframe: true,
    });
    const haloMat = new THREE.MeshBasicMaterial({
      color: CUE_COLORS.slate,
      transparent: true,
      opacity: 0.32,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    const anchorGroup = new THREE.Group();
    anchorGroup.position.set(anchor.position.x, anchor.position.y, anchor.position.z);

    const pylonMesh = new THREE.Mesh(pylonGeo, pylonMat);
    const haloMesh = new THREE.Mesh(haloGeo, haloMat);
    anchorGroup.add(pylonMesh, haloMesh);
    group.add(anchorGroup);

    anchorVisuals.push({
      id: anchor.id,
      position: new THREE.Vector3(anchor.position.x, anchor.position.y, anchor.position.z),
      pylonMesh,
      haloMesh,
      pylonMat,
      haloMat,
    });
  }

  // Slack / taut off-hand Tether beam
  const tetherPositions = new Float32Array((TETHER_SEGMENTS + 1) * 3);
  const tetherGeo = new THREE.BufferGeometry();
  tetherGeo.setAttribute('position', new THREE.BufferAttribute(tetherPositions, 3));
  const tetherMat = new THREE.LineBasicMaterial({
    color: CUE_COLORS.cyan,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
  });
  const tetherLine = new THREE.Line(tetherGeo, tetherMat);
  tetherLine.frustumCulled = false;
  tetherLine.visible = false;
  group.add(tetherLine);

  // Expanding ring ripple on Anchor attach
  const rippleGeo = new THREE.RingGeometry(1.2, 1.65, 28);
  const rippleMat = new THREE.MeshBasicMaterial({
    color: CUE_COLORS.cyan,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const rippleMesh = new THREE.Mesh(rippleGeo, rippleMat);
  rippleMesh.visible = false;
  group.add(rippleMesh);

  let rippleTimer = 0;
  let boostKickTimer = 0;
  let dryFireTimer = 0;

  const _handOffset = new THREE.Vector3();
  const _anchorEnd = new THREE.Vector3();
  const _midPoint = new THREE.Vector3();

  const recordStepEvents = (
    events: StepEvents,
    player: PlayerState,
    cameraPos: THREE.Vector3
  ): void => {
    if (events.attached && player.swing) {
      const p: Vec3 = player.swing.anchor.position;
      rippleMesh.position.set(p.x, p.y, p.z);
      rippleMesh.lookAt(cameraPos);
      rippleMesh.scale.setScalar(1);
      rippleMesh.visible = true;
      rippleTimer = 0.28;
    }
    if (events.releaseBoosted) {
      boostKickTimer = 0.25;
    }
    if (events.dryFired) {
      dryFireTimer = 0.16;
    }
  };

  const update = (
    player: PlayerState,
    camera: THREE.PerspectiveCamera,
    frameDt: number
  ): void => {
    for (const visual of anchorVisuals) {
      visual.pylonMesh.rotation.y += frameDt * 1.4;
      visual.haloMesh.lookAt(camera.position);

      const isTethered = player.swing?.anchor.id === visual.id;
      const isLocked = player.targetAnchor?.anchor.id === visual.id && !player.swing;
      const isInRange = player.inRangeAnchorIds.has(visual.id);

      if (isTethered) {
        visual.pylonMat.color.setHex(CUE_COLORS.cyan);
        visual.pylonMat.wireframe = false;
        visual.haloMat.color.setHex(CUE_COLORS.cyan);
        visual.haloMat.opacity = 0.95;
      } else if (isLocked) {
        visual.pylonMat.color.setHex(CUE_COLORS.amber);
        visual.pylonMat.wireframe = false;
        visual.haloMat.color.setHex(CUE_COLORS.amber);
        visual.haloMat.opacity = 0.95;
      } else if (isInRange) {
        visual.pylonMat.color.setHex(CUE_COLORS.cyan);
        visual.pylonMat.wireframe = false;
        visual.haloMat.color.setHex(CUE_COLORS.cyan);
        visual.haloMat.opacity = 0.72;
      } else {
        visual.pylonMat.color.setHex(CUE_COLORS.slate);
        visual.pylonMat.wireframe = true;
        visual.haloMat.color.setHex(CUE_COLORS.slate);
        visual.haloMat.opacity = 0.32;
      }
    }

    if (player.swing) {
      tetherLine.visible = true;
      _handOffset
        .set(-0.32, -0.26, -0.55)
        .applyEuler(camera.rotation)
        .add(camera.position);
      const endPos = player.swing.anchor.position;
      _anchorEnd.set(endPos.x, endPos.y, endPos.z);

      if (player.swing.taut) {
        tetherMat.color.setHex(CUE_COLORS.cyan);
        tetherMat.opacity = 0.95;
      } else {
        tetherMat.color.setHex(CUE_COLORS.slackCyan);
        tetherMat.opacity = 0.52;
      }

      const dist = _handOffset.distanceTo(_anchorEnd);
      const sag = player.swing.taut
        ? 0
        : Math.min(3.5, Math.max(0.4, (player.swing.length - dist) * 0.45));
      _midPoint.addVectors(_handOffset, _anchorEnd).multiplyScalar(0.5);
      _midPoint.y -= sag;

      for (let i = 0; i <= TETHER_SEGMENTS; i++) {
        const t = i / TETHER_SEGMENTS;
        const omt = 1 - t;
        tetherPositions[i * 3] =
          omt * omt * _handOffset.x + 2 * omt * t * _midPoint.x + t * t * _anchorEnd.x;
        tetherPositions[i * 3 + 1] =
          omt * omt * _handOffset.y + 2 * omt * t * _midPoint.y + t * t * _anchorEnd.y;
        tetherPositions[i * 3 + 2] =
          omt * omt * _handOffset.z + 2 * omt * t * _midPoint.z + t * t * _anchorEnd.z;
      }
      tetherGeo.attributes.position.needsUpdate = true;
    } else {
      tetherLine.visible = false;
    }

    if (rippleTimer > 0) {
      rippleTimer = Math.max(0, rippleTimer - frameDt);
      const progress = 1 - rippleTimer / 0.28;
      rippleMesh.scale.setScalar(1 + progress * 2.6);
      rippleMat.opacity = (1 - progress) * 0.85;
      if (rippleTimer <= 0) {
        rippleMesh.visible = false;
      }
    }

    if (boostKickTimer > 0) boostKickTimer = Math.max(0, boostKickTimer - frameDt);
    if (dryFireTimer > 0) dryFireTimer = Math.max(0, dryFireTimer - frameDt);
  };

  const reset = (): void => {
    rippleTimer = 0;
    boostKickTimer = 0;
    dryFireTimer = 0;
    rippleMesh.visible = false;
    tetherLine.visible = false;
  };

  const dispose = (): void => {
    pylonGeo.dispose();
    haloGeo.dispose();
    for (const visual of anchorVisuals) {
      visual.pylonMat.dispose();
      visual.haloMat.dispose();
    }
    tetherGeo.dispose();
    tetherMat.dispose();
    rippleGeo.dispose();
    rippleMat.dispose();
  };

  return {
    group,
    boostKickAlpha: () => (boostKickTimer > 0 ? boostKickTimer / 0.25 : 0),
    isDryFiring: () => dryFireTimer > 0,
    recordStepEvents,
    update,
    reset,
    dispose,
  };
}
