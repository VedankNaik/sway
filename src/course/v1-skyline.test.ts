import { describe, expect, it } from 'vitest';
import { V1_SKYLINE_COURSE } from './v1-skyline';
import { validateCourse } from './validate';

describe('V1_SKYLINE_COURSE', () => {
  it('passes all five Course invariants with zero violations', () => {
    const result = validateCourse(V1_SKYLINE_COURSE);
    expect(result.violations).toEqual([]);
    expect(result.ok).toBe(true);
  });

  it('defines 4 sequential Checkpoints and 1-2 shortcut Anchors across 5 segments', () => {
    expect(V1_SKYLINE_COURSE.id).toBe('v1-skyline');
    expect(V1_SKYLINE_COURSE.abyssY).toBe(-40);
    expect(V1_SKYLINE_COURSE.checkpoints.map((cp) => cp.index)).toEqual([1, 2, 3, 4]);

    const shortcutAnchors = V1_SKYLINE_COURSE.anchors.filter((a) => a.isShortcut);
    expect(shortcutAnchors.length).toBeGreaterThanOrEqual(1);
    expect(shortcutAnchors.length).toBeLessThanOrEqual(2);
  });
});
