/**
 * PROTOTYPE (#6): Tunable physics, grapple, and camera feel parameters.
 * Initialized to the baseline targets from Wayfinder #3 and #5.
 */

export interface FeelParams {
  // Core movement & gravity
  gravity: number;
  baseRunSpeed: number;
  groundAccel: number;
  groundFriction: number;
  jumpVelocity: number;
  coyoteMs: number;
  jumpBufferMs: number;
  landingGraceMs: number;

  // Air-Strafe & speed model
  airStrafeAccel: number;
  airStrafeMaxSpeed: number;
  airDragQuad: number;

  // Grapple / Tether / Swing
  grappleRange: number;
  grappleConeDeg: number;
  lowAttachShorten: number;
  swingPumpAccel: number;
  releaseBoostUp: number;
  releaseBoostFwd: number;

  // Slide
  slideFloorDecel: number;
  slideSlopeAccel: number;
  slideMinSpeed: number;

  // Camera & readability cues
  baseFov: number;
  fovWarpMax: number;
  bankRollMaxDeg: number;
  speedlinesThreshold: number;
  mouseSensitivity: number;
}

export const BASELINE_PARAMS: FeelParams = {
  gravity: 25.0,
  baseRunSpeed: 15.0,
  groundAccel: 115.0,
  groundFriction: 10.5,
  jumpVelocity: 11.2,
  coyoteMs: 120,
  jumpBufferMs: 120,
  landingGraceMs: 150,

  airStrafeAccel: 34.0,
  airStrafeMaxSpeed: 22.0,
  airDragQuad: 0.0042,

  grappleRange: 60.0,
  grappleConeDeg: 14.0,
  lowAttachShorten: 1.8,
  swingPumpAccel: 17.0,
  releaseBoostUp: 9.0,
  releaseBoostFwd: 6.5,

  slideFloorDecel: 2.2,
  slideSlopeAccel: 30.0,
  slideMinSpeed: 15.0,

  baseFov: 90,
  fovWarpMax: 20,
  bankRollMaxDeg: 5.5,
  speedlinesThreshold: 22,
  mouseSensitivity: 0.002,
};

export const PRESETS: Record<string, Partial<FeelParams>> = {
  baseline: { ...BASELINE_PARAMS },
  snappy: {
    gravity: 30.0,
    jumpVelocity: 12.2,
    airStrafeAccel: 44.0,
    swingPumpAccel: 22.0,
    releaseBoostUp: 10.5,
    releaseBoostFwd: 8.0,
    airDragQuad: 0.0035,
  },
  floaty: {
    gravity: 19.5,
    jumpVelocity: 10.0,
    airStrafeAccel: 20.0,
    airStrafeMaxSpeed: 18.0,
    swingPumpAccel: 10.5,
    releaseBoostUp: 5.5,
    releaseBoostFwd: 3.5,
    airDragQuad: 0.0028,
  },
};

export interface SliderSpec {
  key: keyof FeelParams;
  label: string;
  min: number;
  max: number;
  step: number;
  unit: string;
}

export const SLIDER_SPECS: SliderSpec[] = [
  { key: 'gravity', label: 'Gravity', min: 12, max: 40, step: 0.5, unit: 'm/s²' },
  { key: 'baseRunSpeed', label: 'Base Run Speed', min: 8, max: 24, step: 0.5, unit: 'm/s' },
  { key: 'jumpVelocity', label: 'Jump Velocity', min: 6, max: 18, step: 0.2, unit: 'm/s' },
  { key: 'airStrafeAccel', label: 'Air-Strafe Accel', min: 10, max: 70, step: 1, unit: 'm/s²' },
  { key: 'airDragQuad', label: 'Quad Air Drag (Soft Cap)', min: 0.001, max: 0.012, step: 0.0005, unit: '' },
  { key: 'grappleRange', label: 'Anchor Range', min: 30, max: 90, step: 2, unit: 'm' },
  { key: 'grappleConeDeg', label: 'Assist Cone Half-Angle', min: 4, max: 26, step: 1, unit: '°' },
  { key: 'lowAttachShorten', label: 'Low-Attach Lift Shorten', min: 0, max: 4, step: 0.2, unit: 'm' },
  { key: 'swingPumpAccel', label: 'Swing Pump / Steer', min: 4, max: 35, step: 1, unit: 'm/s²' },
  { key: 'releaseBoostUp', label: 'Release Boost Up', min: 2, max: 16, step: 0.5, unit: 'm/s' },
  { key: 'releaseBoostFwd', label: 'Release Boost Fwd', min: 0, max: 14, step: 0.5, unit: 'm/s' },
  { key: 'landingGraceMs', label: 'Landing Speed Grace', min: 0, max: 350, step: 10, unit: 'ms' },
  { key: 'slideSlopeAccel', label: 'Slide Slope Accel', min: 10, max: 50, step: 1, unit: 'm/s²' },
  { key: 'baseFov', label: 'Base FOV', min: 75, max: 110, step: 1, unit: '°' },
  { key: 'fovWarpMax', label: 'Max FOV Warp', min: 0, max: 30, step: 1, unit: '°' },
  { key: 'bankRollMaxDeg', label: 'Max Bank Roll', min: 0, max: 12, step: 0.5, unit: '°' },
  { key: 'mouseSensitivity', label: 'Mouse Sensitivity', min: 0.0006, max: 0.005, step: 0.0002, unit: '' },
];
