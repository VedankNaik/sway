/**
 * sway v1 bootstrap: wires Course BVH, 120 Hz traversal, Run state machine,
 * forward-MSAA + Bloom renderer, visual cues, HUD overlays, and sway.v1.* persistence.
 */
import { MOVEMENT_PARAMS } from './config/params';
import { buildCourseGeometry } from './course/builder';
import { V1_SKYLINE_COURSE } from './course/v1-skyline';
import { validateCourse } from './course/validate';
import { createHudOverlay } from './hud/overlay';
import { InputController } from './input/controls';
import {
  createAccumulatorState,
  resetAccumulator,
  stepAccumulatorFromTimestamp,
} from './physics/accumulator';
import { createBVHColliderWorld } from './physics/bvh';
import {
  createPlayerState,
  getPlayerSpeed,
  resetPlayerState,
  stepPlayerMovement,
} from './physics/movement';
import { CameraRig } from './render/camera';
import { createTraversalCues } from './render/cues';
import { createSwayScene } from './render/scene';
import { createSpeedlinesOverlay } from './render/speedlines';
import {
  createRunState,
  pauseRun,
  resetRunState,
  resumeRun,
  stepRunState,
} from './run/state';
import {
  loadRecords,
  loadSettings,
  recordCourseFinish,
  resetCourseRecord,
  saveSettings,
  type SwaySettings,
} from './storage/persistence';

const validation = validateCourse(V1_SKYLINE_COURSE);
if (!validation.ok) {
  throw new Error(
    `Invalid Course "${V1_SKYLINE_COURSE.id}": ${validation.violations
      .map((v) => v.message)
      .join('; ')}`
  );
}

const app = document.getElementById('app') ?? document.body;
let settings = loadSettings();
let records = loadRecords();

const builtCourse = buildCourseGeometry(V1_SKYLINE_COURSE);
const swayScene = createSwayScene(app, V1_SKYLINE_COURSE, builtCourse, settings.baseFov);
swayScene.setBloomEnabled(settings.bloom);

const cues = createTraversalCues(V1_SKYLINE_COURSE.anchors);
swayScene.scene.add(cues.group);

const cameraRig = new CameraRig({
  baseFov: settings.baseFov,
  cameraRoll: settings.cameraRoll,
});
const speedlines = createSpeedlinesOverlay(app);
speedlines.setEnabled(settings.speedlines);

const colliderWorld = createBVHColliderWorld(builtCourse.compiledBvh.bvh);
const player = createPlayerState(
  V1_SKYLINE_COURSE.start.spawnPos,
  V1_SKYLINE_COURSE.start.spawnYawDeg
);
const run = createRunState(V1_SKYLINE_COURSE);
const input = new InputController({
  sensitivity: settings.mouseSensitivity,
  invertY: settings.invertY,
});
input.setYawDeg(V1_SKYLINE_COURSE.start.spawnYawDeg);
const accumulator = createAccumulatorState();

let hasEnteredCourse = false;
let lastAlpha = 1;
let prevFrameMs = performance.now();

function applySettingsState(next: SwaySettings): void {
  settings = saveSettings(next);
  input.sensitivity = settings.mouseSensitivity;
  input.invertY = settings.invertY;
  cameraRig.baseFov = settings.baseFov;
  cameraRig.cameraRoll = settings.cameraRoll;
  swayScene.setBloomEnabled(settings.bloom);
  speedlines.setEnabled(settings.speedlines);
  hud.applySettings(settings);
}

function restartFullRun(acquireLock = false): void {
  resetRunState(run, V1_SKYLINE_COURSE);
  resetPlayerState(
    player,
    V1_SKYLINE_COURSE.start.spawnPos,
    V1_SKYLINE_COURSE.start.spawnYawDeg
  );
  input.clearTransientInputs();
  input.setYawDeg(V1_SKYLINE_COURSE.start.spawnYawDeg);
  resetAccumulator(accumulator);
  cues.reset();
  cameraRig.reset(settings.baseFov);
  hud.clearSplitToast();
  lastAlpha = 1;

  if (acquireLock) {
    hasEnteredCourse = true;
    hud.setScreen('NONE');
    void input.requestLock(swayScene.renderer.domElement);
  } else if (input.isPointerLocked) {
    hud.setScreen('NONE');
  } else {
    hud.setScreen(hasEnteredCourse ? 'PAUSE' : 'TITLE');
  }
}

const hud = createHudOverlay(app, settings, {
  onPlay: () => {
    hasEnteredCourse = true;
    void input.requestLock(swayScene.renderer.domElement);
  },
  onResume: () => {
    void input.requestLock(swayScene.renderer.domElement);
  },
  onRestart: () => {
    restartFullRun(true);
  },
  onSettingsChange: (next) => {
    applySettingsState(next);
  },
  onResetPb: () => {
    records = resetCourseRecord(V1_SKYLINE_COURSE.id);
    hud.setPersonalBest(records.courses[V1_SKYLINE_COURSE.id]);
  },
});
hud.setPersonalBest(records.courses[V1_SKYLINE_COURSE.id]);

function pauseWithFreeze(): void {
  if (run.phase === 'READY' || run.phase === 'RUNNING') {
    pauseRun(run);
    resetAccumulator(accumulator);
    hud.setScreen(hasEnteredCourse ? 'PAUSE' : 'TITLE');
  }
}

const onCanvasClick = (): void => {
  if (!input.isPointerLocked && run.phase !== 'FINISHED') {
    hasEnteredCourse = true;
    void input.requestLock(swayScene.renderer.domElement);
  }
};

