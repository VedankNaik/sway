# `sway` v1 Playable Slice Specification

> **Status**: Build-ready specification assembled from [Wayfinder #1](https://github.com/VedankNaik/sway/issues/1) (tickets [#2](https://github.com/VedankNaik/sway/issues/2)–[#12](https://github.com/VedankNaik/sway/issues/12)).  
> **Canonical Vocabulary**: All domain terms follow [`GLOSSARY.md`](../../GLOSSARY.md) (`Anchor`, `Tether`, `Swing`, `Release Boost`, `Slide`, `Air-Strafe`, `Course`, `Run`, `Checkpoint`, `Finish`, `Abyss`, `Personal Best` / `PB`).  
> **Architecture Lock**: [`docs/adr/0001-threejs-rendering-and-traversal-stack.md`](../adr/0001-threejs-rendering-and-traversal-stack.md).

---

## 1. Product Goal & v1 Cut-Line

`sway` v1 is a 100% client-side static TypeScript + Vite desktop browser traversal game: first-person cyberpunk grapple-swinging and rooftop momentum parkour through a checkpointed 5-segment skyline time-trial `Course`.

### Included in v1
- Vanilla Three.js (`WebGL2`) imperative engine with `three-mesh-bvh` triangle collision & LOS raycasting and a clamped `120 Hz` fixed-timestep physics loop.
- Desktop mouse + keyboard controls with hardened Pointer Lock (`unadjustedMovement` with fallback).
- Single authored 5-segment skyline `Course` (`v1-skyline`, `~50–65 s` target `Run`), `4` sequential `Checkpoint`s, `Abyss` fail/respawn, and `Finish` split summary.
- Minimalist dark brutalist cyberpunk visuals, 1-pass MSAA forward + emissive/additive baseline, opt-in `pmndrs/postprocessing` `BloomEffect`, and high-speed camera/reticle cues.
- 4-element in-run HUD, pre-run Title/Controls/`PB` overlay, Pause Settings overlay, `Finish` split table, and versioned `localStorage` persistence (`sway.v1.settings`, `sway.v1.records`).
- 100% procedural Web Audio synthesis with master `DynamicsCompressorNode` limiter.

### Explicitly Out of Scope / Deferred Past v1
- Multiplayer, ghost replays, and online leaderboards (local `PB` only).
- Procedural / endless level generation or multi-`Course` selector UI (`v1-skyline` only).
- glTF model/asset loader pipeline (procedural geometry primitives only).
- Wall-Run / Wall-Kick, Air-Dash, manual `Tether` winch/reel-in, combat, enemies, health/damage, narrative, cutscenes, meta-progression/unlocks.
- Mobile touch, gamepad input, keybind remapping UI.
- ESLint/Prettier enforcement, Playwright browser binary dependency, telemetry/replay recording.

---

## 2. Toolchain & Dependencies

- **Package manager**: `pnpm` (v12+)
- **Runtime dependencies**:
  - `three` + `@types/three` (WebGL2 rendering, zero WASM)
  - `three-mesh-bvh` (`StaticGeometryGenerator`, `SAH` `MeshBVH`, `firstHitOnly` raycast, `shapecast` capsule collision)
  - `postprocessing` (opt-in `BloomEffect` + `mipmapBlur: true` + `HalfFloatType`)
- **Dev dependencies**:
  - `typescript` (`strict: true`, `noEmit: true` typecheck)
  - `vite` (ESM dev & static bundle)
  - `vitest` (headless pure-TS unit & `Course` invariant suite)
- **Throwaway reference branches** (do **not** merge into `main`; start `src/` cleanly on `main`):
  - `research/threejs-traversal-stack`
  - `research/threejs-vs-playcanvas-vs-babylon`
  - `prototype/grapple-feel` (reference for `src/prototype/params.ts` tuned values and `MeshBVH` capsule `shapecast` pattern)

---

## 3. Target `src/` Module Architecture

Core simulation, `Course` validation, `Run` state, and storage modules MUST remain free of DOM/WebGL imports so they execute headlessly in Node/Vitest.

```text
src/
├── main.ts                 # Bootstrap, DOM overlay wiring, AudioEngine unlock, Pointer Lock lifecycle, 120 Hz Gaffer rAF loop + alpha interpolation
├── config/
│   └── params.ts           # Locked Floaty/Long-Arc physics & camera constants + settings bounds
├── physics/
│   ├── types.ts            # PlayerState, InputFrame, AnchorTarget, SwingState
│   ├── bvh.ts              # StaticGeometryGenerator + SAH MeshBVH build/dispose, capsule shapecast, firstHitOnly LOS
│   └── movement.ts         # Pure-TS 120 Hz step solver (Run, Jump, Slide, Air-Strafe, Anchor cone assist, Tether constraint, Release Boost)
├── course/
│   ├── types.ts            # CourseDefinition, PlatformBox, SlideRamp, ObstacleBox, SkylineTower, AnchorDef, CheckpointDef, FinishDef
│   ├── builder.ts          # Procedural geometry builders & MeshBVH compilation input
│   ├── v1-skyline.ts       # Authored 5-segment v1 CourseDefinition ('v1-skyline')
│   └── validate.ts         # Pure-TS Course invariant validator
├── run/
│   └── state.ts            # Pure-TS Run state machine (first-input start, sequential Checkpoint splits, Abyss 0 m/s respawn, Finish, Pause)
├── render/
│   ├── scene.ts            # WebGL2 1-pass MSAA forward + FogExp2 + Abyss haze + emissive/additive meshes + optional postprocessing Bloom
│   ├── cues.ts             # 3-state Anchor visuals, slack/taut Tether beam, attach ripple, dry-fire feedback
│   ├── camera.ts           # Dynamic FOV warp, lateral bank roll, landing/Slide spring-damped eye-height dip
│   └── speedlines.ts       # Peripheral radial speedlines overlay/shader above threshold speed
├── hud/
│   └── overlay.ts          # Title/Controls/PB overlay, 4-element in-run HUD, Pause + Settings overlay, Finish split table
├── audio/
│   └── engine.ts           # Procedural Web Audio synthesizer, DynamicsCompressorNode limiter, ambient drone, pause/restart lifecycle
└── storage/
    └── persistence.ts      # Versioned sway.v1.settings & sway.v1.records localStorage read/write with try/catch fallback
```

---

## 4. Engine Loop, Pointer Lock & Input Hardening

### 4.1 Fixed-Timestep Simulation (`120 Hz`)
- Fixed physics step `FIXED_DT = 1 / 120` s (`8.333 ms`).
- Clamp incoming `rAF` frame delta (e.g., `<= 0.1 s` / max sub-accumulator cap) to prevent spiral-of-death stalls.
- Physics substeps inside `bvh.ts` enforce per-substep displacement `<= 0.5 * capsuleRadius` to eliminate high-speed tunneling at `35–45+ m/s`.
- Interpolate rendered player camera position/orientation using accumulator `alpha = accumulator / FIXED_DT` between `prevState` and `currState`.
- On `document.visibilitychange` (hidden → visible), reset `lastTimestamp` and zero the accumulator; when paused or unfocused, freeze physics and the `Run` timer.

### 4.2 Pointer Lock & Control Bindings
- Request `canvas.requestPointerLock({ unadjustedMovement: true })` inside `try/catch`; fall back to `canvas.requestPointerLock()` on `NotSupportedError` or unsupported browsers.
- Drop the first `mousemove` delta immediately after Pointer Lock acquisition and clamp outlier `movementX`/`movementY` spikes.
- Never attempt automatic re-lock on `Escape` or Pointer Lock loss; transition immediately to the Pause overlay (`Resume` / `Restart Run (R)`).
- **Resume click safety (`consumeNextClick`)**: Clicking `Play`, `Resume`, `Run Again`, or the canvas to re-acquire Pointer Lock MUST consume that click so it never fires a `Tether` or triggers dry-fire.
- **Pause mid-`Swing`**: Simulation freezes in place on pause; on resume, re-sample live mouse button state on the first active tick so releasing `LMB` while paused detaches cleanly at the frozen velocity.

| Action | Binding | Notes |
| :--- | :--- | :--- |
| Move / `Air-Strafe` | `W A S D` | Camera-relative horizontal & aerial steering |
| Jump / `Release Boost` | `Space` | Ground/coyote/buffer jump; detaches + boosts when in `Swing` |
| Grapple (`Tether`) | `LMB` (hold) | Hold-to-`Swing`; release detaches with exit velocity (`RMB` unbound) |
| `Slide` | `Left Shift` or `C` | Air-buffered; `Left Ctrl` intentionally avoided (browser shortcut hazards) |
| Quick-Restart `Run` | `R` | Resets full `Run` to start pad at `0:00.00` |
| Pause / Release Lock | `Esc` | Also triggers on unexpected `pointerlockchange` unlock or `blur` |

---

## 5. Movement, Grapple Physics & Tuned Constants

### 5.1 Locked Feel Profile (`Floaty / Long Arc`, dialed back for momentum control)
All values originate from `Floaty / Long Arc` playtesting on `prototype/grapple-feel` (`src/prototype/params.ts`) and [Wayfinder #3](https://github.com/VedankNaik/sway/issues/3) / [#6](https://github.com/VedankNaik/sway/issues/6):

| Parameter | Value | Unit | Notes |
| :--- | :--- | :--- | :--- |
| `gravity` | `19.5` | `m/s²` | Tuned for sweeping pendulum hang-time |
| `baseRunSpeed` | `15.0` | `m/s` | Base rooftop sprint speed |
| `groundAccel` | `115.0` | `m/s²` | Snappy ground acceleration |
| `groundFriction` | `10.5` | `1/s` | Applied after `landingGraceMs` expires |
| `jumpVelocity` | `10.0` | `m/s` | Vertical jump impulse |
| `coyoteMs` | `120` | `ms` | Post-ledge jump grace |
| `jumpBufferMs` | `120` | `ms` | Pre-landing buffered jump |
| `landingGraceMs` | `150` | `ms` | Preserves incoming horizontal momentum on touchdown |
| `airStrafeAccel` | `20.0` | `m/s²` | Camera-relative directional air acceleration |
| `airStrafeMaxSpeed` | `18.0` | `m/s` | Air-strafe add cap |
| `airDragQuad` | `0.0028` | `1/m` | Gentle quadratic drag soft-capping `Swing` cruise `~35–45 m/s` |
| `grappleRange` | `60.0` | `m` | Max `Anchor` lock distance |
| `grappleConeDeg` | `14.0` | `deg` | Reticle assist cone half-angle |
| `lowAttachShorten` | `1.8` | `m` | Automatic `Tether` shorten when attaching low/grounded |
| `swingPumpAccel` | `10.5` | `m/s²` | Gentle tangential pump/carve acceleration during `Swing` |
| `releaseBoostUp` | `5.5` | `m/s` | Vertical impulse on `Space` `Release Boost` |
| `releaseBoostFwd` | `3.5` | `m/s` | Forward impulse on `Space` `Release Boost` |
| `slideFloorDecel` | `2.2` | `m/s²` | Low flat decay preserving incoming momentum |
| `slideSlopeAccel` | `30.0` | `m/s²` | Downhill slope acceleration on `SlideRamp`s |
| `slideMinSpeed` | `15.0` | `m/s` | Minimum sustained `Slide` floor speed |

### 5.2 Grapple Targeting & `Tether` Rules
- **Designated `Anchor`s only**: No free-surface or arbitrary building grappling.
- **Target selection**: Among all `Anchor`s within `grappleRange` (`60.0 m`) and `grappleConeDeg` (`14.0°` half-angle from crosshair), verify unobstructed camera LOS via `MeshBVH` `firstHitOnly` raycast against static geometry. Select the visible `Anchor` with the smallest angle to crosshair center; break equal-angle ties by shortest distance.
- **Taut-or-slack inextensible `Tether`**:
  - On attach, lock `tetherLength = max(minLen, dist(player, anchor) - lowShorten)` where `lowShorten` (`1.8 m`) applies when grounded/low to lift off rooftops cleanly.
  - Once attached, **ignore mid-swing geometry occlusion** (no snapping or corner-wrapping).
  - While `dist > tetherLength` and outward radial velocity `v · r̂ > 0`, project position onto the sphere `tetherLength` and strip outward radial velocity (`v -= (v · r̂) r̂`), converting radial momentum cleanly into tangential `Swing` speed.
  - When `dist < tetherLength` or moving inward, the `Tether` is **slack** (no constraint force).
- **Detach**: Releasing `LMB` detaches immediately with exact current velocity; pressing `Space` during `Swing` triggers `Release Boost` (`+releaseBoostUp` vertical + `+releaseBoostFwd` camera-forward) and detaches immediately.

### 5.3 Supporting Parkour (`Slide` & `Air-Strafe`)
- **`Slide`**: Holding `Left Shift` or `C` on ground or air-buffered prior to landing enters `Slide`, bypassing normal ground friction (using `slideFloorDecel` on flats, `slideSlopeAccel` down `SlideRamp`s), preserving high `Swing` landing speeds, and supporting full-speed **Slide-Jump** (`Space`).
- **`Air-Strafe`**: Camera-relative directional steering (`W A S D` projected onto view horizontal frame) while airborne or swinging—no Quake perpendicular mouse-flick required.

---

## 6. `Run`, `Checkpoint`, `Finish` & `Abyss` Rules

- **Pre-`Run` start pad**: On load or `R` restart, player spawns stationary (`0 m/s`) at the start pad with Pointer Lock active (after initial `Play` click) and free mouse look; HUD timer reads `0:00.00`.
- **First-input timer start**: `Run` clock starts on the first traversal input (`WASD`, `Space`, `LMB`, `Shift`/`C`), with no `3-2-1` countdown.
- **Surface safety**: All `PlatformBox`es, `SlideRamp`s, and `ObstacleBox` tops are safe traversal surfaces (no rooftop hazards).
- **Sequential `Checkpoint`s**: `4` `Checkpoint` gates (`1 → 2 → 3 → 4 → Finish`) activate automatically upon entering their gate volume (including mid-air/mid-`Swing`) in **strict sequential order**. Skipping a `Checkpoint` blocks `Finish` activation. Each activation records cumulative split time and triggers a `~1.8 s` `+/-` toast vs. `PB` splits.
- **`Abyss` fail/respawn**: Falling to `y <= course.abyssY` (`-40 m`) is the **sole** fail trigger in v1. Triggers instant respawn at the last cleared `Checkpoint` `spawnPos` (`0 m/s`, grounded, oriented at `spawnYawDeg` toward the next segment, active `Tether` cleared, zero movement lockout). Prior `Checkpoint` splits remain intact and the `Run` timer continues ticking.
- **`Finish`**: Crossing the `Finish` gate after all `4` `Checkpoint`s stops the `Run` timer, compares/saves `Personal Best` (`PB`) and cumulative splits to `sway.v1.records`, releases Pointer Lock, and displays the `Finish` overlay.

---

## 7. v1 `Course` Specification (`v1-skyline`)

### 7.1 `CourseDefinition` & Geometry Primitives
- **Collidable primitives** (baked into `SAH` `MeshBVH` via `StaticGeometryGenerator`, each supporting `yawDeg`):
  - `PlatformBox`: walkable rooftop with automatic cool ice-white (`#CFEFFF`) perimeter trim.
  - `SlideRamp`: sloped box with automatic cyan (`#38BDF8`) directional chevron strips.
  - `ObstacleBox`: solid structural pillar or overhead beam without rooftop trim (blocks capsule movement and `Anchor` attach LOS).
- **Gameplay markers**:
  - `AnchorDef`: `{ id, position, isShortcut?: boolean }`
  - `CheckpointDef`: `{ index, gateCenter, gateSize, gateYawDeg, spawnPos, spawnYawDeg }`
  - `FinishDef`: `{ gateCenter, gateSize, gateYawDeg, padBox }`
  - `abyssY`: `-40`
- **Visual-only**: `SkylineTower` silhouettes placed outside the playable corridor and excluded from `MeshBVH`.

### 7.2 Spatial Envelope & 5-Segment Beat Sheet
- **World bounds**: Dogleg / S-curve skyline route within `±500 m` of `(0, 0, 0)` (float32 BVH precision), playable surfaces within `y = -10 m` to `+45 m` above `abyssY = -40 m`.
- **Spacing rules**:
  - Single-`Swing` gaps: `70–100 m` horizontal span, `Anchor` elevated `+18–26 m` above the receiving rooftop so pendulum arcs crest cleanly above target decks.
  - Chained canyon spans: `130–200 m` with `Anchor`s staggered every `55–75 m` horizontally and `±15–25 m` laterally.
  - Main landing decks: `24–36 m` wide/deep.
  - Respawn reachability: Every `Checkpoint` pad exit edge sits `<= 55 m` with clear LOS to the next segment's first `Anchor`.
- **Target `Run` pacing**: `~50–65 s` clean `Run` across 5 segments (`~10–13 s` each), plus **1–2 optional off-centerline shortcut `Anchor`s** for `PB` optimization:
  1. **Opening Drop & First `Swing`** (`Start → CP 1`, `~10–12 s`): High start (`y ≈ +32 m`) → `~20°` downward `SlideRamp` → `75 m` single-`Anchor` `Swing` → `Release Boost` onto `CP 1` (`y ≈ +12 m`).
  2. **Skyline Carve** (`CP 1 → CP 2`, `~11–13 s`): `~75°` sweeping right turn around an occluding hero tower across a `~150 m` canyon with 2 staggered `Anchor`s (`±20 m` lateral) → `CP 2` (`y ≈ +10 m`).
  3. **Low-Profile Speed Deck** (`CP 2 → CP 3`, `~11–13 s`): Fast `Slide` drop (`y = +10 → -6 m`) through a rooftop runway with an overhead beam + low-clearance `Anchor` → `85 m` gap to `CP 3` (`y ≈ -4 m`).
  4. **Deep Canyon S-Curve** (`CP 3 → CP 4`, `~12–14 s`): `~190 m` continuous aerial span with 3 alternating left/right `Anchor`s dipping near the crimson `Abyss` haze → `CP 4` (`y ≈ +6 m`).
  5. **Spire Ascent & `Finish` Vault** (`CP 4 → Finish`, `~10–12 s`): Short `Slide` kicker → ascending 2-`Anchor` `Swing` climb (`Anchor`s up to `y ≈ +38 m`) → `Release Boost` into elevated prismatic `Finish` gate (`y ≈ +28 m`).

### 7.3 Automated `Course` Invariants (`src/course/validate.ts`)
1. All collidable boxes, `Anchor`s, `Checkpoint`s, and `Finish` lie within `±600 m` of `(0, 0, 0)`.
2. Every `Checkpoint` `spawnPos` sits directly above a supporting `PlatformBox` (`<= 0.5 m` clearance).
3. Every `Checkpoint` exit edge (and Start pad exit edge) is `<= 55 m` from the next segment's first `Anchor` with clear static LOS.
4. Every primary landing `Anchor` sits `>= +16 m` above its receiving deck (`anchorY - deckTopY >= 16`).
5. Lowest playable surface satisfies `minPlayableY - abyssY >= 20 m`.

---

## 8. Visual Direction, HUD & Local Persistence

### 8.1 Visual Direction & Camera Cues
- **Render pipeline**: 1-pass hardware-MSAA forward WebGL2 + emissive materials + `THREE.AdditiveBlending` glow halos (default); `pmndrs/postprocessing` `EffectPass` + `BloomEffect({ mipmapBlur: true })` + `HalfFloatType` as opt-in `Bloom` toggle (default `Off`). Zero real-time shadow maps.
- **Atmosphere & Semantic Palette**:
  - Midnight-indigo dusk sky + `FogExp2` exponential depth fog + crimson-magenta (`#E11D48`) `Abyss` horizon haze.
  - Playable rooftops: dark matte brutalist blocks + cool ice-white (`#CFEFFF`) perimeter lip trim + cyan (`#38BDF8`) `SlideRamp` chevrons; background `SkylineTower`s darker and un-trimmed.
  - `Anchor`s (rotating geometric pylon + ring halo): muted slate (out-of-range/occluded), electric cyan (`#00F0FF`, in-range + LOS), vivid amber-orange (`#FF8C00`, locked inside cone).
  - `Checkpoint`s & `Finish`: emerald-mint (`#00F5A0`) active `Checkpoint` arch + vertical sky-beam (future gates ghosted, cleared gates dimmed); `Finish` pure white core + prismatic cyan/violet double ring + towering sky-beam.
- **Tether & Motion Cues**:
  - Off-hand `Tether` beam visibly distinguishes **slack** (dimmer sagged curve when `dist < tetherLength`) vs. **taut** (straight bright beam under tension).
  - Expanding ring ripple on `Anchor` attach; radial speedline + FOV kick on `Release Boost`; subtle reticle micro-pulse on dry-fire (no fake beam).
  - Continuous cues: dynamic FOV warp (up to `+20°` above `baseFov`), camera bank roll into lateral velocity (max `5.5°`, toggleable), peripheral radial speedlines above `22 m/s` (toggleable), and spring-damped eye-height dips on hard landings and `Slide`. **No screen shake or chromatic aberration.**

### 8.2 HUD & Menus
- **Pre-run overlay**: Translucent Title + Controls summary + current `PB` over live 3D start pad skyline. Clicking `Play` or canvas acquires Pointer Lock (`consumeNextClick`) at `0:00.00`.
- **In-run HUD (4 elements only)**:
  1. **Top-center**: Tabular-num `Run` timer (`MM:SS.cc`), `Checkpoint` counter (`CP k/4`), current `PB`, and transient `~1.8 s` split delta toast (`-0.42s` emerald / `+0.31s` crimson).
  2. **Center**: State-coded reticle (idle / amber lock / cyan active `Tether` / crimson dry-fire micro-pulse) + projected diamond lock bracket on locked `Anchor`.
  3. **Bottom-left**: Numeric speedometer (`m/s`) + subtle state pill (`Slide` / `Swing`).
  4. **Bottom-right**: Compact controls strip (`WASD`, `Space`, `LMB`, `Shift/C`, `R`, `Esc`), toggleable via Settings.
- **Pause overlay (`Esc`)**: `Resume`, `Restart Run (R)`, **Input** (`Mouse Sensitivity`, `Invert Y`), **`Visuals & Comfort`** (`Base FOV` `80°–105°`, `Bloom`, `Camera Roll / Bank`, `Speedlines`, `Show Controls Hint`), **Audio** (`Master Volume`, `Ambience Volume`, `Mute Audio`), and two-click inline **`Reset PB`** (`Reset PB` → `Confirm Reset`).
- **`Finish` overlay**: Final `Run` time, `NEW PB!` badge or `+delta`, cumulative per-`Checkpoint` split table (`+/-` vs. `PB`), **`Run Again`** button, and `R` instant reset.

### 8.3 `localStorage` Persistence (`src/storage/persistence.ts`)
All reads/writes wrapped in `try/catch` with schema validation fallback to defaults on missing, corrupt, or blocked storage:

- **`sway.v1.settings`** (`schemaVersion: 1`):
  - `mouseSensitivity`: number (default `0.002`)
  - `invertY`: boolean (default `false`)
  - `baseFov`: number `80–105` (default `90`)
  - `bloom`: boolean (default `false`)
  - `cameraRoll`: boolean (default `true`)
  - `speedlines`: boolean (default `true`)
  - `showControlsHint`: boolean (default `true`)
  - `masterVolume`: number `0–1` (default `0.8`)
  - `ambienceVolume`: number `0–1` (default `0.5`, `0` disables drone voices)
  - `muted`: boolean (default `false`)
- **`sway.v1.records`** (`schemaVersion: 1`):
  - `{ schemaVersion: 1, courses: { 'v1-skyline'?: { bestTimeMs: number, checkpointSplitsMs: number[], updatedAt: string } } }`

---

## 9. Procedural Audio Direction (`src/audio/engine.ts`)

- **Architecture**: 100% procedural Web Audio synthesis (zero external audio files), unlocked/resumed on first user gesture (`Play` click), routed through a master `DynamicsCompressorNode` safety limiter before `AudioDestinationNode`.
- **Ambient bed**: Restrained dark-synth drone fading in after `Play` and subtly brightening upper harmonics at high `Swing` speeds (`ambienceVolume === 0` disables drone voices).
- **Reactive cues** (rhythmic footsteps intentionally omitted):
  - Rate-limited `Anchor` lock-on micro-tick, crisp attach snap, continuous `Tether` tension hum (bright/taut vs. softer slack), dull dry-fire click, `Release Boost` upward burst.
  - Filtered wind rush fading in above `~18 m/s` and opening at `35–45 m/s`, speed-scaled `Slide` friction scrape, vertical-velocity-scaled landing thud.
  - `Checkpoint` split chime (ascending/brighter when ahead of `PB`, neutral otherwise), `Finish` synth chord (extra shimmer on `NEW PB!`), brief `Abyss` respawn cue.
- **Lifecycle**:
  - Pause (`Esc`), Pointer Lock loss, or `Finish`: ramp continuous traversal loops (`Tether`, wind, `Slide`) down to silence over `~50 ms`; smoothly duck ambient drone while keeping UI clicks audible.
  - Quick-Restart (`R`) or `Abyss` respawn: reset continuous loop parameters immediately to `0 m/s` without cutting off the transition/`Abyss` cue.

---

## 10. Implementation Milestones

1. **M1 — Foundation & `Course` Geometry**: Initialize `pnpm` + `vite` + `typescript` (`strict: true`) + `vitest` + `three`/`three-mesh-bvh`/`postprocessing`; implement `CourseDefinition`, procedural builders, `v1-skyline` 5-segment `Course`, `MeshBVH` compilation/disposal, and `validate.ts` Vitest invariant suite.
2. **M2 — Core Traversal & `Run` Loop**: Implement `120 Hz` Gaffer accumulator, hardened Pointer Lock wrapper, pure-TS `movement.ts` (`Swing`, `Tether`, `Release Boost`, `Slide`, `Air-Strafe`, cone assist), `bvh.ts` substepped `shapecast` capsule collision + `firstHitOnly` LOS, and `run/state.ts` (`Checkpoint`s, `Abyss` respawn, `Finish`) + Vitest physics & `Run` suites.
3. **M3 — Visuals, HUD & Persistence**: Implement WebGL2 forward-MSAA + `FogExp2` + `Abyss` haze + emissive/additive course visuals, 3-state `Anchor`s, slack/taut `Tether`, FOV/bank/speedlines/dip cues, optional `BloomEffect`, Title/4-element HUD/Pause/`Finish` overlays, and `sway.v1.*` `localStorage` + persistence Vitest suite.
4. **M4 — Procedural Audio & Acceptance Pass**: Implement `AudioEngine` (`DynamicsCompressorNode`, drone, traversal/`Course` cues, pause/restart lifecycle), tune `v1-skyline` transitions if needed within invariants, and pass full automated + desktop browser acceptance gates.

---

## 11. Verification & Definition of "Done"

### 11.1 Automated Gates (Required)
1. `pnpm typecheck` (`tsc --noEmit` with `strict: true`) passes with zero errors.
2. `pnpm test` (`vitest run`) passes across all 4 pure-TS suites:
   - **Physics & accumulator**: `120 Hz` clamped step determinism, `Tether` taut/slack projection, `Release Boost` detach velocity, `Slide` slope acceleration & `150 ms` landing grace, `Anchor` cone/angle/distance tie-breaking.
   - **`Course` invariants**: `v1-skyline` passes all 5 checks in Section 7.3.
   - **`Run` state machine**: First-input timer start, sequential `Checkpoint` enforcement (skipping blocks `Finish`), `Abyss` respawn at `0 m/s` with running timer, Pause clock freeze.
   - **Storage**: `sway.v1.settings` & `sway.v1.records` defaults, corrupt JSON / missing `localStorage` fallback, `PB` & split updates.
3. `pnpm build` (`vite build`) succeeds cleanly with **zero `.wasm` artifacts** emitted in `dist/`.

### 11.2 Desktop Browser Acceptance Checklist (Required for v1 Sign-Off)
Run against `pnpm preview` on desktop Chromium/Chrome (and/or Firefox):
- [ ] Initial load displays live 3D start pad skyline under Title/Controls/`PB` overlay with **zero console or WebGL errors**.
- [ ] Clicking `Play` acquires Pointer Lock cleanly (`consumeNextClick` prevents accidental `Tether`/dry-fire), starting at `0:00.00` with free mouse look; timer starts only on first traversal input.
- [ ] `Esc` pauses immediately (freezing simulation & timer, ramping audio loops down); clicking `Resume` re-acquires Pointer Lock without firing `Tether`, and releasing `LMB` while paused detaches cleanly on resume.
- [ ] Frame pacing holds `60–120 FPS` smoothly with `Bloom` Off (default) and remains playable with `Bloom` On.
- [ ] All `5` segments of `v1-skyline` are cleanly completable in `~50–65 s` without hitting under-platform `Swing` traps; shortcut `Anchor`s function cleanly.
- [ ] Falling into `Abyss` respawns instantly at the active `Checkpoint` (`0 m/s`, clear LOS to next `Anchor`, timer continues ticking); `R` restarts the full `Run` at `0:00.00`.
- [ ] Crossing `Finish` after `CP 4` stops the clock, displays the split table & `NEW PB!`, and persists `PB` + settings across page reload.
- [ ] Pause `Audio` (`Master Volume`, `Ambience Volume`, `Mute Audio`) and `Visuals & Comfort` toggles (`Base FOV`, `Bloom`, `Camera Roll`, `Speedlines`, `Show Controls Hint`) take effect live and persist across reload.
