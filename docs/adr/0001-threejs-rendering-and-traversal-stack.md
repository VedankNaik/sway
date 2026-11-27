---
status: accepted
---

# Use Vanilla Three.js, `three-mesh-bvh`, and a 120 Hz Imperative Loop

`sway` v1 is a 100% client-side TypeScript + Vite desktop browser traversal game with strictly kinematic custom pendulum/parkour physics targeting 60–120 FPS WebGL2 rendering. We will build on **vanilla Three.js** (`three` + `@types/three`), **`three-mesh-bvh`** (`StaticGeometryGenerator` + `SAH` BVH, `firstHitOnly` grapple raycasts, and substepped `shapecast` capsule collision), a **clamped `120 Hz` Gaffer fixed-timestep accumulator** with hardened **Pointer Lock** (`unadjustedMovement: true` with `NotSupportedError` fallback, first-packet/outlier delta guard, and Pause-on-`Escape` overlay), and a **1-pass hardware-MSAA forward + emissive/additive rendering baseline** (with `pmndrs/postprocessing` `BloomEffect` + `mipmapBlur` as the optional bloom path). This gives us the smallest zero-WASM ESM footprint (`~181.3 kB` + `~28.2 kB` gzip), arbitrary triangle skyline collision, full frame-loop ownership, and the cleanest AI-agent code-first TypeScript ergonomics.

## Considered Options

- **PlayCanvas (`playcanvas`)**: Rejected because standalone tree-shaking requires manual `AppBase`/`AppOptions` system registration (`~713.1 kB` gzip root), has a smaller non-Editor TypeScript corpus, and lacks built-in triangle mesh BVH raycasting/collision without pulling `~1 MB+` Ammo.js WASM.
- **Babylon.js (`@babylonjs/core`)**: Rejected because its root barrel (`~1,810.2 kB` gzip, 661 `sideEffects` entries) adds tree-shaking footguns, its modern capsule/raycast physics pulls `~2.09 MB` `HavokPhysics.wasm` (built for rigid bodies we do not need), and `DefaultRenderingPipeline` / `GlowLayer` add offscreen render-target/blur overhead.
- **React Three Fiber (`@react-three/fiber`)**: Rejected because adding React + reconciler (`~57.7 kB+` gzip) adds bundle weight and wrapper indirection while a `120 Hz` traversal loop still requires bypassing React state via transient mutations; menus and HUD stay in a minimal HTML/CSS overlay.
- **Analytical AABB/OBB spatial grid**: Rejected in favor of `three-mesh-bvh` so skyline courses can include ramps, slanted roofs, bevels, and glTF geometry without authoring separate box collision proxies.
- **`three/examples/jsm` `UnrealBloomPass`**: Rejected because its 13-pass separable blur chain harms 120 FPS frame pacing; if full-screen bloom is enabled, `pmndrs/postprocessing` (`mipmapBlur: true`, `HalfFloatType`) merges passes onto a single full-screen triangle.

## Consequences

- **Kinematic-only physics boundary**: `sway` v1 commits to custom kinematic movement/collision with zero WASM rigid-body engine; introducing rigid-body debris, ragdolls, or multi-body physics later would require adding a separate solver.
- **WebGL2 baseline**: Targets WebGL2 for maximum desktop compatibility and post-processing maturity; `three/webgpu` remains a future upgrade path.
- **Course-load BVH & precision constraints**: Static skyline geometry is baked near the world origin (to preserve float32 BVH accuracy) into a `SAH` `MeshBVH` on course load and disposed via `disposeBoundsTree()` on teardown; fast movement substeps keep per-step displacement `<= 0.5 * capsuleRadius` to prevent tunneling.
- **Art direction decoupling**: `docs/adr/0001-threejs-rendering-and-traversal-stack.md` locks the renderer architecture (`1-pass MSAA forward + additive` baseline, optional `pmndrs/postprocessing` bloom), while visual palette, readability cues, and whether bloom defaults on/off remain open in [Define cyberpunk visual direction and high-speed readability cues](https://github.com/VedankNaik/sway/issues/5).
