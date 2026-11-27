/**
 * Domain types for an authored sway Course, following GLOSSARY.md vocabulary.
 * Pure TypeScript — zero DOM or WebGL dependencies.
 */

export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface OrientedBoxSpec {
  readonly center: Vec3;
  readonly size: Vec3;
  readonly yawDeg?: number;
  readonly pitchDeg?: number;
}

export interface PlatformBox extends OrientedBoxSpec {
  readonly id: string;
}

export interface SlideRamp extends OrientedBoxSpec {
  readonly id: string;
  readonly pitchDeg: number;
}

export interface ObstacleBox extends OrientedBoxSpec {
  readonly id: string;
}

export interface SkylineTower extends OrientedBoxSpec {
  readonly id: string;
}

export interface AnchorDef {
  readonly id: string;
  readonly position: Vec3;
  readonly isShortcut?: boolean;
  /** Segment index (0 = Start->CP1, 1 = CP1->CP2, ..., 4 = CP4->Finish). */
  readonly segmentIndex?: number;
  /** Platform id of the receiving deck for primary landing elevation checks. */
  readonly receivingPlatformId?: string;
}

export interface CheckpointDef {
  readonly index: number;
  readonly gateCenter: Vec3;
  readonly gateSize: Vec3;
  readonly gateYawDeg: number;
  readonly spawnPos: Vec3;
  readonly spawnYawDeg: number;
}

export interface FinishDef {
  readonly gateCenter: Vec3;
  readonly gateSize: Vec3;
  readonly gateYawDeg: number;
  readonly padBox: PlatformBox;
}

export interface StartDef {
  readonly padId: string;
  readonly spawnPos: Vec3;
  readonly spawnYawDeg: number;
}

export interface CourseDefinition {
  readonly id: string;
  readonly name: string;
  readonly abyssY: number;
  readonly start: StartDef;
  readonly platforms: readonly PlatformBox[];
  readonly ramps: readonly SlideRamp[];
  readonly obstacles: readonly ObstacleBox[];
  readonly skylineTowers: readonly SkylineTower[];
  readonly anchors: readonly AnchorDef[];
  readonly checkpoints: readonly CheckpointDef[];
  readonly finish: FinishDef;
}
