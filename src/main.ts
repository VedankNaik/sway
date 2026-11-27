/**
 * sway v1 M2 entry point:
 * 120 Hz Gaffer accumulator + alpha interpolation, hardened Pointer Lock,
 * kinematic traversal + MeshBVH collision, and Run state machine.
 */
import * as THREE from 'three';
import { CAMERA_PARAMS, MOVEMENT_PARAMS } from './config/params';
import { buildCourseGeometry } from './course/builder';
import { V1_SKYLINE_COURSE } from './course/v1-skyline';
import { validateCourse } from './course/validate';
import { InputController } from './input/controls';
import {
  createAccumulatorState,
  resetAccumulator,
  stepAccumulatorFromTimestamp,
} from './physics/accumulator';
import { createBVHColliderWorld } from './physics/bvh';
import {
  createPlayerState,
  resetPlayerState,
  stepPlayerMovement,
} from './physics/movement';
import {
  createRunState,
  pauseRun,
  resetRunState,
  resumeRun,
  stepRunState,
} from './run/state';

const validation = validateCourse(V1_SKYLINE_COURSE);
if (!validation.ok) {
  throw new Error(
    `Invalid Course "${V1_SKYLINE_COURSE.id}": ${validation.violations
      .map((v) => v.message)
      .join('; ')}`
  );
}

