/**
 * PROTOTYPE (#6): Entry point for the throwaway greybox grapple & air-control sandbox.
 * Implements:
 * - 1-pass hardware-MSAA forward Three.js renderer + FogExp2
 * - Clamped 120 Hz Gaffer fixed-timestep accumulator with alpha interpolation & visibilitychange reset
 * - Hardened Pointer Lock (unadjustedMovement fallback, spike drop, Pause overlay, click consume)
 * - 3-state Anchor colors, slack-vs-taut Tether beam, FOV warp, bank roll, speedlines, landing dip
 * - Live Physics Tuning Drawer + telemetry readout
 */
import * as THREE from 'three';
import { buildGreyboxCourse } from './course';
import { BASELINE_PARAMS, PRESETS, SLIDER_SPECS, type FeelParams } from './params';
import {
  createInitialSimState,
  resetSimToStart,
  stepPhysics,
  type PlayerInputState,
} from './physics';

const FIXED_DT = 1 / 120;
const MAX_FRAME_TIME = 0.05;

const params: FeelParams = { ...BASELINE_PARAMS };

// DOM refs
const appEl = document.getElementById('app')!;
const speedlinesCanvas = document.getElementById('speedlines') as HTMLCanvasElement;
const speedlinesCtx = speedlinesCanvas.getContext('2d')!;
const overlayEl = document.getElementById('overlay')!;
const btnPlay = document.getElementById('btn-play')!;
const btnResetPos = document.getElementById('btn-reset-pos')!;
const btnCopyParams = document.getElementById('btn-copy-params')!;
const tuningGrid = document.getElementById('tuning-grid')!;
const telemetryEl = document.getElementById('telemetry')!;
const speedNumEl = document.getElementById('speed-num')!;
const reticleEl = document.getElementById('reticle')!;
const anchorBracketEl = document.getElementById('anchor-bracket')!;
const anchorBracketLabelEl = document.getElementById('anchor-bracket-label')!;
const toastEl = document.getElementById('toast')!;

// Scene & Renderer (#8 / #5)
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x070a18);
scene.fog = new THREE.FogExp2(0x070a18, 0.0052);

const camera = new THREE.PerspectiveCamera(
  params.baseFov,
  window.innerWidth / window.innerHeight,
  0.1,
  900
);
camera.rotation.order = 'YXZ';

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
appEl.appendChild(renderer.domElement);

// Minimal lighting for dark brutalist silhouettes
scene.add(new THREE.HemisphereLight(0x88bbee, 0x101428, 0.95));
const dirLight = new THREE.DirectionalLight(0xdbeafe, 0.8);
dirLight.position.set(40, 80, 30);
scene.add(dirLight);

const course = buildGreyboxCourse(scene);
const sim = createInitialSimState();

// Tether beam visuals: straight taut cylinder/line + sagging slack curve (#5)
const TETHER_SEGMENTS = 20;
const tetherPositions = new Float32Array((TETHER_SEGMENTS + 1) * 3);
const tetherGeo = new THREE.BufferGeometry();
tetherGeo.setAttribute('position', new THREE.BufferAttribute(tetherPositions, 3));
const tetherMat = new THREE.LineBasicMaterial({
  color: 0x00f0ff,
  transparent: true,
  opacity: 0.95,
  blending: THREE.AdditiveBlending,
});
const tetherLine = new THREE.Line(tetherGeo, tetherMat);
tetherLine.frustumCulled = false;
tetherLine.visible = false;
scene.add(tetherLine);

// Attach ripple ring at Anchor (#5)
const rippleMat = new THREE.MeshBasicMaterial({
  color: 0x00f0ff,
  transparent: true,
  opacity: 0,
  side: THREE.DoubleSide,
  blending: THREE.AdditiveBlending,
  depthWrite: false,
});
const rippleMesh = new THREE.Mesh(new THREE.RingGeometry(1.1, 1.45, 28), rippleMat);
rippleMesh.visible = false;
scene.add(rippleMesh);
let rippleTimer = 0;

// Input state & Hardened Pointer Lock (#2 / #4)
const keys = new Set<string>();
const input: PlayerInputState = {
  forward: 0,
  right: 0,
  jumpHeld: false,
  jumpPressed: false,
  grappleHeld: false,
  grapplePressed: false,
  slideHeld: false,
  yaw: 0,
  pitch: 0,
};

let isLocked = false;
let justLocked = false;
let consumeNextClick = false;
let toastTimeout: number | null = null;

