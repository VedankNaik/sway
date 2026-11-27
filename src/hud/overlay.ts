/**
 * HUD & Overlay Menus (docs/spec/sway-v1.md §8.2):
 * - Pre-run Title / Controls / PB overlay (Play or backdrop canvas click locks pointer)
 * - 4-element in-run HUD (top-center timer/CP/PB/split toast, center reticle+bracket,
 *   bottom-left speedometer+Slide/Swing pill, bottom-right toggleable controls strip)
 * - Pause overlay (Resume, Restart Run, Input, Visuals & Comfort, Audio, two-click Reset PB)
 * - Finish overlay (Final time, NEW PB! / +delta, cumulative Checkpoint split table, Run Again)
 */
import * as THREE from 'three';
import { getPlayerSpeed } from '../physics/movement';
import type { PlayerState } from '../physics/types';
import type { CourseRecord, FinishRecordOutcome, SwaySettings } from '../storage/persistence';

export type OverlayScreen = 'TITLE' | 'NONE' | 'PAUSE' | 'FINISH';

export interface HudOverlayCallbacks {
  onPlay: () => void;
  onResume: () => void;
  onRestart: () => void;
  onSettingsChange: (next: SwaySettings) => void;
  onResetPb: () => void;
}

export interface HudOverlay {
  readonly setScreen: (screen: OverlayScreen) => void;
  readonly setPersonalBest: (record: CourseRecord | undefined) => void;
  readonly showSplitToast: (checkpointIndex: number, splitMs: number, pbSplitMs?: number) => void;
  readonly clearSplitToast: () => void;
  readonly showFinishSummary: (
    finalTimeMs: number,
    splitsMs: readonly number[],
    outcome: FinishRecordOutcome,
    previousPbSplitsMs?: readonly number[]
  ) => void;
  readonly updateInRunHud: (
    player: PlayerState,
    elapsedMs: number,
    clearedCheckpoints: number,
    totalCheckpoints: number,
    camera: THREE.PerspectiveCamera,
    isDryFiring: boolean,
    frameDt: number
  ) => void;
  readonly applySettings: (settings: SwaySettings) => void;
  readonly dispose: () => void;
}

