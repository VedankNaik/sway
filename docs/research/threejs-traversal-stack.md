# Three.js Rendering, Pointer Lock, and Custom Traversal Collision Stack

Research notes for [`VedankNaik/sway`](https://github.com/VedankNaik/sway) (`wayfinder:research`, [Issue #2](https://github.com/VedankNaik/sway/issues/2)), evaluating the client-side 60–120 FPS stack for a desktop browser first-person grapple-swinging game built with TypeScript, Vite, and Three.js.

---

## Summary Recommendations

| Area | Recommended Choice | Key Rationale |
| :--- | :--- | :--- |
| **Scene & Render Loop** | **Vanilla Three.js** (`WebGLRenderer` + imperative `rAF` loop) | Zero React reconciler overhead, smaller bundle (~185.7 kB gzipped for `three` alone vs adding ~57.7 kB+ gzipped for `@react-three/fiber` + React), direct ownership of fixed-timestep physics and camera updates. |
| **Post-Processing / Glow** | **Emissive + `AdditiveBlending` by default; optional `pmndrs/postprocessing` (`BloomEffect` + `mipmapBlur: true`)** | Direct forward rendering with hardware MSAA has the lowest frame-time variance for 120 FPS targets. If full-screen neon bloom is enabled, `pmndrs/postprocessing` merges passes on a single full-screen triangle and avoids `UnrealBloomPass`'s 13-pass separable Gaussian chain. |
| **Spatial Collision & Raycasts** | **`three-mesh-bvh`** (`StaticGeometryGenerator` + `SAH` BVH + `shapecast` capsule + `firstHitOnly` raycasts) | Handles arbitrary skyline triangle geometry (ramps, slanted roofs, bevels, glTF props) at ~28.9 kB gzipped, with fast `firstHitOnly` grapple raycasts and proven capsule collision via `ExtendedTriangle.closestPointToSegment`. |
| **Input & Timestep** | **Pointer Lock with `unadjustedMovement` fallback + first-packet/outlier guard + Gaffer accumulator (`120 Hz` fixed step) + `visibilitychange` reset** | Gracefully falls back on `NotSupportedError`, respects Escape re-lock cooldowns via a Pause UI overlay, drops lock-entry `movementX`/`movementY` spikes, and prevents tab-switch delta spikes / spiral of death. |

---

## 1. Scene & Post-Processing

### 1.1 Vanilla Three.js vs `@react-three/fiber` (`R3F`)

For a custom high-frequency fixed-timestep traversal game with a single active skyline course and lightweight HUD:

- **Bundle footprint (Bundlephobia, minified + gzipped)**:
  - [`three@0.187.0`](https://bundlephobia.com/package/three): ~742.3 kB min / **~185.7 kB gzip**.
  - [`@react-three/fiber@9.8.2`](https://bundlephobia.com/package/@react-three/fiber): ~182.9 kB min / **~57.7 kB gzip**, plus [`react@19.3.1`](https://bundlephobia.com/package/react) (~3.1 kB gzip root entry) and `react-dom` / `react-reconciler`.
  - Source: [Bundlephobia `three`](https://bundlephobia.com/package/three), [Bundlephobia `@react-three/fiber`](https://bundlephobia.com/package/@react-three/fiber).
- **Frame-time & loop architecture**:
  - R3F's `<Canvas>` runs a `requestAnimationFrame` loop (`frameloop="always"` by default) calling `useFrame((state, delta) => ...)` callbacks ([R3F `useFrame` docs](https://r3f.docs.pmndrs.org/api/hooks)).
  - R3F's [Performance Pitfalls guide](https://r3f.docs.pmndrs.org/advanced/pitfalls) explicitly warns against calling React `setState` inside `useFrame` (which triggers React reconciliation every frame and destroys frame times) and against allocating objects per frame. High-performance R3F scenes must use **transient updates**—mutating Three.js object refs imperatively inside `useFrame` and bypassing React state completely.
  - Because a first-person grapple game's core loop (input sampling, fixed-timestep integration, BVH collision, tether rendering, camera FOV/roll, speed lines) is 100% imperative per-frame work, wrapping Three.js in R3F adds ~58+ kB gzipped and reconciler indirection without simplifying the physics loop.
- **Complexity trade-off**:
  - Vanilla Three.js gives direct control over [`WebGLRenderer`](https://threejs.org/docs/pages/WebGLRenderer.html), `requestAnimationFrame`, resize handling, and resource `.dispose()`, while a minimal HTML/CSS overlay handles HUD/menus without pulling React into the render loop.

### 1.2 Post-Processing: `EffectComposer` + `UnrealBloomPass` vs `pmndrs/postprocessing` vs Emissive/Additive

| Approach | Render Passes & GPU Cost | Anti-Aliasing & HDR | Bundle Cost |
| :--- | :--- | :--- | :--- |
| **No full-screen bloom** (`WebGLRenderer` forward pass + emissive + `AdditiveBlending` halos/ribbons) | **1 forward pass** directly to the default backbuffer; zero render-target swaps or full-screen blur passes. | Native canvas hardware MSAA (`antialias: true`) directly on backbuffer ([`WebGLRenderer`](https://threejs.org/docs/pages/WebGLRenderer.html)). | **0 kB** extra. |
| **Vanilla Three.js `EffectComposer` + `UnrealBloomPass`** | Separate full-screen quad passes: `RenderPass` + `UnrealBloomPass` + `OutputPass`. In [`UnrealBloomPass.js`](https://github.com/mrdoob/three.js/blob/dev/examples/jsm/postprocessing/UnrealBloomPass.js), `nMips = 5` allocates `renderTargetBright` plus 5 horizontal + 5 vertical `HalfFloatType` targets, running a high-pass filter, 10 separable Gaussian blur passes (`kernelSizeArray = [6, 10, 14, 18, 22]`), a composite pass, and a copy/blend back (~13 full-screen passes in `UnrealBloomPass` alone). | Canvas `antialias` does not apply to offscreen targets; requires WebGL 2 `WebGLRenderTarget` with `samples > 0` (e.g. `samples: 4`) ([`WebGLRenderTarget`](https://threejs.org/docs/pages/WebGLRenderTarget.html), [`EffectComposer`](https://threejs.org/docs/pages/EffectComposer.html)). | Bundled in `three/addons` (only imported passes are bundled by Vite). |
| **`pmndrs/postprocessing`** (`EffectComposer` + `EffectPass` + `BloomEffect({ mipmapBlur: true })`) | `EffectPass` merges compatible effects into a unified uber-shader and renders with a **single full-screen triangle** (eliminating quad-diagonal overdraw) ([`pmndrs/postprocessing` Performance](https://github.com/pmndrs/postprocessing#performance)). `BloomEffect` with `mipmapBlur: true` uses [`MipmapBlurPass`](https://github.com/pmndrs/postprocessing/blob/main/src/passes/MipmapBlurPass.js) (default `levels = 8`), performing hardware-filtered downsample/upsample steps rather than heavy separable Gaussian taps. | Built-in `EffectComposer` configuration supports `{ frameBufferType: HalfFloatType, multisampling: 4 }` for WebGL 2 MSAA + HDR ([`pmndrs/postprocessing` Usage](https://github.com/pmndrs/postprocessing#usage)). | [`postprocessing@6.39.6`](https://bundlephobia.com/package/postprocessing): ~327.0 kB min / ~112.6 kB gzip for the full package (`sideEffects: false`, tree-shaken by Vite when importing only `EffectComposer`, `RenderPass`, `EffectPass`, `BloomEffect`). |

**Takeaway for `sway`**:
- Target **direct forward rendering** (`WebGLRenderer` with `antialias: true`) using high-contrast emissive materials, fog/sky gradients, and [`THREE.AdditiveBlending`](https://threejs.org/docs/pages/Material.html#blending) for tether beams, grapple anchor indicators, and speed cues as the baseline for reliable 120 FPS frame pacing.
- If full-screen cyberpunk bloom is added (as a visual tier or quality setting), use **`pmndrs/postprocessing`** (`BloomEffect` with `mipmapBlur: true`, `HalfFloatType`, and `multisampling: Math.min(4, renderer.capabilities.maxSamples)`) rather than `three/examples/jsm`'s `UnrealBloomPass`.

---

## 2. Spatial Collision & Raycasting (`three-mesh-bvh` vs Analytical AABB/OBB Grid)

### 2.1 `gkjohnson/three-mesh-bvh`

- **Package**: [`three-mesh-bvh@0.10.0`](https://bundlephobia.com/package/three-mesh-bvh) (~95.0 kB min / **~28.9 kB gzip**, `sideEffects: false`, [GitHub](https://github.com/gkjohnson/three-mesh-bvh)).
- **Long-range grapple raycasts**:
  - Patching `Mesh.prototype.raycast = acceleratedRaycast` and setting `raycaster.firstHitOnly = true` causes `THREE.Raycaster` to use `MeshBVH.raycastFirst`, terminating BVH traversal at the closest triangle instead of sorting every hit triangle ([`three-mesh-bvh` README](https://github.com/gkjohnson/three-mesh-bvh#readme)).
- **Fast-moving capsule/sphere collision (`shapecast`)**:
  - `MeshBVH.shapecast` accepts `intersectsBounds` (broad-phase `Box3` / `Sphere` check per BVH node) and `intersectsTriangle` (narrow-phase test on leaf triangles).
  - In the official [`characterMovement.js`](https://github.com/gkjohnson/three-mesh-bvh/blob/master/example/characterMovement.js) example, the player collider is a capsule (`Line3` segment + `radius`). A world-space `Box3` padded by `radius` culls the BVH; leaf triangles call `ExtendedTriangle.closestPointToSegment(tempSegment, triPoint, capsulePoint)` and push `tempSegment` out along the separation normal by `radius - distance`, then project out inward velocity (`playerVelocity.addScaledVector(deltaVector, -deltaVector.dot(playerVelocity))`).
- **Build strategy, memory & lifecycle**:
  - [`StaticGeometryGenerator`](https://github.com/gkjohnson/three-mesh-bvh#readme) merges static scene meshes into a single world-baked `BufferGeometry`, allowing a **single `MeshBVH`** to represent the entire static skyline course.
  - Split strategies in [`Constants.js`](https://github.com/gkjohnson/three-mesh-bvh/blob/master/src/core/Constants.js): `CENTER` (`0`, fastest construction), `AVERAGE` (`1`), and `SAH` (`2`, Surface Area Heuristic—slowest construction, best runtime traversal performance and lowest memory). Nodes are packed at `BYTES_PER_NODE = 32` bytes per node.
  - [`MeshBVH.serialize` / `deserialize`](https://github.com/gkjohnson/three-mesh-bvh/blob/master/src/core/MeshBVH.js) supports building the BVH in a Web Worker if startup hitching occurs, and `geometry.disposeBoundsTree()` frees internal typed arrays on teardown.
  - **Precision caveat**: Per the [README](https://github.com/gkjohnson/three-mesh-bvh#readme), very large or far-off-center geometries can suffer float32 bounding inaccuracies; keep the course centered near the world origin.

### 2.2 Analytical AABB / OBB Spatial Grid

- Built directly with Three.js [`Box3`](https://threejs.org/docs/pages/Box3.html), [`Ray.intersectBox`](https://threejs.org/docs/pages/Ray.html), and [`OBB`](https://threejs.org/docs/pages/OBB.html) (`three/addons/math/OBB.js`) inside a 2D/3D spatial hash grid.
- **Strengths**: Zero extra dependencies, zero BVH build time, trivial analytical distance/ray slab math, and deterministic box normals if the entire world consists solely of boxes.
- **Limitations for `sway`**:
  - Breaks down as soon as the skyline includes non-box geometry (sloped launch ramps, chamfered rooftop edges, diagonal trusses, curved pipes, or glTF buildings/props)—forcing either manual proxy-box decomposition or inconsistent visual/collision silhouettes.
  - Analytical grids still require **substepping** at high grapple speeds (`speed * dt > capsuleRadius`) to prevent tunneling through thin roofs/ledges.

### 2.3 Comparison & Recommendation

| Criterion | `three-mesh-bvh` | Analytical AABB/OBB Spatial Grid |
| :--- | :--- | :--- |
| **Geometry Support** | Arbitrary triangle meshes (boxes, slopes, bevels, glTF props) | Axis-aligned or oriented boxes only |
| **Raycasts (`100m+` grapple)** | `O(log N)` BVH traversal with `firstHitOnly = true` | `O(cells)` DDA/grid traversal with slab `intersectBox` |
| **Capsule Collision** | Exact triangle-segment distance via `shapecast` + `closestPointToSegment` | Analytical capsule-to-box closest point; no native triangles |
| **Tunneling Mitigation** | Substepped physics (`displacement <= 0.5 * radius`, e.g. `characterMovement.js` `physicsSteps`) | Same substepping requirement |
| **Complexity & Weight** | ~28.9 kB gzip; requires `StaticGeometryGenerator` + `computeBoundsTree({ strategy: SAH })` | 0 kB external; custom grid + capsule-OBB math + proxy authoring |

**Recommendation**: Use **`three-mesh-bvh`** with `StaticGeometryGenerator` and `SAH` built once on course load for both capsule collision and long-range grapple raycasts, paired with physics substepping when `speed * dt` exceeds half the capsule radius. Keep grapple anchor snapping (e.g., reticle cone magnetism toward explicit grappleable ledges/points) as a lightweight spatial query over registered anchor points or tagged BVH meshes.

---

## 3. Pointer Lock & Fixed Timestep in Browsers

### 3.1 Pointer Lock API Edge Cases

- **`unadjustedMovement` (`PointerLockOptions`)**:
  - `element.requestPointerLock({ unadjustedMovement: true })` requests raw mouse deltas (`movementX`, `movementY`) without OS mouse acceleration ([W3C Pointer Lock 2.0](https://w3c.github.io/pointerlock/), [MDN `Element.requestPointerLock()`](https://developer.mozilla.org/en-US/docs/Web/API/Element/requestPointerLock)).
  - **Browser & OS support**: Supported in Chromium 88+ (Windows, macOS, ChromeOS; often unsupported on Linux depending on compositor) and Firefox 152+ on supported platforms; unsupported platforms/browsers reject the returned `Promise` with `NotSupportedError` (`DOMException`) and dispatch `pointerlockerror` ([MDN `requestPointerLock`](https://developer.mozilla.org/en-US/docs/Web/API/Element/requestPointerLock), [W3C Pointer Lock 2.0](https://w3c.github.io/pointerlock/)).
  - **Required pattern**: `await element.requestPointerLock({ unadjustedMovement: true })`, catch `NotSupportedError`, and immediately fall back to `element.requestPointerLock()`.
- **`Escape` key cooldown & anti-trap lockout**:
  - Per the [W3C Pointer Lock 2.0 spec](https://w3c.github.io/pointerlock/), `Escape` is the guaranteed default unlock gesture, and user agents suppress immediate or repeated re-lock attempts after user-initiated escapes (`SecurityError` / `pointerlockerror`) to prevent sites from trapping the cursor ([MDN Pointer Lock API](https://developer.mozilla.org/en-US/docs/Web/API/Pointer_Lock_API)).
  - Chromium and Safari enforce a brief (~1–2 s) security cooldown after an `Escape` exit and always require transient user activation (e.g. a real click) to re-lock.
  - **Required pattern**: Never call `requestPointerLock()` inside a `pointerlockchange` unlock handler. When `document.pointerLockElement` becomes `null`, pause the simulation and show a "Paused — Click to resume" overlay so the player's next click provides a clean user gesture after any cooldown.
- **Iframes, focus, and `WrongDocumentError` / `SecurityError`**:
  - Embedded iframes with a `sandbox` attribute must include `allow-pointer-lock` (`sandbox="allow-scripts allow-pointer-lock"`), otherwise `requestPointerLock()` fails (`WrongDocumentError` / `SecurityError`) ([W3C Pointer Lock 2.0](https://w3c.github.io/pointerlock/)).
  - The target element must belong to an active, focused document (`WrongDocumentError` otherwise).
  - In Safari, calling `requestFullscreen()` and `requestPointerLock()` in the same synchronous tick can fail; if fullscreen is supported, wait for `fullscreenchange` before locking.
- **`movementX` / `movementY` spikes**:
  - Browsers can emit a large single-event `movementX`/`movementY` spike on the first `mousemove` after acquiring pointer lock (or across DPI/focus transitions).
  - **Required pattern**: Set a `justLocked = true` flag inside `pointerlockchange` when lock is acquired and discard the very first `mousemove` delta; additionally reject or clamp anomalous per-event deltas (e.g. `Math.abs(dx) > 500 || Math.abs(dy) > 500`).

### 3.2 Decoupling Fixed Physics Timestep from `requestAnimationFrame` Delta Spikes

Following Glenn Fiedler's [Fix Your Timestep!](https://gafferongames.com/post/fix_your_timestep/) blueprint adapted for browser `requestAnimationFrame`:

1. **Use `rAF`'s `DOMHighResTimeStamp` consistently**:
   - [`requestAnimationFrame`](https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame) passes a high-resolution `performance.now()` timestamp (`nowMs`) to the callback. Compute `frameTime = (nowMs - prevMs) / 1000`.
2. **Clamp `frameTime` to prevent the spiral of death**:
   - If the main thread hitches (GC, shader compile, tab switch), `frameTime` spikes. Running dozens of physics steps to catch up makes the next frame even slower (the **spiral of death**).
   - Clamp `frameTime = Math.min(frameTime, MAX_FRAME_TIME)` (Fiedler uses `0.25` s; for fast grapple traversal, `0.05`–`0.1` s—at most 6–12 steps at 120 Hz—prevents huge catch-up bursts).
3. **Fixed accumulator + state interpolation (`alpha`)**:
   - Use a fixed simulation step (e.g. `FIXED_DT = 1 / 120` s = `8.333 ms` for responsive air-control, pendulum tension, and reduced per-step displacement).
   - Store `previousState` and `currentState` (player position, camera eye offset / orientation):
     ```ts
     accumulator += frameTime;
     while (accumulator >= FIXED_DT) {
       previousState.copy(currentState);
       stepPhysics(currentState, FIXED_DT);
       accumulator -= FIXED_DT;
     }
     const alpha = accumulator / FIXED_DT;
     renderPos.lerpVectors(previousState.position, currentState.position, alpha);
     ```
   - Interpolating by `alpha` prevents discrete 60/120 Hz physics judder on 144 Hz / 240 Hz monitors ([Fix Your Timestep!](https://gafferongames.com/post/fix_your_timestep/)).
   - Note: Keep camera look rotation (`yaw`, `pitch`) updated smoothly for the render frame (or sampled cleanly without aliasing) so mouse look feels zero-latency at the display refresh rate.
4. **Tab backgrounding & Page Visibility API**:
   - Browsers pause or throttle `requestAnimationFrame` in background tabs and hidden iframes ([MDN `requestAnimationFrame`](https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame)).
   - Subscribe to `document.visibilitychange` ([MDN Page Visibility API](https://developer.mozilla.org/en-US/docs/Web/API/Page_Visibility_API)): when `document.hidden` becomes `true`, pause the run and clear held movement keys; on resume, reset `prevMs = performance.now()` and `accumulator = 0` so no huge delta is fed into the accumulator.

---

## Primary Sources

- **Three.js**:
  - [`WebGLRenderer`](https://threejs.org/docs/pages/WebGLRenderer.html)
  - [`EffectComposer`](https://threejs.org/docs/pages/EffectComposer.html) & [`EffectComposer.js`](https://github.com/mrdoob/three.js/blob/dev/examples/jsm/postprocessing/EffectComposer.js)
  - [`UnrealBloomPass`](https://threejs.org/docs/pages/UnrealBloomPass.html) & [`UnrealBloomPass.js`](https://github.com/mrdoob/three.js/blob/dev/examples/jsm/postprocessing/UnrealBloomPass.js)
  - [`WebGLRenderTarget`](https://threejs.org/docs/pages/WebGLRenderTarget.html)
  - [`Box3`](https://threejs.org/docs/pages/Box3.html), [`Ray`](https://threejs.org/docs/pages/Ray.html), [`OBB`](https://threejs.org/docs/pages/OBB.html)
- **pmndrs/postprocessing**:
  - [Repository & Performance / Usage Docs](https://github.com/pmndrs/postprocessing)
  - [`MipmapBlurPass.js`](https://github.com/pmndrs/postprocessing/blob/main/src/passes/MipmapBlurPass.js)
- **React Three Fiber**:
  - [Hooks (`useFrame`)](https://r3f.docs.pmndrs.org/api/hooks)
  - [Performance Pitfalls](https://r3f.docs.pmndrs.org/advanced/pitfalls)
- **three-mesh-bvh**:
  - [Repository & README](https://github.com/gkjohnson/three-mesh-bvh)
  - [`characterMovement.js` Example](https://github.com/gkjohnson/three-mesh-bvh/blob/master/example/characterMovement.js)
  - [`MeshBVH.js`](https://github.com/gkjohnson/three-mesh-bvh/blob/master/src/core/MeshBVH.js) & [`Constants.js`](https://github.com/gkjohnson/three-mesh-bvh/blob/master/src/core/Constants.js)
- **Browser APIs & Timestep**:
  - [W3C Pointer Lock 2.0 Specification](https://w3c.github.io/pointerlock/)
  - [MDN `Element.requestPointerLock()`](https://developer.mozilla.org/en-US/docs/Web/API/Element/requestPointerLock)
  - [MDN Pointer Lock API](https://developer.mozilla.org/en-US/docs/Web/API/Pointer_Lock_API)
  - [MDN `Window.requestAnimationFrame()`](https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame)
  - [MDN Page Visibility API](https://developer.mozilla.org/en-US/docs/Web/API/Page_Visibility_API)
  - [Gaffer on Games — Fix Your Timestep!](https://gafferongames.com/post/fix_your_timestep/)
- **Package Sizes**:
  - [Bundlephobia: `three`](https://bundlephobia.com/package/three), [`postprocessing`](https://bundlephobia.com/package/postprocessing), [`three-mesh-bvh`](https://bundlephobia.com/package/three-mesh-bvh), [`@react-three/fiber`](https://bundlephobia.com/package/@react-three/fiber), [`react`](https://bundlephobia.com/package/react)