function showToast(msg: string): void {
  toastEl.textContent = msg;
  toastEl.classList.add('visible');
  if (toastTimeout !== null) window.clearTimeout(toastTimeout);
  toastTimeout = window.setTimeout(() => toastEl.classList.remove('visible'), 1600);
}

async function requestHardenedPointerLock(): Promise<void> {
  const canvas = renderer.domElement as HTMLElement & {
    requestPointerLock: (opts?: { unadjustedMovement?: boolean }) => Promise<void> | void;
  };
  try {
    await canvas.requestPointerLock({ unadjustedMovement: true });
  } catch {
    try {
      await canvas.requestPointerLock();
    } catch {
      // Browser cooldown or non-activation ignored cleanly; overlay stays open
    }
  }
}

document.addEventListener('pointerlockchange', () => {
  isLocked = document.pointerLockElement === renderer.domElement;
  if (isLocked) {
    justLocked = true;
    consumeNextClick = true;
    overlayEl.classList.add('hidden');
  } else {
    keys.clear();
    input.grappleHeld = false;
    input.grapplePressed = false;
    input.jumpHeld = false;
    input.jumpPressed = false;
    input.slideHeld = false;
    overlayEl.classList.remove('hidden');
  }
});

document.addEventListener('pointerlockerror', () => {
  showToast('Pointer Lock cooldown — click Play again');
});

btnPlay.addEventListener('click', () => {
  void requestHardenedPointerLock();
});

btnResetPos.addEventListener('click', () => {
  resetSimToStart(sim, 0, course);
  input.yaw = 0;
  input.pitch = 0;
  showToast('Reset to Start');
});

window.addEventListener('mousemove', (e) => {
  if (!isLocked) return;
  if (justLocked) {
    justLocked = false;
    return;
  }
  if (Math.abs(e.movementX) > 500 || Math.abs(e.movementY) > 500) return;

  input.yaw -= e.movementX * params.mouseSensitivity;
  input.pitch = THREE.MathUtils.clamp(
    input.pitch - e.movementY * params.mouseSensitivity,
    -Math.PI * 0.48,
    Math.PI * 0.48
  );
});

window.addEventListener('mousedown', (e) => {
  if (!isLocked) return;
  if (consumeNextClick) {
    consumeNextClick = false;
    return;
  }
  if (e.button === 0) {
    input.grappleHeld = true;
    input.grapplePressed = true;
  }
});

window.addEventListener('mouseup', (e) => {
  if (e.button === 0) {
    input.grappleHeld = false;
  }
});

window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyR' && !e.repeat) {
    resetSimToStart(sim, 0, course);
    input.yaw = 0;
    input.pitch = 0;
    showToast('Restarted at Start Pad');
    return;
  }

  if (!isLocked) return;
  if (e.code === 'Space' && !e.repeat) {
    input.jumpPressed = true;
  }
  keys.add(e.code);
});

window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
});

function syncDirectionalInputs(): void {
  const fwd = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
  const rgt = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
  input.forward = fwd;
  input.right = rgt;
  input.jumpHeld = keys.has('Space');
  input.slideHeld = keys.has('ShiftLeft') || keys.has('ShiftRight') || keys.has('KeyC');
}

// Build live tuning sliders
const sliderInputs = new Map<keyof FeelParams, { range: HTMLInputElement; valEl: HTMLElement }>();

function buildTuningUI(): void {
  tuningGrid.innerHTML = '';
  for (const spec of SLIDER_SPECS) {
    const item = document.createElement('label');
    item.className = 'slider-item';

    const head = document.createElement('div');
    head.className = 'slider-head';
    const title = document.createElement('span');
    title.textContent = spec.label;
    const valEl = document.createElement('span');
    valEl.className = 'slider-val';
    head.append(title, valEl);

    const range = document.createElement('input');
    range.type = 'range';
    range.min = String(spec.min);
    range.max = String(spec.max);
    range.step = String(spec.step);
    range.value = String(params[spec.key]);

    const formatVal = (v: number) =>
      `${spec.step < 0.01 ? v.toFixed(4) : spec.step < 1 ? v.toFixed(1) : v.toFixed(0)}${spec.unit ? ' ' + spec.unit : ''}`;

    valEl.textContent = formatVal(params[spec.key]);
    range.addEventListener('input', () => {
      const next = Number(range.value);
      params[spec.key] = next;
      valEl.textContent = formatVal(next);
    });

    item.append(head, range);
    tuningGrid.appendChild(item);
    sliderInputs.set(spec.key, { range, valEl });
  }
}