export function formatRunTimeMs(ms: number): string {
  const safeMs = Math.max(0, ms);
  const totalCs = Math.floor(safeMs / 10);
  const cs = totalCs % 100;
  const totalSec = Math.floor(totalCs / 100);
  const sec = totalSec % 60;
  const min = Math.floor(totalSec / 60);
  return `${min}:${String(sec).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

export function formatSplitDeltaMs(deltaMs: number): string {
  const sign = deltaMs < 0 ? '-' : '+';
  return `${sign}${(Math.abs(deltaMs) / 1000).toFixed(2)}s`;
}

function renderDeltaSpan(deltaMs: number): string {
  const cls = deltaMs <= 0 ? 'sway-delta-ahead' : 'sway-delta-behind';
  return `<span class="${cls}">${formatSplitDeltaMs(deltaMs)}</span>`;
}

function injectOverlayStyles(): HTMLStyleElement {
  const style = document.createElement('style');
  style.textContent = `
    .sway-hud { position: fixed; inset: 0; pointer-events: none; z-index: 4; }
    .sway-hud.hidden { display: none; }
    .sway-top-bar {
      position: absolute; top: 18px; left: 50%; transform: translateX(-50%);
      display: flex; flex-direction: column; align-items: center; gap: 6px;
    }
    .sway-timer-pill {
      display: flex; align-items: baseline; gap: 14px;
      padding: 8px 18px; background: rgba(7, 10, 22, 0.78);
      border: 1px solid rgba(207, 239, 255, 0.2); font-variant-numeric: tabular-nums;
    }
    .sway-timer-main { font-size: 28px; font-weight: 800; letter-spacing: -0.02em; }
    .sway-timer-meta { font-size: 12px; color: #8aa0bd; display: flex; gap: 12px; }
    .sway-split-toast {
      padding: 4px 12px; font-size: 13px; font-weight: 700; font-variant-numeric: tabular-nums;
      background: rgba(7, 10, 22, 0.88); border: 1px solid rgba(207, 239, 255, 0.22);
      opacity: 0; transition: opacity 150ms ease;
    }
    .sway-split-toast.visible { opacity: 1; }
    .sway-split-toast.ahead { color: #00f5a0; border-color: rgba(0, 245, 160, 0.5); }
    .sway-split-toast.behind { color: #e11d48; border-color: rgba(225, 29, 72, 0.5); }
    .sway-reticle {
      position: absolute; left: 50%; top: 50%; width: 14px; height: 14px;
      transform: translate(-50%, -50%); transition: transform 75ms ease-out;
    }
    .sway-reticle::before {
      content: ""; position: absolute; inset: 0; border-radius: 50%;
      border: 1.5px solid rgba(207, 239, 255, 0.7);
    }
    .sway-reticle.locked::before {
      border-color: #ff8c00; box-shadow: 0 0 10px rgba(255, 140, 0, 0.7); transform: scale(1.25);
    }
    .sway-reticle.tethered::before {
      border-color: #00f0ff; box-shadow: 0 0 12px rgba(0, 240, 255, 0.75); transform: scale(0.85);
    }
    .sway-reticle.dry-fire { transform: translate(-50%, -50%) scale(1.65); }
    .sway-reticle.dry-fire::before { border-color: #e11d48; }
    .sway-bracket {
      position: absolute; width: 34px; height: 34px; margin-left: -17px; margin-top: -17px;
      border: 2px solid #ff8c00; box-shadow: 0 0 14px rgba(255, 140, 0, 0.45);
      transform: rotate(45deg); display: none;
    }
    .sway-bracket.active { display: block; }
    .sway-speed-box {
      position: absolute; bottom: 24px; left: 24px;
      display: flex; align-items: baseline; gap: 10px; font-variant-numeric: tabular-nums;
    }
    .sway-speed-num {
      font-size: 44px; font-weight: 800; line-height: 1; letter-spacing: -0.03em;
      text-shadow: 0 0 18px rgba(0, 240, 255, 0.35);
    }
    .sway-speed-unit { font-size: 13px; color: #8aa0bd; }
    .sway-state-pill {
      padding: 2px 8px; font-size: 11px; font-weight: 700; letter-spacing: 0.06em;
      text-transform: uppercase; border: 1px solid rgba(207, 239, 255, 0.25);
      background: rgba(7, 10, 22, 0.75); color: #cfefff;
    }
    .sway-state-pill.hidden { display: none; }
    .sway-state-pill[data-mode="SLIDE"] { color: #38bdf8; border-color: rgba(56, 189, 248, 0.55); }
    .sway-state-pill[data-mode="SWING"] { color: #ff9f2e; border-color: rgba(255, 140, 0, 0.6); }
    .sway-controls-strip {
      position: absolute; bottom: 24px; right: 24px;
      padding: 8px 12px; font-size: 11px; color: #8aa0bd; line-height: 1.6;
      background: rgba(7, 10, 22, 0.72); border: 1px solid rgba(207, 239, 255, 0.16);
      text-align: right;
    }
    .sway-controls-strip.hidden { display: none; }
    .sway-controls-strip kbd {
      color: #e6f4ff; border: 1px solid rgba(255, 255, 255, 0.22);
      padding: 0 4px; border-radius: 2px; font-family: inherit;
    }
    .sway-modal {
      position: fixed; inset: 0; z-index: 10; display: flex; align-items: center; justify-content: center;
      background: rgba(5, 7, 16, 0.72); backdrop-filter: blur(5px);
    }
    .sway-modal.hidden { display: none; }
    .sway-card {
      width: min(560px, 92vw); max-height: 88vh; overflow-y: auto;
      padding: 24px 28px; background: rgba(9, 13, 28, 0.94);
      border: 1px solid rgba(207, 239, 255, 0.22); box-shadow: 0 20px 60px rgba(0, 0, 0, 0.6);
    }
    .sway-title { font-size: 32px; font-weight: 800; letter-spacing: 0.12em; margin: 0 0 6px; }
    .sway-sub { color: #8aa0bd; font-size: 13px; margin: 0 0 18px; }
    .sway-pb-banner {
      padding: 10px 14px; margin-bottom: 16px; font-size: 13px; font-variant-numeric: tabular-nums;
      background: rgba(0, 240, 255, 0.08); border: 1px solid rgba(0, 240, 255, 0.28);
      display: flex; justify-content: space-between; align-items: center;
    }
    .sway-btn-row { display: flex; flex-wrap: wrap; gap: 10px; margin: 14px 0; }
    .sway-btn {
      cursor: pointer; padding: 10px 16px; font: inherit; font-size: 13px; font-weight: 700;
      color: #e6f4ff; background: rgba(255, 255, 255, 0.06);
      border: 1px solid rgba(207, 239, 255, 0.24);
    }
    .sway-btn:hover { background: rgba(255, 255, 255, 0.14); }
    .sway-btn.primary {
      background: rgba(0, 240, 255, 0.18); border-color: #00f0ff; color: #00f0ff;
    }
    .sway-btn.danger {
      border-color: rgba(225, 29, 72, 0.6); color: #fb7185;
    }
    .sway-section-head {
      margin: 18px 0 8px; font-size: 11px; letter-spacing: 0.1em;
      text-transform: uppercase; color: #8aa0bd; border-bottom: 1px solid rgba(207, 239, 255, 0.12);
      padding-bottom: 4px;
    }
    .sway-setting-row {
      display: flex; justify-content: space-between; align-items: center; gap: 12px;
      padding: 6px 0; font-size: 12px;
    }
    .sway-setting-control { display: flex; align-items: center; gap: 8px; }
    .sway-split-table {
      width: 100%; border-collapse: collapse; margin: 12px 0; font-size: 13px;
      font-variant-numeric: tabular-nums;
    }
    .sway-split-table th, .sway-split-table td {
      padding: 6px 8px; border-bottom: 1px solid rgba(207, 239, 255, 0.12); text-align: left;
    }
    .sway-split-table td:last-child, .sway-split-table th:last-child { text-align: right; }
    .sway-badge-pb {
      display: inline-block; padding: 2px 8px; font-size: 11px; font-weight: 800;
      color: #070913; background: #00f5a0; margin-left: 10px;
    }
    .sway-delta-ahead { color: #00f5a0; }
    .sway-delta-behind { color: #fb7185; }
  `;
  document.head.appendChild(style);
  return style;
}

export function createHudOverlay(
  container: HTMLElement,
  initialSettings: SwaySettings,
  callbacks: HudOverlayCallbacks
): HudOverlay {
  const styleEl = injectOverlayStyles();
  let currentSettings: SwaySettings = { ...initialSettings };
  let currentScreen: OverlayScreen = 'TITLE';
  let toastTimer = 0;
  let resetPbArmed = false;

  // 1. In-run 4-element HUD
  const hudRoot = document.createElement('div');
  hudRoot.className = 'sway-hud hidden';

  const topBar = document.createElement('div');
  topBar.className = 'sway-top-bar';
  const timerPill = document.createElement('div');
  timerPill.className = 'sway-timer-pill';
  const timerMain = document.createElement('span');
  timerMain.className = 'sway-timer-main';
  timerMain.textContent = '0:00.00';
  const timerMeta = document.createElement('span');
  timerMeta.className = 'sway-timer-meta';
  const cpCounterEl = document.createElement('span');
  cpCounterEl.textContent = 'CP 0/4';
  const hudPbEl = document.createElement('span');
  hudPbEl.textContent = 'PB --:--.--';
  timerMeta.append(cpCounterEl, hudPbEl);
  timerPill.append(timerMain, timerMeta);

  const splitToast = document.createElement('div');
  splitToast.className = 'sway-split-toast';
  topBar.append(timerPill, splitToast);

  const reticleEl = document.createElement('div');
  reticleEl.className = 'sway-reticle';
  const bracketEl = document.createElement('div');
  bracketEl.className = 'sway-bracket';

  const speedBox = document.createElement('div');
  speedBox.className = 'sway-speed-box';
  const speedNumEl = document.createElement('span');
  speedNumEl.className = 'sway-speed-num';
  speedNumEl.textContent = '0.0';
  const speedUnitEl = document.createElement('span');
  speedUnitEl.className = 'sway-speed-unit';
  speedUnitEl.textContent = 'm/s';
  const statePillEl = document.createElement('span');
  statePillEl.className = 'sway-state-pill hidden';
  speedBox.append(speedNumEl, speedUnitEl, statePillEl);

  const controlsStrip = document.createElement('div');
  controlsStrip.className = 'sway-controls-strip';
  controlsStrip.innerHTML =
    '<kbd>WASD</kbd> Move &middot; <kbd>Space</kbd> Jump / Boost &middot; <kbd>LMB</kbd> Tether &middot; <kbd>Shift</kbd>/<kbd>C</kbd> Slide &middot; <kbd>R</kbd> Restart &middot; <kbd>Esc</kbd> Pause';

  hudRoot.append(topBar, reticleEl, bracketEl, speedBox, controlsStrip);
  container.appendChild(hudRoot);

  // 2. Modal Overlay (Title / Pause / Finish)
  const modalRoot = document.createElement('div');
  modalRoot.className = 'sway-modal';
  modalRoot.addEventListener('click', (e) => {
    // Allow clicking outside the Title card (the live 3D skyline backdrop) to start Play
    if (e.target === modalRoot && currentScreen === 'TITLE') {
      callbacks.onPlay();
    }
  });
  const card = document.createElement('div');
  card.className = 'sway-card';
  modalRoot.appendChild(card);
  container.appendChild(modalRoot);

  // Title view
  const titleView = document.createElement('div');
  const titlePbValue = document.createElement('strong');
  titlePbValue.textContent = '--:--.--';
  titleView.innerHTML = `
    <h1 class="sway-title">SWAY</h1>
    <p class="sway-sub">v1-skyline &middot; 5-segment grapple &amp; momentum time-trial</p>
  `;
  const titlePbBanner = document.createElement('div');
  titlePbBanner.className = 'sway-pb-banner';
  const titlePbLabel = document.createElement('span');
  titlePbLabel.textContent = 'Personal Best (v1-skyline)';
  titlePbBanner.append(titlePbLabel, titlePbValue);

  const titleControls = document.createElement('p');
  titleControls.className = 'sway-sub';
  titleControls.innerHTML =
    '<strong>WASD</strong> Move / Air-Strafe &middot; <strong>Space</strong> Jump / Release Boost &middot; <strong>LMB</strong> Hold Tether &middot; <strong>Shift / C</strong> Slide &middot; <strong>R</strong> Restart &middot; <strong>Esc</strong> Pause';

  const titleBtnRow = document.createElement('div');
  titleBtnRow.className = 'sway-btn-row';
  const btnPlay = document.createElement('button');
  btnPlay.className = 'sway-btn primary';
  btnPlay.textContent = 'Play';
  btnPlay.addEventListener('click', () => callbacks.onPlay());
  titleBtnRow.appendChild(btnPlay);
  titleView.append(titlePbBanner, titleControls, titleBtnRow);

  // Pause view
  const pauseView = document.createElement('div');
  const pauseHeader = document.createElement('h2');
  pauseHeader.className = 'sway-title';
  pauseHeader.style.fontSize = '22px';
  pauseHeader.textContent = 'PAUSED';

  const pauseBtnRow = document.createElement('div');
  pauseBtnRow.className = 'sway-btn-row';
  const btnResume = document.createElement('button');
  btnResume.className = 'sway-btn primary';
  btnResume.textContent = 'Resume';
  btnResume.addEventListener('click', () => callbacks.onResume());
  const btnRestart = document.createElement('button');
  btnRestart.className = 'sway-btn';
  btnRestart.textContent = 'Restart Run (R)';
  btnRestart.addEventListener('click', () => callbacks.onRestart());
  const btnResetPb = document.createElement('button');
  btnResetPb.className = 'sway-btn danger';
  btnResetPb.textContent = 'Reset PB';
  btnResetPb.addEventListener('click', () => {
    if (!resetPbArmed) {
      resetPbArmed = true;
      btnResetPb.textContent = 'Confirm Reset';
      return;
    }
    resetPbArmed = false;
    btnResetPb.textContent = 'Reset PB';
    callbacks.onResetPb();
  });
  pauseBtnRow.append(btnResume, btnRestart, btnResetPb);

  const settingsHost = document.createElement('div');
  pauseView.append(pauseHeader, pauseBtnRow, settingsHost);

  const emitSettings = (patch: Partial<SwaySettings>): void => {
    currentSettings = { ...currentSettings, ...patch };
    callbacks.onSettingsChange(currentSettings);
  };

  function addSectionHead(title: string): void {
    const el = document.createElement('div');
    el.className = 'sway-section-head';
    el.textContent = title;
    settingsHost.appendChild(el);
  }

  interface RangeControl {
    sync: (v: number) => void;
  }

  function addRangeSetting(
    label: string,
    bounds: { min: number; max: number; step: number },
    initial: number,
    format: (v: number) => string,
    onChange: (v: number) => void
  ): RangeControl {
    const row = document.createElement('label');
    row.className = 'sway-setting-row';
    const textEl = document.createElement('span');
    textEl.textContent = label;
    const ctrl = document.createElement('span');
    ctrl.className = 'sway-setting-control';
    const input = document.createElement('input');
    input.type = 'range';
    input.min = String(bounds.min);
    input.max = String(bounds.max);
    input.step = String(bounds.step);
    input.value = String(initial);
    const valEl = document.createElement('span');
    valEl.style.minWidth = '54px';
    valEl.style.textAlign = 'right';
    valEl.textContent = format(initial);
    input.addEventListener('input', () => {
      const next = Number(input.value);
      valEl.textContent = format(next);
      onChange(next);
    });
    ctrl.append(input, valEl);
    row.append(textEl, ctrl);
    settingsHost.appendChild(row);
    return {
      sync: (v: number) => {
        input.value = String(v);
        valEl.textContent = format(v);
      },
    };
  }

  function addToggleSetting(
    label: string,
    initial: boolean,
    onChange: (v: boolean) => void
  ): HTMLInputElement {
    const row = document.createElement('label');
    row.className = 'sway-setting-row';
    const textEl = document.createElement('span');
    textEl.textContent = label;
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = initial;
    input.addEventListener('change', () => onChange(input.checked));
    row.append(textEl, input);
    settingsHost.appendChild(row);
    return input;
  }

  addSectionHead('Input');
  const sensControl = addRangeSetting(
    'Mouse Sensitivity',
    { min: 0.0006, max: 0.005, step: 0.0002 },
    currentSettings.mouseSensitivity,
    (v) => v.toFixed(4),
    (v) => emitSettings({ mouseSensitivity: v })
  );
  const invertYInput = addToggleSetting('Invert Y', currentSettings.invertY, (v) =>
    emitSettings({ invertY: v })
  );

  addSectionHead('Visuals & Comfort');
  const fovControl = addRangeSetting(
    'Base FOV',
    { min: 80, max: 105, step: 1 },
    currentSettings.baseFov,
    (v) => `${v.toFixed(0)}°`,
    (v) => emitSettings({ baseFov: v })
  );
  const bloomInput = addToggleSetting('Bloom', currentSettings.bloom, (v) =>
    emitSettings({ bloom: v })
  );
  const rollInput = addToggleSetting(
    'Camera Roll / Bank',
    currentSettings.cameraRoll,
    (v) => emitSettings({ cameraRoll: v })
  );
  const speedlinesInput = addToggleSetting(
    'Speedlines',
    currentSettings.speedlines,
    (v) => emitSettings({ speedlines: v })
  );
  const controlsHintInput = addToggleSetting(
    'Show Controls Hint',
    currentSettings.showControlsHint,
    (v) => emitSettings({ showControlsHint: v })
  );

  addSectionHead('Audio');
  const masterVolControl = addRangeSetting(
    'Master Volume',
    { min: 0, max: 1, step: 0.05 },
    currentSettings.masterVolume,
    (v) => `${Math.round(v * 100)}%`,
    (v) => emitSettings({ masterVolume: v })
  );
  const ambienceVolControl = addRangeSetting(
    'Ambience Volume',
    { min: 0, max: 1, step: 0.05 },
    currentSettings.ambienceVolume,
    (v) => `${Math.round(v * 100)}%`,
    (v) => emitSettings({ ambienceVolume: v })
  );
  const muteInput = addToggleSetting('Mute Audio', currentSettings.muted, (v) =>
    emitSettings({ muted: v })
  );

  // Finish view
  const finishView = document.createElement('div');
  const finishHeading = document.createElement('h2');
  finishHeading.className = 'sway-title';
  finishHeading.style.fontSize = '24px';
  finishHeading.textContent = 'FINISH';
  const finishSummaryEl = document.createElement('div');
  finishSummaryEl.className = 'sway-pb-banner';
  const finishTableEl = document.createElement('table');
  finishTableEl.className = 'sway-split-table';
  const finishBtnRow = document.createElement('div');
  finishBtnRow.className = 'sway-btn-row';
  const btnRunAgain = document.createElement('button');
  btnRunAgain.className = 'sway-btn primary';
  btnRunAgain.textContent = 'Run Again';
  btnRunAgain.addEventListener('click', () => callbacks.onRestart());
  const finishHint = document.createElement('span');
  finishHint.className = 'sway-sub';
  finishHint.style.margin = 'auto 0';
  finishHint.textContent = 'Press R for instant restart';
  finishBtnRow.append(btnRunAgain, finishHint);
  finishView.append(finishHeading, finishSummaryEl, finishTableEl, finishBtnRow);

  card.append(titleView, pauseView, finishView);

  const _proj = new THREE.Vector3();

  const clearSplitToast = (): void => {
    toastTimer = 0;
    splitToast.className = 'sway-split-toast';
    splitToast.textContent = '';
  };

  const applySettings = (settings: SwaySettings): void => {
    currentSettings = { ...settings };
    sensControl.sync(settings.mouseSensitivity);
    invertYInput.checked = settings.invertY;
    fovControl.sync(settings.baseFov);
    bloomInput.checked = settings.bloom;
    rollInput.checked = settings.cameraRoll;
    speedlinesInput.checked = settings.speedlines;
    controlsHintInput.checked = settings.showControlsHint;
    masterVolControl.sync(settings.masterVolume);
    ambienceVolControl.sync(settings.ambienceVolume);
    muteInput.checked = settings.muted;
    controlsStrip.classList.toggle('hidden', !settings.showControlsHint);
  };

  const setPersonalBest = (record: CourseRecord | undefined): void => {
    const label = record ? formatRunTimeMs(record.bestTimeMs) : '--:--.--';
    titlePbValue.textContent = label;
    hudPbEl.textContent = `PB ${label}`;
  };

  const setScreen = (screen: OverlayScreen): void => {
    currentScreen = screen;
    resetPbArmed = false;
    btnResetPb.textContent = 'Reset PB';
    if (screen === 'TITLE') {
      clearSplitToast();
    }

    hudRoot.classList.toggle('hidden', screen !== 'NONE');
    modalRoot.classList.toggle('hidden', screen === 'NONE');
    titleView.style.display = screen === 'TITLE' ? 'block' : 'none';
    pauseView.style.display = screen === 'PAUSE' ? 'block' : 'none';
    finishView.style.display = screen === 'FINISH' ? 'block' : 'none';
  };

  const showSplitToast = (
    checkpointIndex: number,
    splitMs: number,
    pbSplitMs?: number
  ): void => {
    toastTimer = 1.8;
    splitToast.className = 'sway-split-toast visible';
    if (pbSplitMs !== undefined) {
      const delta = splitMs - pbSplitMs;
      splitToast.textContent = `CP ${checkpointIndex}  ${formatRunTimeMs(splitMs)} (${formatSplitDeltaMs(delta)})`;
      splitToast.classList.add(delta <= 0 ? 'ahead' : 'behind');
    } else {
      splitToast.textContent = `CP ${checkpointIndex}  ${formatRunTimeMs(splitMs)}`;
    }
  };

  const showFinishSummary = (
    finalTimeMs: number,
    splitsMs: readonly number[],
    outcome: FinishRecordOutcome,
    previousPbSplitsMs?: readonly number[]
  ): void => {
    const timeLabel = formatRunTimeMs(finalTimeMs);
    const badgeHtml = outcome.isNewPb
      ? '<span class="sway-badge-pb">NEW PB!</span>'
      : outcome.deltaMs !== null
        ? renderDeltaSpan(outcome.deltaMs)
        : '';
    finishSummaryEl.innerHTML = `<span>Final Time</span><span><strong>${timeLabel}</strong>${badgeHtml}</span>`;

    const rows: string[] = [
      '<thead><tr><th>Gate</th><th>Split</th><th>vs PB</th></tr></thead><tbody>',
    ];
    for (let i = 0; i < splitsMs.length; i++) {
      const pbSplit = previousPbSplitsMs?.[i];
      const deltaCell =
        pbSplit !== undefined ? renderDeltaSpan(splitsMs[i] - pbSplit) : '—';
      rows.push(
        `<tr><td>Checkpoint ${i + 1}</td><td>${formatRunTimeMs(splitsMs[i])}</td><td>${deltaCell}</td></tr>`
      );
    }
    const finishDeltaCell =
      outcome.deltaMs !== null ? renderDeltaSpan(outcome.deltaMs) : '—';
    rows.push(
      `<tr><td><strong>Finish</strong></td><td><strong>${timeLabel}</strong></td><td>${finishDeltaCell}</td></tr></tbody>`
    );
    finishTableEl.innerHTML = rows.join('');
  };

  const updateInRunHud = (
    player: PlayerState,
    elapsedMs: number,
    clearedCheckpoints: number,
    totalCheckpoints: number,
    camera: THREE.PerspectiveCamera,
    isDryFiring: boolean,
    frameDt: number
  ): void => {
    timerMain.textContent = formatRunTimeMs(elapsedMs);
    cpCounterEl.textContent = `CP ${clearedCheckpoints}/${totalCheckpoints}`;

    if (toastTimer > 0) {
      toastTimer = Math.max(0, toastTimer - frameDt);
      if (toastTimer <= 0) {
        clearSplitToast();
      }
    }

    speedNumEl.textContent = getPlayerSpeed(player).toFixed(1);

    const isSwinging =
      player.mode === 'SWING_TAUT' || player.mode === 'SWING_SLACK';
    const isSliding = player.mode === 'SLIDE';
    if (isSwinging) {
      statePillEl.textContent = 'Swing';
      statePillEl.dataset.mode = 'SWING';
      statePillEl.classList.remove('hidden');
    } else if (isSliding) {
      statePillEl.textContent = 'Slide';
      statePillEl.dataset.mode = 'SLIDE';
      statePillEl.classList.remove('hidden');
    } else {
      statePillEl.classList.add('hidden');
      delete statePillEl.dataset.mode;
    }

    reticleEl.classList.toggle('locked', Boolean(player.targetAnchor) && !player.swing);
    reticleEl.classList.toggle('tethered', Boolean(player.swing));
    reticleEl.classList.toggle('dry-fire', isDryFiring);

    if (player.targetAnchor && !player.swing) {
      const p = player.targetAnchor.anchor.position;
      _proj.set(p.x, p.y, p.z).project(camera);
      if (_proj.z < 1) {
        bracketEl.style.left = `${(_proj.x * 0.5 + 0.5) * window.innerWidth}px`;
        bracketEl.style.top = `${(-_proj.y * 0.5 + 0.5) * window.innerHeight}px`;
        bracketEl.classList.add('active');
      } else {
        bracketEl.classList.remove('active');
      }
    } else {
      bracketEl.classList.remove('active');
    }
  };

  const dispose = (): void => {
    hudRoot.remove();
    modalRoot.remove();
    styleEl.remove();
  };

  applySettings(initialSettings);
  setScreen('TITLE');

  return {
    setScreen,
    setPersonalBest,
    showSplitToast,
    clearSplitToast,
    showFinishSummary,
    updateInRunHud,
    applySettings,
    dispose,
  };
}
