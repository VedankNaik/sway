/**
 * Versioned localStorage persistence for sway.v1.settings & sway.v1.records.
 * Pure TypeScript — wraps all storage access in try/catch with schema validation.
 */
import { CAMERA_PARAMS } from '../config/params';

export const SETTINGS_STORAGE_KEY = 'sway.v1.settings';
export const RECORDS_STORAGE_KEY = 'sway.v1.records';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface SwaySettings {
  readonly schemaVersion: 1;
  readonly mouseSensitivity: number;
  readonly invertY: boolean;
  readonly baseFov: number;
  readonly bloom: boolean;
  readonly cameraRoll: boolean;
  readonly speedlines: boolean;
  readonly showControlsHint: boolean;
  readonly masterVolume: number;
  readonly ambienceVolume: number;
  readonly muted: boolean;
}

export interface CourseRecord {
  readonly bestTimeMs: number;
  readonly checkpointSplitsMs: readonly number[];
  readonly updatedAt: string;
}

export interface SwayRecords {
  readonly schemaVersion: 1;
  readonly courses: Readonly<Record<string, CourseRecord>>;
}

export interface FinishRecordOutcome {
  readonly isNewPb: boolean;
  readonly previousBestMs: number | null;
  readonly deltaMs: number | null;
  readonly record: CourseRecord;
  readonly records: SwayRecords;
}

export const DEFAULT_SETTINGS: SwaySettings = {
  schemaVersion: 1,
  mouseSensitivity: CAMERA_PARAMS.defaultMouseSensitivity,
  invertY: false,
  baseFov: CAMERA_PARAMS.defaultBaseFov,
  bloom: false,
  cameraRoll: true,
  speedlines: true,
  showControlsHint: true,
  masterVolume: 0.8,
  ambienceVolume: 0.5,
  muted: false,
};

export const DEFAULT_RECORDS: SwayRecords = {
  schemaVersion: 1,
  courses: {},
};