const app = document.getElementById('app') ?? document.body;
const renderer = new THREE.WebGLRenderer({
  antialias: true,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.domElement.style.display = 'block';
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x070913);
scene.fog = new THREE.FogExp2(0x070913, 0.0028);

const camera = new THREE.PerspectiveCamera(
  CAMERA_PARAMS.defaultBaseFov,
  window.innerWidth / window.innerHeight,
  0.1,
  900
);
camera.rotation.order = 'YXZ';

scene.add(new THREE.HemisphereLight(0x9ec5ff, 0x1a0b1e, 1.1));
const sunLight = new THREE.DirectionalLight(0xe0f2fe, 0.85);
sunLight.position.set(120, 220, 80);
scene.add(sunLight);

const builtCourse = buildCourseGeometry(V1_SKYLINE_COURSE);
scene.add(builtCourse.staticGroup);

const anchorMeshes = new Map<string, THREE.Mesh>();
const anchorGeo = new THREE.OctahedronGeometry(1.1, 0);
for (const anchor of V1_SKYLINE_COURSE.anchors) {
  const mat = new THREE.MeshBasicMaterial({ color: 0x64748b });
  const mesh = new THREE.Mesh(anchorGeo, mat);
  mesh.position.set(anchor.position.x, anchor.position.y, anchor.position.z);
  scene.add(mesh);
  anchorMeshes.set(anchor.id, mesh);
}

const tetherGeo = new THREE.BufferGeometry().setFromPoints([
  new THREE.Vector3(),
  new THREE.Vector3(),
]);
const tetherMat = new THREE.LineBasicMaterial({ color: 0x00f0ff });
const tetherLine = new THREE.Line(tetherGeo, tetherMat);
tetherLine.visible = false;
scene.add(tetherLine);

const statusBar = document.createElement('div');
statusBar.style.cssText =
  'position:fixed;top:12px;left:12px;padding:8px 12px;background:rgba(7,9,19,0.78);border:1px solid rgba(207,239,255,0.2);color:#e6f4ff;font:13px/1.4 ui-monospace,monospace;pointer-events:none;z-index:10;';
app.appendChild(statusBar);

const colliderWorld = createBVHColliderWorld(builtCourse.compiledBvh.bvh);
const player = createPlayerState(
  V1_SKYLINE_COURSE.start.spawnPos,
  V1_SKYLINE_COURSE.start.spawnYawDeg
);
const run = createRunState(V1_SKYLINE_COURSE);
const input = new InputController();
input.setYawDeg(V1_SKYLINE_COURSE.start.spawnYawDeg);
const accumulator = createAccumulatorState();
let lastAlpha = 1;

function pauseWithFreeze(): void {
  if (run.phase === 'READY' || run.phase === 'RUNNING') {
    pauseRun(run);
    resetAccumulator(accumulator);
  }
}

function restartFullRun(): void {
  resetRunState(run, V1_SKYLINE_COURSE);
  resetPlayerState(
    player,
    V1_SKYLINE_COURSE.start.spawnPos,
    V1_SKYLINE_COURSE.start.spawnYawDeg
  );
  input.clearTransientInputs();
  input.setYawDeg(V1_SKYLINE_COURSE.start.spawnYawDeg);
  resetAccumulator(accumulator);
  lastAlpha = 1;
}

function formatRunTime(ms: number): string {
  const totalCs = Math.floor(ms / 10);
  const cs = totalCs % 100;
  const totalSec = Math.floor(totalCs / 100);
  const sec = totalSec % 60;
  const min = Math.floor(totalSec / 60);
  return `${min}:${String(sec).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

const onCanvasClick = (): void => {
  if (!input.isPointerLocked && run.phase !== 'FINISHED') {
    void input.requestLock(renderer.domElement);
  }
};

const onPointerLockChange = (): void => {
  const locked = document.pointerLockElement === renderer.domElement;
  input.onPointerLockChange(locked);
  if (locked) {
    if (run.phase === 'PAUSED') {
      resumeRun(run);
    }
    resetAccumulator(accumulator);
  } else {
    pauseWithFreeze();
  }
};

const onWindowBlur = (): void => {
  input.onWindowBlur();
  pauseWithFreeze();
};

const onVisibilityChange = (): void => {
  resetAccumulator(accumulator);
  if (document.hidden) {
    pauseWithFreeze();
  }
};

const onKeyDown = (e: KeyboardEvent): void => {
  if (e.code === 'Escape' && input.isPointerLocked) {
    document.exitPointerLock();
    return;
  }
  input.onKeyDown(e.code, e.repeat);
};

const onKeyUp = (e: KeyboardEvent): void => {
  input.onKeyUp(e.code);
};

const onMouseDown = (e: MouseEvent): void => {
  input.onMouseDown(e.button);
};

const onMouseUp = (e: MouseEvent): void => {
  input.onMouseUp(e.button);
};

const onMouseMove = (e: MouseEvent): void => {
  input.onMouseMove(e.movementX, e.movementY, e.buttons);
};

const onResize = (): void => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
};

renderer.domElement.addEventListener('click', onCanvasClick);
document.addEventListener('pointerlockchange', onPointerLockChange);
document.addEventListener('visibilitychange', onVisibilityChange);
window.addEventListener('blur', onWindowBlur);
window.addEventListener('keydown', onKeyDown);
window.addEventListener('keyup', onKeyUp);
window.addEventListener('mousedown', onMouseDown);
window.addEventListener('mouseup', onMouseUp);
window.addEventListener('mousemove', onMouseMove);
window.addEventListener('resize', onResize);

let rafId = 0;

function animate(timestampMs: number): void {
  rafId = requestAnimationFrame(animate);

  if (input.consumeRestartRequested()) {
    restartFullRun();
    if (!input.isPointerLocked && run.phase === 'READY') {
      // Remain ready until user clicks canvas to lock pointer.
    }
  }

  if (run.phase !== 'PAUSED' && run.phase !== 'FINISHED' && input.isPointerLocked) {
    const tick = stepAccumulatorFromTimestamp(accumulator, timestampMs, (fixedDt) => {
      const frame = input.sampleFrame();
      stepPlayerMovement(
        player,
        frame,
        V1_SKYLINE_COURSE.anchors,
        colliderWorld,
        MOVEMENT_PARAMS,
        fixedDt
      );

      const runEvt = stepRunState(run, V1_SKYLINE_COURSE, player.pos, frame, fixedDt);
      if (runEvt.respawned) {
        resetPlayerState(
          player,
          runEvt.respawned.spawnPos,
          runEvt.respawned.spawnYawDeg
        );
        input.setYawDeg(runEvt.respawned.spawnYawDeg);
      } else if (runEvt.finished && input.isPointerLocked) {
        document.exitPointerLock();
      }
    });
    lastAlpha = tick.alpha;
  }

  const interpX = player.prevPos.x + (player.pos.x - player.prevPos.x) * lastAlpha;
  const interpY = player.prevPos.y + (player.pos.y - player.prevPos.y) * lastAlpha;
  const interpZ = player.prevPos.z + (player.pos.z - player.prevPos.z) * lastAlpha;
  const interpEye =
    player.prevEyeHeight + (player.eyeHeight - player.prevEyeHeight) * lastAlpha;
  const interpYaw = player.prevYaw + (player.yaw - player.prevYaw) * lastAlpha;
  const interpPitch = player.prevPitch + (player.pitch - player.prevPitch) * lastAlpha;

  camera.position.set(interpX, interpY + interpEye, interpZ);
  camera.rotation.set(interpPitch, interpYaw, 0, 'YXZ');

  for (const anchor of V1_SKYLINE_COURSE.anchors) {
    const mesh = anchorMeshes.get(anchor.id);
    if (!mesh) continue;
    const mat = mesh.material as THREE.MeshBasicMaterial;
    if (player.swing?.anchor.id === anchor.id || player.inRangeAnchorIds.has(anchor.id)) {
      mat.color.setHex(
        player.targetAnchor?.anchor.id === anchor.id && !player.swing ? 0xff8c00 : 0x00f0ff
      );
    } else {
      mat.color.setHex(0x64748b);
    }
  }

  if (player.swing) {
    const posAttr = tetherGeo.getAttribute('position') as THREE.BufferAttribute;
    posAttr.setXYZ(0, interpX + 0.25, interpY + interpEye - 0.2, interpZ);
    posAttr.setXYZ(
      1,
      player.swing.anchor.position.x,
      player.swing.anchor.position.y,
      player.swing.anchor.position.z
    );
    posAttr.needsUpdate = true;
    tetherLine.visible = true;
  } else {
    tetherLine.visible = false;
  }

  const speed = Math.hypot(player.vel.x, player.vel.y, player.vel.z);
  const cpDone = Math.min(
    V1_SKYLINE_COURSE.checkpoints.length,
    run.nextCheckpointIndex - 1
  );
  const lockHint = input.isPointerLocked
    ? 'Esc: Pause | R: Restart'
    : run.phase === 'FINISHED'
      ? 'FINISHED — Press R to Restart'
      : 'Click viewport to Lock Pointer & Play';
  statusBar.textContent = `${formatRunTime(run.elapsedMs)} | CP ${cpDone}/${V1_SKYLINE_COURSE.checkpoints.length} | ${speed.toFixed(1)} m/s [${player.mode}] | ${lockHint}`;

  renderer.render(scene, camera);
}

rafId = requestAnimationFrame(animate);

window.addEventListener('beforeunload', () => {
  cancelAnimationFrame(rafId);
  renderer.domElement.removeEventListener('click', onCanvasClick);
  document.removeEventListener('pointerlockchange', onPointerLockChange);
  document.removeEventListener('visibilitychange', onVisibilityChange);
  window.removeEventListener('blur', onWindowBlur);
  window.removeEventListener('keydown', onKeyDown);
  window.removeEventListener('keyup', onKeyUp);
  window.removeEventListener('mousedown', onMouseDown);
  window.removeEventListener('mouseup', onMouseUp);
  window.removeEventListener('mousemove', onMouseMove);
  window.removeEventListener('resize', onResize);

  anchorGeo.dispose();
  for (const mesh of anchorMeshes.values()) {
    (mesh.material as THREE.Material).dispose();
  }
  tetherGeo.dispose();
  tetherMat.dispose();
  builtCourse.dispose();
  renderer.dispose();
});
