# Three.js vs PlayCanvas vs Babylon.js for `sway` v1

Research notes for [`VedankNaik/sway`](https://github.com/VedankNaik/sway) (`wayfinder:research`, [Issue #7](https://github.com/VedankNaik/sway/issues/7)), comparing **Three.js** (`three`), **PlayCanvas** (`playcanvas`), and **Babylon.js** (`@babylonjs/core`) against primary sources for a 100% client-side TypeScript + Vite, desktop Pointer Lock (60–120 FPS) first-person grapple-swinging and rooftop momentum traversal game with custom pendulum/parkour physics.

---

## Executive Recommendation

**Stay with Three.js (`three` + `@types/three` + `three-mesh-bvh`, with optional `pmndrs/postprocessing`)** for `sway` v1.

| Criterion | Three.js (`0.187.0`) | PlayCanvas (`2.24.3`) | Babylon.js (`9.37.2`) |
| :--- | :--- | :--- | :--- |
| **Root ESM bundle (Bundlephobia)** | **724.9 kB min / 181.3 kB gzip** | 2,766.9 kB min / 713.1 kB gzip | 8,126.9 kB min / 1,810.2 kB gzip |
| **Tree-shaking ergonomics in Vite** | `"sideEffects": ["./src/nodes/**/*"]`; clean ESM + `addons/*` | `"sideEffects": false`, but requires `AppBase` + manual `AppOptions` system/handler lists | 661 `sideEffects` entries; requires deep subpath imports + manual side-effect or `.pure` imports |
| **TypeScript types** | Third-party `@types/three@0.187.0` (MIT) | First-party `build/playcanvas.d.ts` | First-party `index.d.ts` (authored in TS) |
| **120 Hz loop ownership** | Direct `rAF` / `setAnimationLoop` | Must bypass `app.start()` (`app.update(dt)` / `app.render()` + `autoRender = false`) or wrap inside `update` | Direct `engine.runRenderLoop` or custom `rAF` calling `scene.render()` |
| **Triangle raycast & capsule sweep (no heavy physics)** | **`three-mesh-bvh` (~28.2 kB gzip, 0 WASM)** — `SAH` BVH, `firstHitOnly`, `shapecast` capsule | **No built-in mesh BVH without Ammo.js** (only `BoundingBox`/`BoundingSphere.intersectsRay`); built-in raycasts require ~1 MB+ Ammo WASM | `scene.pickWithRay` + `Octree` and legacy `moveWithCollisions` ellipsoid; full capsule/raycast physics uses **`HavokPhysics.wasm` (~2.09 MB)** |
| **60–120 FPS emissive/bloom overhead** | 1-pass MSAA forward + `AdditiveBlending` baseline; optional single-triangle `pmndrs/postprocessing` `mipmapBlur` | `StandardMaterial` emissive/fog; `CameraFrame` `FramePassBloom` requires HDR render target (`RG11B10F`/`RGBA16F`) | `StandardMaterial`/`PBRMaterial` emissive/fog; `GlowLayer` adds blur pass, `DefaultRenderingPipeline` forces offscreen RT |
| **WebGPU readiness** | `three/webgpu` (`WebGPURenderer` + WebGL2 fallback + TSL `BloomNode`) | First-party `DEVICETYPE_WEBGPU` (`WebgpuGraphicsDevice`) + dual GLSL/WGSL `CameraFrame` | Mature `WebGPUEngine` (`initAsync()`) + native WGSL + `DefaultRenderingPipeline`/`GlowLayer` support |
| **Core license** | MIT (`postprocessing`: Zlib) | MIT (Ammo.js addon: zlib) | Apache-2.0 (`@babylonjs/havok`: MIT) |

### Why Three.js wins for `sway` v1
1. **Zero-WASM, triangle-accurate traversal collision**: `three-mesh-bvh` provides `O(log N)` `firstHitOnly` grapple raycasts and exact `shapecast` capsule-vs-triangle collision at ~28.2 kB gzipped with zero WASM payload. PlayCanvas lacks built-in triangle raycasting/collision without Ammo.js, and Babylon's modern capsule/raycast stack (`PhysicsCharacterController` / `PhysicsEngine`) pulls a ~2.09 MB `HavokPhysics.wasm` dependency designed around rigid-body simulation rather than a custom 120 Hz pendulum solver.
2. **Lowest bundle and Vite friction**: `three` starts at ~181.3 kB gzipped before tree-shaking, whereas Babylon's root barrel is ~1.81 MB gzipped with 661 `sideEffects` entries and PlayCanvas requires `AppBase` + manual string-keyed component system registration to avoid pulling its ~713.1 kB gzipped bundle.
3. **Direct frame-pacing & loop control**: Vanilla Three.js has no internal `ComponentSystem` tick or physics-step coupling to work around for a clamped 120 Hz accumulator, and offers the lightest 1-pass MSAA forward rendering baseline (plus `pmndrs/postprocessing` if bloom is enabled).

---

## 1. Code-First TypeScript & Vite Workflow

### 1.1 Three.js (`three@0.187.0`)
- **Pure code-first npm workflow**: No visual or cloud editor exists in core Three.js. All imports come directly from `three`, `three/addons/*` (`./examples/jsm/*`), `three/webgpu`, and `three/tsl` ([`mrdoob/three.js` `package.json`](https://github.com/mrdoob/three.js/blob/dev/package.json)).
- **Bundle & tree-shaking**:
  - Root package size: **724.9 kB min / 181.3 kB gzip** ([Bundlephobia `three@0.187.0`](https://bundlephobia.com/package/three@0.187.0)); unpacked npm size **20,537.6 kB** ([npm registry `three`](https://registry.npmjs.org/three/latest)).
  - `package.json` sets `"sideEffects": ["./src/nodes/**/*"]` ([`mrdoob/three.js` `package.json`](https://github.com/mrdoob/three.js/blob/dev/package.json)), allowing Vite/Rollup to tree-shake unused geometries, loaders, and helpers cleanly.
- **TypeScript types**:
  - `three` does not bundle `.d.ts` files (`types` is unset in `package.json`); types come from DefinitelyTyped [`@types/three@0.187.0`](https://registry.npmjs.org/@types/three/latest) (unpacked 1,901.2 kB, MIT).
  - *Trade-off*: Core WebGL types track releases closely, though bleeding-edge `three/webgpu` and `three/tsl` APIs can occasionally lag or have minor typing gaps compared to first-party TypeScript engines.

### 1.2 PlayCanvas (`playcanvas@2.24.3`)
- **Code-first standalone workflow**: Despite PlayCanvas's cloud Editor fame, the engine itself is distributed as a pure npm ESM package usable standalone in Vite + TypeScript without any cloud editor or account ([PlayCanvas Engine Standalone docs](https://developer.playcanvas.com/user-manual/engine/standalone/)).
- **Bundle & tree-shaking**:
  - Full un-shaken package size: **2,766.9 kB min / 713.1 kB gzip** ([Bundlephobia `playcanvas@2.24.3`](https://bundlephobia.com/package/playcanvas@2.24.3)); unpacked npm size **64,905.2 kB** ([npm registry `playcanvas`](https://registry.npmjs.org/playcanvas/latest)).
  - `package.json` declares `"sideEffects": false` and exports `.`, `./debug`, `./build/*`, `./profiler`, and `./scripts/*` ([`playcanvas/engine` `package.json`](https://github.com/playcanvas/engine/blob/main/package.json)).
  - *Tree-shaking caveat*: Because entities look up components by string at runtime (`entity.addComponent('render')`), static analysis cannot trace them through `Application`. To tree-shake in Vite, you must instantiate **`AppBase`** with **`AppOptions`** and explicitly list `componentSystems` (e.g., `RenderComponentSystem`, `CameraComponentSystem`, `LightComponentSystem`) and `resourceHandlers` (`TextureHandler`, `ContainerHandler`) ([PlayCanvas Engine Standalone docs](https://developer.playcanvas.com/user-manual/engine/standalone/)). Omitting a system causes `addComponent(...)` to fail at runtime.
- **TypeScript types**:
  - Ships first-party declarations at `build/playcanvas.d.ts` ([npm registry `playcanvas`](https://registry.npmjs.org/playcanvas/latest)).

### 1.3 Babylon.js (`@babylonjs/core@9.37.2`)
- **Code-first workflow**: Written natively in TypeScript and built for code-first npm/Vite consumption (`npm create babylonjs` even scaffolds ES6 + TypeScript + Vite projects) ([Babylon.js ES6 Tree Shaking docs](https://doc.babylonjs.com/setup/frameworkPackages/es6Support/)).
- **Bundle & tree-shaking**:
  - Root barrel size: **8,126.9 kB min / 1,810.2 kB gzip** ([Bundlephobia `@babylonjs/core@9.37.2`](https://bundlephobia.com/package/@babylonjs/core@9.37.2)); unpacked npm size **72,351.4 kB** ([npm registry `@babylonjs/core`](https://registry.npmjs.org/@babylonjs/core/latest)).
  - *Tree-shaking caveat*: Importing from `@babylonjs/core` directly pulls the monolithic barrel. `@babylonjs/core/package.json` lists **661 `sideEffects` entries** (covering `**/index.js`, `Shaders/**`, `ShadersWGSL/**`, and prototype registration files) ([`BabylonJS/Babylon.js` `@babylonjs/core/package.json`](https://github.com/BabylonJS/Babylon.js/blob/master/packages/public/%40babylonjs/core/package.json)).
  - To tree-shake effectively in Vite, code must use deep subpath imports (e.g. `@babylonjs/core/Engines/engine`, `@babylonjs/core/scene`) **and** either explicitly import required side-effect modules (like `@babylonjs/core/Materials/standardMaterial` or `@babylonjs/core/Meshes/meshBuilder`) or import `.pure` sub-modules (e.g., `glowLayer.pure`, `defaultRenderingPipeline.pure`) and handle registration manually ([Babylon.js ES6 Tree Shaking docs](https://doc.babylonjs.com/setup/frameworkPackages/es6Support/), [`glowLayer.ts`](https://github.com/BabylonJS/Babylon.js/blob/master/packages/dev/core/src/Layers/glowLayer.ts)).
- **TypeScript types**:
  - First-party `index.d.ts` bundled directly in `@babylonjs/core` and `@babylonjs/loaders` ([npm registry `@babylonjs/core`](https://registry.npmjs.org/@babylonjs/core/latest)).

---

## 2. Physics & Custom Loop Control (120 Hz Kinematic Solver + Collision)

`sway` requires a custom **120 Hz fixed-timestep kinematic/pendulum solver** paired with **100 m+ grapple raycasts** and **fast-moving capsule collision** against arbitrary skyline geometry (boxes, ramps, slanted roofs, bevels, glTF props).

### 2.1 Three.js + `three-mesh-bvh`
- **Frame loop control**:
  - Native `requestAnimationFrame` (or `renderer.setAnimationLoop`) runs user code directly with zero hidden ECS/physics ticks ([`WebGLRenderer` docs](https://threejs.org/docs/pages/WebGLRenderer.html)). A clamped Gaffer accumulator (`FIXED_DT = 1 / 120`) steps the kinematic solver cleanly before `renderer.render(scene, camera)`.
- **Spatial collision & raycasting (`three-mesh-bvh@0.10.0`)**:
  - Bundle cost: **92.8 kB min / 28.2 kB gzip**, `sideEffects: false`, first-party `src/index.d.ts`, MIT license, **zero WASM** ([Bundlephobia `three-mesh-bvh@0.10.0`](https://bundlephobia.com/package/three-mesh-bvh@0.10.0), [npm `three-mesh-bvh`](https://registry.npmjs.org/three-mesh-bvh/latest)).
  - `StaticGeometryGenerator` merges static level meshes into one `BufferGeometry`, and `MeshBVH` builds an `SAH` BVH over all triangles ([`gkjohnson/three-mesh-bvh` README](https://github.com/gkjohnson/three-mesh-bvh)).
  - `acceleratedRaycast` + `raycaster.firstHitOnly = true` stops ray traversal at the closest hit triangle for fast grapple targeting.
  - `MeshBVH.shapecast` + `ExtendedTriangle.closestPointToSegment` resolves capsule-vs-triangle penetration and velocity projection across substeps without tunneling (demonstrated in [`example/characterMovement.js`](https://github.com/gkjohnson/three-mesh-bvh/blob/master/example/characterMovement.js)).

### 2.2 PlayCanvas
- **Frame loop control**:
  - By default, `app.start()` drives `requestAnimationFrame` -> `app.tick()` -> `app.update(dt)` (variable `dt`) -> `app.render()` ([`src/framework/app-base.js`](https://github.com/playcanvas/engine/blob/main/src/framework/app-base.js)).
  - PlayCanvas has no built-in fixed-timestep accumulator in `AppBase`. To own a 120 Hz fixed-step loop, you either omit `app.start()` and call `app.update(FIXED_DT)` and `app.render()` manually from your own `requestAnimationFrame` loop (with `app.autoRender = false`, [`app-base.js`](https://github.com/playcanvas/engine/blob/main/src/framework/app-base.js)), or run your accumulator inside an `app.on('update', ...)` handler.
- **Spatial collision & raycasting**:
  - **Built-in physics raycasting requires Ammo.js**: `RigidBodyComponentSystem#raycastFirst` and `raycastAll` delegate to Ammo's Bullet world (`typeof Ammo !== 'undefined'`); without Ammo loaded, `raycastFirst` warns `"no physics backend is installed, so the ray cannot hit anything"` and returns `null` ([`rigid-body/system.js`](https://github.com/playcanvas/engine/blob/main/src/framework/components/rigid-body/system.js), [PlayCanvas Ray Casting docs](https://developer.playcanvas.com/user-manual/physics/ray-casting/)).
  - `CollisionComponentSystem` (`type: 'mesh'`) constructs Ammo `btBvhTriangleMeshShape` instances dynamically at runtime, requiring manual care for off-heap Ammo/Emscripten memory cleanup ([`collision/system.js`](https://github.com/playcanvas/engine/blob/main/src/framework/components/collision/system.js)).
  - **Without Ammo.js**, PlayCanvas only provides coarse math bounds (`BoundingBox.intersectsRay`, `BoundingSphere`, [`bounding-box.js`](https://github.com/playcanvas/engine/blob/main/src/core/shape/bounding-box.js))—there is **no** built-in triangle-level mesh raycaster or capsule-triangle BVH, forcing `sway` to either pull ~1 MB+ of Ammo.js WASM or build/port a custom BVH.

### 2.3 Babylon.js
- **Frame loop control**:
  - `engine.runRenderLoop(() => { ... scene.render(); })` gives direct access to per-frame execution, or a custom `requestAnimationFrame` loop can invoke `scene.render()` manually.
  - When Babylon's `PhysicsEngine` (v2) is enabled, `scene.render()` invokes `_step(delta)` automatically (with `setTimeStep(1/60)` and `setSubTimeStep()`, [`physicsEngine.ts`](https://github.com/BabylonJS/Babylon.js/blob/master/packages/dev/core/src/Physics/v2/physicsEngine.ts)). For a purely custom 120 Hz solver, disabling `PhysicsEngine` and stepping your own accumulator before `scene.render()` is straightforward.
- **Spatial collision & raycasting**:
  - **Path A — `@babylonjs/havok@1.3.14`**:
    - Adds **`HavokPhysics.wasm` (2,094,563 bytes / ~2.00 MiB / ~2.09 MB)** plus `HavokPhysics_es.js` (67.4 kB) and requires **WASM SIMD** ([jsDelivr `@babylonjs/havok@1.3.14`](https://data.jsdelivr.com/v1/packages/npm/@babylonjs/havok@1.3.14), [Babylon Havok docs](https://doc.babylonjs.com/features/featuresDeepDive/physics/havokPlugin/)).
    - Provides `havokPlugin.raycast(from, to, result)` with reusable `PhysicsRaycastResult` ([`havokPlugin.ts`](https://github.com/BabylonJS/Babylon.js/blob/master/packages/dev/core/src/Physics/v2/Plugins/havokPlugin.ts)) and a dedicated `PhysicsCharacterController` supporting capsule shapes, slopes, and step climbing ([`characterController.ts`](https://github.com/BabylonJS/Babylon.js/blob/master/packages/dev/core/src/Physics/v2/characterController.ts), [Character Controller docs](https://doc.babylonjs.com/features/featuresDeepDive/physics/characterController/)).
    - *Trade-off*: Pulling a ~2.09 MB WASM rigid-body engine primarily for static-world capsule/raycast queries when movement is driven by custom pendulum math adds startup download/compile cost and JS–WASM state synchronization overhead.
  - **Path B — Native Babylon (no Havok)**:
    - `scene.pickWithRay` tests CPU triangle intersections (accelerable with `Octree`, [`scene.ts`](https://github.com/BabylonJS/Babylon.js/blob/master/packages/dev/core/src/scene.ts), [`octree.ts`](https://github.com/BabylonJS/Babylon.js/blob/master/packages/dev/core/src/Culling/Octrees/octree.ts)).
    - `AbstractMesh.moveWithCollisions(velocity)` uses `Collider` for ellipsoid-vs-mesh sliding ([`collider.ts`](https://github.com/BabylonJS/Babylon.js/blob/master/packages/dev/core/src/Collisions/collider.ts), [Camera Collisions docs](https://doc.babylonjs.com/features/featuresDeepDive/cameras/camera_collisions/)). However, it is a legacy ellipsoid-sweep coupled to `AbstractMesh`/`FreeCamera` rather than a stateless capsule-triangle `shapecast` tuned for 120 Hz substepped parkour.

---

## 3. Rendering & Post-Processing Performance (60–120 FPS Neon + WebGL2/WebGPU)

### 3.1 Three.js
- **Baseline (lowest 120 FPS variance)**: `WebGLRenderer({ antialias: true })` renders in a single forward pass directly to the canvas backbuffer with hardware MSAA, `MeshStandardMaterial` / `MeshBasicMaterial` emissive neon edges, `Fog`/`FogExp2`, and `THREE.AdditiveBlending` for tether beams and anchor halos ([`WebGLRenderer` docs](https://threejs.org/docs/pages/WebGLRenderer.html), [`Material` docs](https://threejs.org/docs/pages/Material.html)).
- **Post-processing bloom**: `pmndrs/postprocessing@6.39.6` (**319.4 kB min / 110 kB gzip** full package, `sideEffects: false`, Zlib license, [Bundlephobia `postprocessing@6.39.6`](https://bundlephobia.com/package/postprocessing@6.39.6), [GitHub `pmndrs/postprocessing`](https://github.com/pmndrs/postprocessing)) merges effects into a single full-screen triangle pass and offers `BloomEffect({ mipmapBlur: true })` with `HalfFloatType` and MSAA (`multisampling`), substantially outperforming `three/addons` `UnrealBloomPass`'s multi-pass separable Gaussian chain.
- **WebGPU readiness**: `three/webgpu` exports `WebGPURenderer` (with automatic WebGL2 fallback and async `await renderer.init()`), TSL (Three.js Shading Language), and node-based `PostProcessing` + `bloom()` (`BloomNode.js`) ([`WebGPURenderer` docs](https://threejs.org/docs/pages/WebGPURenderer.html), [`WebGPURenderer.js`](https://github.com/mrdoob/three.js/blob/dev/src/renderers/webgpu/WebGPURenderer.js), [`BloomNode.js`](https://github.com/mrdoob/three.js/blob/dev/examples/jsm/tsl/display/BloomNode.js)). Note that `pmndrs/postprocessing` targets `WebGLRenderer`; migrating to `WebGPURenderer` switches post-processing to Three's native TSL `PostProcessing` graph.

### 3.2 PlayCanvas
- **Baseline**: Forward rendering with `StandardMaterial` (`emissive`, `emissiveIntensity`) and `Scene.fog`.
- **Post-processing bloom (`CameraFrame`)**: Modern PlayCanvas replaces legacy `posteffect-bloom.js` scripts with `CameraFrame` (`src/extras/render-passes/camera-frame.js`), which composes effects into `RenderPassCompose` and implements physically-based mipmap downsample/upsample bloom via `BloomEffect` / `FramePassBloom` (`RenderPassDownsample` + `RenderPassUpsample`) ([`camera-frame.js`](https://github.com/playcanvas/engine/blob/main/src/extras/render-passes/camera-frame.js), [`bloom-effect.js`](https://github.com/playcanvas/engine/blob/main/src/extras/effects/bloom/bloom-effect.js), [`frame-pass-bloom.js`](https://github.com/playcanvas/engine/blob/main/src/extras/effects/bloom/passes/frame-pass-bloom.js)).
  - *Constraint*: `BloomEffect` explicitly requires an HDR render format (`PIXELFORMAT_RG11B10F`, `PIXELFORMAT_RGBA16F`, or `PIXELFORMAT_RGBA32F`) and disables itself when rendering to `PIXELFORMAT_RGBA8` ([`camera-frame.js`](https://github.com/playcanvas/engine/blob/main/src/extras/render-passes/camera-frame.js)), incurring HDR offscreen render-target bandwidth and downsample/upsample passes when enabled.
- **WebGPU readiness**: Strong first-party support via `createGraphicsDevice(canvas, { deviceTypes: [DEVICETYPE_WEBGPU] })` (`WebgpuGraphicsDevice`, [`webgpu-graphics-device.js`](https://github.com/playcanvas/engine/blob/main/src/platform/graphics/webgpu/webgpu-graphics-device.js)), with `CameraFrame` and `BloomEffect` shipping both `glsl/` and `wgsl/` shaders.

### 3.3 Babylon.js
- **Baseline**: Forward rendering with `StandardMaterial.emissiveColor` / `PBRMaterial.emissiveColor` and `scene.fogMode`.
- **Glow & Bloom**:
  - `GlowLayer` renders emissive geometry into an offscreen mask and blurs it; cost can be trimmed by restricting targets via `addIncludedOnlyMesh()` and lowering `mainTextureRatio` (e.g. `0.5`) ([Babylon.js `GlowLayer` docs](https://doc.babylonjs.com/features/featuresDeepDive/mesh/glowLayer/)).
  - `DefaultRenderingPipeline` bundles bloom (`bloomEnabled`, `bloomScale`), MSAA (`samples`), FXAA, and tone mapping ([Babylon.js `DefaultRenderingPipeline` docs](https://doc.babylonjs.com/features/featuresDeepDive/postProcesses/defaultRenderingPipeline/)).
  - *120 FPS caveat*: Enabling `DefaultRenderingPipeline` forces scene rendering into an intermediate offscreen render target prior to post-process/compose passes, and `GlowLayer` adds extra emissive draw calls + blur passes unless aggressively scoped.
- **WebGPU readiness**: Mature `WebGPUEngine` (`await engine.initAsync()`, native WGSL shaders, [`webgpuEngine.ts`](https://github.com/BabylonJS/Babylon.js/blob/master/packages/dev/core/src/Engines/webgpuEngine.ts)); both `DefaultRenderingPipeline` (with `.samples` MSAA) and `GlowLayer` are supported on WebGPU.

---

## 4. Asset Pipeline, AI-Agent Ergonomics & Licensing

### 4.1 Procedural Geometry & glTF Loading
- **Three.js**: `BufferGeometry` + built-in primitives (`BoxGeometry`, `ExtrudeGeometry`) for code-defined skyline blocks ([`BufferGeometry` docs](https://threejs.org/docs/pages/BufferGeometry.html)), plus `GLTFLoader` from `three/addons/loaders/GLTFLoader.js` ([`GLTFLoader` docs](https://threejs.org/docs/pages/GLTFLoader.html)).
- **PlayCanvas**: `Mesh.fromGeometry(device, new BoxGeometry())` or manual `Mesh` vertex/index setters (`setPositions`, `setNormals`, `setIndices`, `update()`, [`src/scene/mesh.js`](https://github.com/playcanvas/engine/blob/main/src/scene/mesh.js)), plus `ContainerHandler` (`app.assets.loadFromUrl(..., 'container', ...)`, [`src/framework/handlers/container.js`](https://github.com/playcanvas/engine/blob/main/src/framework/handlers/container.js)).
- **Babylon.js**: `MeshBuilder` (`CreateBox`, `ExtrudePolygon`, etc.) and low-level `VertexData` ([Babylon.js Custom Meshes docs](https://doc.babylonjs.com/features/featuresDeepDive/mesh/creation/custom/custom/)), plus `@babylonjs/loaders/glTF` (`SceneLoader.ImportMeshAsync`, [Babylon.js glTF Importer docs](https://doc.babylonjs.com/features/featuresDeepDive/importers/glTF/)).

### 4.2 AI-Agent Code Authoring Ergonomics
- **Three.js (best)**: Minimal boilerplate, flat imperative scene graph (`scene.add(mesh)`), no hidden side-effect registration rules, and the largest public TypeScript corpus—AI coding agents generate idiomatic, tree-shakable Three.js code with minimal friction.
- **PlayCanvas (moderate–low for code-only)**: Its Entity-Component architecture is straightforward once wired, but most public PlayCanvas examples assume the cloud Editor (`pc.createScript` + editor attributes) rather than standalone `AppBase` + `AppOptions` tree-shaken TypeScript. Agents frequently forget to register a `ComponentSystem` or `ResourceHandler` in `AppOptions`.
- **Babylon.js (moderate)**: Rich built-in helpers (`MeshBuilder`, `WebGPUEngine`, `DefaultRenderingPipeline`), **but** agents routinely either import from the `@babylonjs/core` root barrel (bloating the bundle to ~1.81 MB gzipped) or omit required side-effect imports (`@babylonjs/core/Materials/standardMaterial`, `@babylonjs/loaders/glTF`) when writing subpath imports.

### 4.3 Licensing & Runtime Constraints
- **Three.js**: `three` (**MIT**), `@types/three` (**MIT**), `three-mesh-bvh` (**MIT**), `postprocessing` (**Zlib**). Pure JS/ESM with zero WASM constraints.
- **PlayCanvas**: `playcanvas` (**MIT**). Pure JS/ESM for rendering; using built-in physics/raycasting introduces **Ammo.js** (zlib License, ~1 MB+ Emscripten WASM/JS with manual off-heap cleanup).
- **Babylon.js**: `@babylonjs/core` & `@babylonjs/loaders` (**Apache-2.0**), `@babylonjs/havok` (**MIT**). Pure JS/ESM without physics; enabling Havok V2 introduces **~2.09 MB `HavokPhysics.wasm`** and requires **WASM SIMD** (supported on modern desktop browsers; unsupported on iOS < 16.4, [Babylon Havok docs](https://doc.babylonjs.com/features/featuresDeepDive/physics/havokPlugin/)).