function getDefaultStorage(): StorageLike | undefined {
  try {
    return typeof globalThis !== 'undefined' && 'localStorage' in globalThis
      ? globalThis.localStorage
      : undefined;
  } catch {
    return undefined;
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function finiteNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function booleanOrDefault(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

export function normalizeSettings(input: Partial<SwaySettings>): SwaySettings {
  return {
    schemaVersion: 1,
    mouseSensitivity: clamp(
      finiteNumber(input.mouseSensitivity, DEFAULT_SETTINGS.mouseSensitivity),
      0.0005,
      0.01
    ),
    invertY: booleanOrDefault(input.invertY, DEFAULT_SETTINGS.invertY),
    baseFov: clamp(
      finiteNumber(input.baseFov, DEFAULT_SETTINGS.baseFov),
      CAMERA_PARAMS.baseFovMin,
      CAMERA_PARAMS.baseFovMax
    ),
    bloom: booleanOrDefault(input.bloom, DEFAULT_SETTINGS.bloom),
    cameraRoll: booleanOrDefault(input.cameraRoll, DEFAULT_SETTINGS.cameraRoll),
    speedlines: booleanOrDefault(input.speedlines, DEFAULT_SETTINGS.speedlines),
    showControlsHint: booleanOrDefault(
      input.showControlsHint,
      DEFAULT_SETTINGS.showControlsHint
    ),
    masterVolume: clamp(
      finiteNumber(input.masterVolume, DEFAULT_SETTINGS.masterVolume),
      0,
      1
    ),
    ambienceVolume: clamp(
      finiteNumber(input.ambienceVolume, DEFAULT_SETTINGS.ambienceVolume),
      0,
      1
    ),
    muted: booleanOrDefault(input.muted, DEFAULT_SETTINGS.muted),
  };
}

export function loadSettings(storage: StorageLike | undefined = getDefaultStorage()): SwaySettings {
  if (!storage) return DEFAULT_SETTINGS;
  try {
    const raw = storage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Record<string, unknown> | null;
    if (!parsed || typeof parsed !== 'object' || parsed.schemaVersion !== 1) {
      return DEFAULT_SETTINGS;
    }
    return normalizeSettings(parsed as Partial<SwaySettings>);
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(
  settings: SwaySettings,
  storage: StorageLike | undefined = getDefaultStorage()
): SwaySettings {
  const normalized = normalizeSettings(settings);
  if (!storage) return normalized;
  try {
    storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // Storage quota or privacy mode failure degrades cleanly
  }
  return normalized;
}

function isValidCourseRecord(value: unknown): value is CourseRecord {
  if (!value || typeof value !== 'object') return false;
  const rec = value as Record<string, unknown>;
  if (typeof rec.bestTimeMs !== 'number' || !Number.isFinite(rec.bestTimeMs) || rec.bestTimeMs < 0) {
    return false;
  }
  if (!Array.isArray(rec.checkpointSplitsMs)) return false;
  if (
    !rec.checkpointSplitsMs.every(
      (n) => typeof n === 'number' && Number.isFinite(n) && n >= 0
    )
  ) {
    return false;
  }
  return typeof rec.updatedAt === 'string';
}

export function loadRecords(storage: StorageLike | undefined = getDefaultStorage()): SwayRecords {
  if (!storage) return DEFAULT_RECORDS;
  try {
    const raw = storage.getItem(RECORDS_STORAGE_KEY);
    if (!raw) return DEFAULT_RECORDS;
    const parsed = JSON.parse(raw) as Record<string, unknown> | null;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      parsed.schemaVersion !== 1 ||
      !parsed.courses ||
      typeof parsed.courses !== 'object'
    ) {
      return DEFAULT_RECORDS;
    }

    const validCourses: Record<string, CourseRecord> = {};
    for (const [courseId, entry] of Object.entries(
      parsed.courses as Record<string, unknown>
    )) {
      if (isValidCourseRecord(entry)) {
        validCourses[courseId] = {
          bestTimeMs: entry.bestTimeMs,
          checkpointSplitsMs: [...entry.checkpointSplitsMs],
          updatedAt: entry.updatedAt,
        };
      }
    }

    return {
      schemaVersion: 1,
      courses: validCourses,
    };
  } catch {
    return DEFAULT_RECORDS;
  }
}

export function saveRecords(
  records: SwayRecords,
  storage: StorageLike | undefined = getDefaultStorage()
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(RECORDS_STORAGE_KEY, JSON.stringify(records));
    return true;
  } catch {
    return false;
  }
}

export function recordCourseFinish(
  courseId: string,
  runTimeMs: number,
  checkpointSplitsMs: readonly number[],
  storage: StorageLike | undefined = getDefaultStorage()
): FinishRecordOutcome {
  const existing = loadRecords(storage);
  const prev = existing.courses[courseId];
  const previousBestMs = prev ? prev.bestTimeMs : null;
  const deltaMs = previousBestMs !== null ? runTimeMs - previousBestMs : null;
  const isNewPb = previousBestMs === null || runTimeMs < previousBestMs;

  const updatedRecord: CourseRecord = isNewPb
    ? {
        bestTimeMs: runTimeMs,
        checkpointSplitsMs: [...checkpointSplitsMs],
        updatedAt: new Date().toISOString(),
      }
    : prev!;

  const nextRecords: SwayRecords = isNewPb
    ? {
        schemaVersion: 1,
        courses: {
          ...existing.courses,
          [courseId]: updatedRecord,
        },
      }
    : existing;

  if (isNewPb) {
    saveRecords(nextRecords, storage);
  }

  return {
    isNewPb,
    previousBestMs,
    deltaMs,
    record: updatedRecord,
    records: nextRecords,
  };
}

export function resetCourseRecord(
  courseId: string,
  storage: StorageLike | undefined = getDefaultStorage()
): SwayRecords {
  const existing = loadRecords(storage);
  const remaining = { ...existing.courses };
  delete remaining[courseId];
  const next: SwayRecords = {
    schemaVersion: 1,
    courses: remaining,
  };
  saveRecords(next, storage);
  return next;
}
