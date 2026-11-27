import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS,
  loadRecords,
  loadSettings,
  recordCourseFinish,
  RECORDS_STORAGE_KEY,
  resetCourseRecord,
  saveRecords,
  saveSettings,
  SETTINGS_STORAGE_KEY,
  type StorageLike,
} from './persistence';

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

function createThrowingStorage(): StorageLike {
  return {
    getItem: () => {
      throw new Error('SecurityError');
    },
    setItem: () => {
      throw new Error('QuotaExceededError');
    },
    removeItem: () => {
      throw new Error('SecurityError');
    },
  };
}

describe('sway.v1 localStorage persistence', () => {
  it('returns default settings when storage is missing, corrupt, or throws', () => {
    expect(loadSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(loadSettings(createMemoryStorage())).toEqual(DEFAULT_SETTINGS);
    expect(
      loadSettings(createMemoryStorage({ [SETTINGS_STORAGE_KEY]: '{not-json' }))
    ).toEqual(DEFAULT_SETTINGS);
    expect(
      loadSettings(
        createMemoryStorage({
          [SETTINGS_STORAGE_KEY]: JSON.stringify({ schemaVersion: 99, baseFov: 100 }),
        })
      )
    ).toEqual(DEFAULT_SETTINGS);
    expect(loadSettings(createThrowingStorage())).toEqual(DEFAULT_SETTINGS);
  });

  it('clamps and persists validated sway.v1.settings', () => {
    const storage = createMemoryStorage();
    const saved = saveSettings(
      {
        ...DEFAULT_SETTINGS,
        baseFov: 120, // clamp to 105
        masterVolume: -0.5, // clamp to 0
        bloom: true,
        muted: true,
      },
      storage
    );

    expect(saved.baseFov).toBe(105);
    expect(saved.masterVolume).toBe(0);
    expect(loadSettings(storage)).toEqual(saved);

    // Writing to blocked storage does not throw
    expect(() => saveSettings(DEFAULT_SETTINGS, createThrowingStorage())).not.toThrow();
  });

  it('falls back cleanly on corrupt sway.v1.records and tracks PB + Checkpoint splits', () => {
    expect(
      loadRecords(createMemoryStorage({ [RECORDS_STORAGE_KEY]: 'corrupt' }))
    ).toEqual({ schemaVersion: 1, courses: {} });

    const storage = createMemoryStorage();
    const first = recordCourseFinish('v1-skyline', 58420, [11200, 23400, 35100, 47900], storage);
    expect(first.isNewPb).toBe(true);
    expect(first.previousBestMs).toBeNull();
    expect(first.record.bestTimeMs).toBe(58420);

    // Slower Run does not overwrite PB
    const slower = recordCourseFinish('v1-skyline', 60100, [11500, 24000, 36000, 49000], storage);
    expect(slower.isNewPb).toBe(false);
    expect(slower.previousBestMs).toBe(58420);
    expect(slower.deltaMs).toBe(60100 - 58420);
    expect(loadRecords(storage).courses['v1-skyline']?.bestTimeMs).toBe(58420);

    // Faster Run updates PB & splits
    const faster = recordCourseFinish('v1-skyline', 54100, [10500, 21800, 33000, 44200], storage);
    expect(faster.isNewPb).toBe(true);
    expect(faster.deltaMs).toBe(54100 - 58420);
    expect(loadRecords(storage).courses['v1-skyline']?.checkpointSplitsMs).toEqual([
      10500, 21800, 33000, 44200,
    ]);

    // Reset clears course PB
    const afterReset = resetCourseRecord('v1-skyline', storage);
    expect(afterReset.courses['v1-skyline']).toBeUndefined();
    expect(saveRecords(afterReset, storage)).toBe(true);
  });
});