const onPointerLockChange = (): void => {
  const locked = document.pointerLockElement === swayScene.renderer.domElement;
  input.onPointerLockChange(locked);
  if (locked) {
    hasEnteredCourse = true;
    if (run.phase === 'PAUSED') {
      resumeRun(run);
    }
    resetAccumulator(accumulator);
    hud.setScreen('NONE');
  } else if (run.phase !== 'FINISHED') {
    pauseWithFreeze();
  }
};

const onWindowBlur = (): void => {
  input.onWindowBlur();
  if (run.phase !== 'FINISHED') {
    pauseWithFreeze();
  }
};

const onVisibilityChange = (): void => {
  resetAccumulator(accumulator);
  if (document.hidden && run.phase !== 'FINISHED') {
    pauseWithFreeze();
  }
};

const onKeyDown = (e: KeyboardEvent): void => {
  if (e.code === 'Escape' && input.isPointerLocked) {
    document.exitPointerLock();
    return;
  }
  if (e.code === 'KeyR' && !e.repeat) {
    restartFullRun(hasEnteredCourse);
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
  swayScene.resize(window.innerWidth, window.innerHeight);
  speedlines.resize(window.innerWidth, window.innerHeight);
};

swayScene.renderer.domElement.addEventListener('click', onCanvasClick);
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
  const frameDt = Math.max(0, (timestampMs - prevFrameMs) / 1000);
  prevFrameMs = timestampMs;

  if (input.consumeRestartRequested()) {
    restartFullRun(run.phase === 'FINISHED');
  }

  if (run.phase !== 'PAUSED' && run.phase !== 'FINISHED' && input.isPointerLocked) {
    const tick = stepAccumulatorFromTimestamp(accumulator, timestampMs, (fixedDt) => {
      const frame = input.sampleFrame();
      const stepEvt = stepPlayerMovement(
        player,
        frame,
        V1_SKYLINE_COURSE.anchors,
        colliderWorld,
        MOVEMENT_PARAMS,
        fixedDt
      );

      cues.recordStepEvents(stepEvt, player, swayScene.camera.position);
      if (stepEvt.landedHard > 0) {
        cameraRig.triggerHardLanding(stepEvt.landedHard);
      }

      const runEvt = stepRunState(run, V1_SKYLINE_COURSE, player.pos, frame, fixedDt);
      if (runEvt.checkpointCleared) {
        const pbSplits = records.courses[V1_SKYLINE_COURSE.id]?.checkpointSplitsMs;
        hud.showSplitToast(
          runEvt.checkpointCleared.index,
          runEvt.checkpointCleared.splitMs,
          pbSplits?.[runEvt.checkpointCleared.index - 1]
        );
      }

      if (runEvt.respawned) {
        resetPlayerState(
          player,
          runEvt.respawned.spawnPos,
          runEvt.respawned.spawnYawDeg
        );
        input.setYawDeg(runEvt.respawned.spawnYawDeg);
      } else if (runEvt.finished) {
        const prevRecord = records.courses[V1_SKYLINE_COURSE.id];
        const outcome = recordCourseFinish(
          V1_SKYLINE_COURSE.id,
          run.elapsedMs,
          run.checkpointSplitsMs
        );
        records = outcome.records;
        hud.setPersonalBest(records.courses[V1_SKYLINE_COURSE.id]);
        hud.showFinishSummary(
          run.elapsedMs,
          run.checkpointSplitsMs,
          outcome,
          prevRecord?.checkpointSplitsMs
        );
        hud.setScreen('FINISH');
        if (input.isPointerLocked) {
          document.exitPointerLock();
        }
      }
    });
    lastAlpha = tick.alpha;
  }

  cameraRig.update(
    swayScene.camera,
    player,
    lastAlpha,
    cues.boostKickAlpha(),
    frameDt
  );
  cues.update(player, swayScene.camera, frameDt);
  swayScene.updateGateVisuals(run.nextCheckpointIndex, timestampMs / 1000);

  const speed = getPlayerSpeed(player);
  speedlines.draw(speed, cues.boostKickAlpha(), timestampMs);

  const clearedCheckpoints = Math.min(
    V1_SKYLINE_COURSE.checkpoints.length,
    run.nextCheckpointIndex - 1
  );
  hud.updateInRunHud(
    player,
    run.elapsedMs,
    clearedCheckpoints,
    V1_SKYLINE_COURSE.checkpoints.length,
    swayScene.camera,
    cues.isDryFiring(),
    frameDt
  );

  swayScene.render();
}

rafId = requestAnimationFrame(animate);

window.addEventListener('beforeunload', () => {
  cancelAnimationFrame(rafId);
  swayScene.renderer.domElement.removeEventListener('click', onCanvasClick);
  document.removeEventListener('pointerlockchange', onPointerLockChange);
  document.removeEventListener('visibilitychange', onVisibilityChange);
  window.removeEventListener('blur', onWindowBlur);
  window.removeEventListener('keydown', onKeyDown);
  window.removeEventListener('keyup', onKeyUp);
  window.removeEventListener('mousedown', onMouseDown);
  window.removeEventListener('mouseup', onMouseUp);
  window.removeEventListener('mousemove', onMouseMove);
  window.removeEventListener('resize', onResize);

  hud.dispose();
  speedlines.dispose();
  cues.dispose();
  builtCourse.dispose();
  swayScene.dispose();
});