function refreshSliderUI(): void {
  for (const spec of SLIDER_SPECS) {
    const entry = sliderInputs.get(spec.key);
    if (!entry) continue;
    entry.range.value = String(params[spec.key]);
    const v = params[spec.key];
    entry.valEl.textContent = `${spec.step < 0.01 ? v.toFixed(4) : spec.step < 1 ? v.toFixed(1) : v.toFixed(0)}${spec.unit ? ' ' + spec.unit : ''}`;
  }
}

document.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const name = btn.dataset.preset!;
    const preset = PRESETS[name];
    if (!preset) return;
    Object.assign(params, BASELINE_PARAMS, preset);
    refreshSliderUI();
    showToast(`Applied preset: ${name}`);
  });
});

btnCopyParams.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(JSON.stringify(params, null, 2));
    showToast('Copied tuned FeelParams JSON');
  } catch {
    showToast('Clipboard blocked — see console');
    console.log('Tuned FeelParams:', JSON.stringify(params, null, 2));
  }
});

buildTuningUI();

// Resize handling
function onResize(): void {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  speedlinesCanvas.width = w;
  speedlinesCanvas.height = h;
}
window.addEventListener('resize', onResize);
onResize();

// Camera & visual juice state
let currentFov = params.baseFov;
let currentRoll = 0;
let dipOffset = 0;
let dipVel = 0;
let boostKickTimer = 0;
let dryFireTimer = 0;

// Gaffer fixed-timestep accumulator + Page Visibility reset (#2)
let prevMs = performance.now();
let accumulator = 0;

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    keys.clear();
    input.grappleHeld = false;
  } else {
    prevMs = performance.now();
    accumulator = 0;
  }
});

const _interpPos = new THREE.Vector3();
const _screenProj = new THREE.Vector3();
const _handOffset = new THREE.Vector3();
const _midPoint = new THREE.Vector3();
const _curvePoint = new THREE.Vector3();

function drawSpeedlines(speed: number, boostBoost: number): void {
  const w = speedlinesCanvas.width;
  const h = speedlinesCanvas.height;
  speedlinesCtx.clearRect(0, 0, w, h);

  const over = Math.max(0, speed - params.speedlinesThreshold) / 22 + boostBoost;
  const intensity = THREE.MathUtils.clamp(over, 0, 1);
  if (intensity <= 0.02) return;

  const cx = w * 0.5;
  const cy = h * 0.5;
  const outerR = Math.hypot(cx, cy);
  const innerR = outerR * (0.58 - intensity * 0.14);
  const lines = 32;

  speedlinesCtx.save();
  speedlinesCtx.strokeStyle = `rgba(0, 240, 255, ${(intensity * 0.28).toFixed(3)})`;
  speedlinesCtx.lineWidth = 1.5;

  const t = performance.now() * 0.008;
  for (let i = 0; i < lines; i++) {
    const angle = (i / lines) * Math.PI * 2 + Math.sin(t + i * 3.1) * 0.03;
    const jitter = 0.85 + 0.3 * Math.abs(Math.sin(t * 2.3 + i * 7.7));
    const r0 = innerR * jitter;
    const r1 = outerR * 1.02;
    speedlinesCtx.beginPath();
    speedlinesCtx.moveTo(cx + Math.cos(angle) * r0, cy + Math.sin(angle) * r0);
    speedlinesCtx.lineTo(cx + Math.cos(angle) * r1, cy + Math.sin(angle) * r1);
    speedlinesCtx.stroke();
  }
  speedlinesCtx.restore();
}

