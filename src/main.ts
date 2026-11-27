/**
 * sway v1 M1 bootstrap stub.
 * M2/M3 will attach the 120 Hz traversal loop, Pointer Lock, WebGL2 scene, and HUD.
 */
import { buildCourseGeometry } from './course/builder';
import { V1_SKYLINE_COURSE } from './course/v1-skyline';
import { validateCourse } from './course/validate';

const validation = validateCourse(V1_SKYLINE_COURSE);
if (!validation.ok) {
  throw new Error(
    `Invalid Course "${V1_SKYLINE_COURSE.id}": ${validation.violations
      .map((v) => v.message)
      .join('; ')}`
  );
}

const builtCourse = buildCourseGeometry(V1_SKYLINE_COURSE);
const app = document.getElementById('app');
if (app) {
  app.textContent = `sway — ${V1_SKYLINE_COURSE.name} (${V1_SKYLINE_COURSE.anchors.length} anchors, ${V1_SKYLINE_COURSE.checkpoints.length} checkpoints)`;
}

window.addEventListener('beforeunload', () => {
  builtCourse.dispose();
});