function animate(nowMs: number): void {
  requestAnimationFrame(animate);

  let frameTime = (nowMs - prevMs) / 1000;
  prevMs = nowMs;
  if (frameTime < 0) frameTime = 0;
  if (frameTime > MAX_FRAME_TIME) frameTime = MAX_FRAME_TIME;

  if (isLocked) {
    syncDirectionalInputs();
    accumulator += frameTime;
    while (accumulator >= FIXED_DT) {
      const ev = stepPhysics(sim, input, course, params, FIXED_DT);
      input.jumpPressed = false;
      input.grapplePressed = false;

      if (ev.attached && sim.tetherAnchor) {
        rippleMesh.position.copy(sim.tetherAnchor.position);
        rippleMesh.lookAt(camera.position);
        rippleMesh.scale.setScalar(1);
        rippleMesh.visible = true;
        rippleTimer = 0.28;
      }
      if (ev.releaseBoosted) {
        boostKickTimer = 0.25;
      }
      if (ev.dryFired) {
        dryFireTimer = 0.16;
      }
      if (ev.landedHard > 0) {
        dipVel -= Math.min(8, ev.landedHard * 0.22);
      }
      if (ev.respawned) {
        showToast(`Abyss Respawn -> Pad ${sim.activeCheckpoint} (0 m/s)`);
      }

      accumulator -= FIXED_DT;
    }
  } else {
    accumulator = 0;
  }

  const alpha = isLocked ? accumulator / FIXED_DT : 1;
  _interpPos.lerpVectors(sim.prevPos, sim.pos, alpha);
  const interpEye = THREE.MathUtils.lerp(sim.prevEyeHeight, sim.eyeHeight, alpha);

  // Spring-damped landing dip
  const springK = 140;
  const damping = 18;
  dipVel += (-springK * dipOffset - damping * dipVel) * frameTime;
  dipOffset += dipVel * frameTime;

  camera.position.set(_interpPos.x, _interpPos.y + interpEye + dipOffset, _interpPos.z);

  // Camera bank / roll into lateral velocity (#5)
  const rightX = Math.cos(input.yaw);
  const rightZ = -Math.sin(input.yaw);
  const lateralSpeed = sim.vel.x * rightX + sim.vel.z * rightZ;
  const maxRollRad = THREE.MathUtils.degToRad(params.bankRollMaxDeg);
  const targetRoll = THREE.MathUtils.clamp(-lateralSpeed / 36, -1, 1) * maxRollRad;
  currentRoll = THREE.MathUtils.lerp(currentRoll, targetRoll, 1 - Math.exp(-10 * frameTime));
  camera.rotation.set(input.pitch, input.yaw, currentRoll, 'YXZ');

  // Dynamic FOV warp (#5)
  const speed = sim.vel.length();
  const boostRatio = THREE.MathUtils.clamp((speed - params.baseRunSpeed) / 28, 0, 1);
  if (boostKickTimer > 0) boostKickTimer = Math.max(0, boostKickTimer - frameTime);
  const targetFov = params.baseFov + boostRatio * params.fovWarpMax + (boostKickTimer > 0 ? 5 : 0);
  currentFov = THREE.MathUtils.lerp(currentFov, targetFov, 1 - Math.exp(-10 * frameTime));
  if (Math.abs(camera.fov - currentFov) > 0.02) {
    camera.fov = currentFov;
    camera.updateProjectionMatrix();
  }

  // Update 3-state Anchor visuals (#5)
  for (const a of course.anchors) {
    a.coreMesh.rotation.y += frameTime * 1.4;
    a.haloMesh.lookAt(camera.position);

    const isActiveTether = sim.tetherAnchor?.id === a.id;
    const isLockedTarget = sim.targetAnchor?.id === a.id;
    const isInRange = sim.inRangeAnchorIds.has(a.id);

    if (isActiveTether) {
      a.coreMat.color.setHex(0x00f0ff);
      a.coreMat.wireframe = false;
      a.haloMat.color.setHex(0x00f0ff);
      a.haloMat.opacity = 0.95;
    } else if (isLockedTarget) {
      a.coreMat.color.setHex(0xff8c00);
      a.coreMat.wireframe = false;
      a.haloMat.color.setHex(0xff8c00);
      a.haloMat.opacity = 0.95;
    } else if (isInRange) {
      a.coreMat.color.setHex(0x00f0ff);
      a.coreMat.wireframe = false;
      a.haloMat.color.setHex(0x00f0ff);
      a.haloMat.opacity = 0.72;
    } else {
      a.coreMat.color.setHex(0x64748b);
      a.coreMat.wireframe = true;
      a.haloMat.color.setHex(0x64748b);
      a.haloMat.opacity = 0.35;
    }
  }

  // Update Tether beam (slack curve vs taut straight beam) (#5)
  if (sim.tetherAnchor) {
    tetherLine.visible = true;
    _handOffset.set(0.32, -0.26, -0.55).applyEuler(camera.rotation).add(camera.position);
    const end = sim.tetherAnchor.position;

    if (sim.tetherTaut) {
      tetherMat.color.setHex(0x00f0ff);
      tetherMat.opacity = 0.95;
    } else {
      tetherMat.color.setHex(0x7dd3fc);
      tetherMat.opacity = 0.55;
    }

    const dist = _handOffset.distanceTo(end);
    const sag = sim.tetherTaut ? 0 : Math.min(3.5, Math.max(0.4, (sim.tetherLength - dist) * 0.45));
    _midPoint.addVectors(_handOffset, end).multiplyScalar(0.5);
    _midPoint.y -= sag;

    for (let i = 0; i <= TETHER_SEGMENTS; i++) {
      const t = i / TETHER_SEGMENTS;
      const omt = 1 - t;
      _curvePoint.set(
        omt * omt * _handOffset.x + 2 * omt * t * _midPoint.x + t * t * end.x,
        omt * omt * _handOffset.y + 2 * omt * t * _midPoint.y + t * t * end.y,
        omt * omt * _handOffset.z + 2 * omt * t * _midPoint.z + t * t * end.z
      );
      tetherPositions[i * 3] = _curvePoint.x;
      tetherPositions[i * 3 + 1] = _curvePoint.y;
      tetherPositions[i * 3 + 2] = _curvePoint.z;
    }
    tetherGeo.attributes.position.needsUpdate = true;
  } else {
    tetherLine.visible = false;
  }

  // Attach ripple animation
  if (rippleTimer > 0) {
    rippleTimer = Math.max(0, rippleTimer - frameTime);
    const p = 1 - rippleTimer / 0.28;
    rippleMesh.scale.setScalar(1 + p * 2.6);
    rippleMat.opacity = (1 - p) * 0.85;
    if (rippleTimer <= 0) rippleMesh.visible = false;
  }

  // HUD updates
  speedNumEl.textContent = speed.toFixed(1);
  if (dryFireTimer > 0) dryFireTimer = Math.max(0, dryFireTimer - frameTime);
  reticleEl.classList.toggle('has-target', Boolean(sim.targetAnchor) && !sim.tetherAnchor);
  reticleEl.classList.toggle('swinging', Boolean(sim.tetherAnchor));
  reticleEl.classList.toggle('dry-fire', dryFireTimer > 0);

  if (sim.targetAnchor && !sim.tetherAnchor) {
    _screenProj.copy(sim.targetAnchor.position).project(camera);
    if (_screenProj.z < 1) {
      const sx = (_screenProj.x * 0.5 + 0.5) * window.innerWidth;
      const sy = (-_screenProj.y * 0.5 + 0.5) * window.innerHeight;
      anchorBracketEl.style.left = `${sx}px`;
      anchorBracketEl.style.top = `${sy}px`;
      anchorBracketEl.classList.add('active');
      anchorBracketLabelEl.style.left = `${sx}px`;
      anchorBracketLabelEl.style.top = `${sy}px`;
      anchorBracketLabelEl.textContent = `${sim.targetDist.toFixed(0)}m · ${sim.targetAngleDeg.toFixed(1)}°`;
      anchorBracketLabelEl.classList.add('active');
    }
  } else {
    anchorBracketEl.classList.remove('active');
    anchorBracketLabelEl.classList.remove('active');
  }

  const horizSpeed = Math.hypot(sim.vel.x, sim.vel.z);
  const stateLabel = sim.mode.replace('_', '-');
  telemetryEl.innerHTML = `
    <div class="telemetry-row"><span class="telemetry-label">State</span><span class="state-pill state-${stateLabel}">${stateLabel}</span></div>
    <div class="telemetry-row"><span class="telemetry-label">Horiz / Vert</span><span>${horizSpeed.toFixed(1)} / ${sim.vel.y.toFixed(1)} m/s</span></div>
    <div class="telemetry-row"><span class="telemetry-label">Peak Speed</span><span>${sim.peakSpeed.toFixed(1)} m/s</span></div>
    <div class="telemetry-row"><span class="telemetry-label">Tether Len</span><span>${sim.tetherAnchor ? sim.tetherLength.toFixed(1) + ' m' : '—'}</span></div>
    <div class="telemetry-row"><span class="telemetry-label">Grace / Coyote</span><span>${(sim.landingGraceTimer * 1000).toFixed(0)}ms / ${(sim.coyoteTimer * 1000).toFixed(0)}ms</span></div>
    <div class="telemetry-row"><span class="telemetry-label">Pad / FOV</span><span>#${sim.activeCheckpoint} · ${currentFov.toFixed(0)}°</span></div>
  `;

  drawSpeedlines(speed, boostKickTimer > 0 ? 0.35 : 0);
  renderer.render(scene, camera);
}

requestAnimationFrame(animate);
