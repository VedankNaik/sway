# sway

Core traversal and course domain concepts for `sway` v1.

## Movement & Grapple

**Anchor**:
An authored grapple point placed in the skyline that the player can attach a Tether to within range and reticle cone.
_Avoid_: Beacon, node, hook point, grapple surface

**Tether**:
The active pendulum line connecting the player to a single Anchor while swinging.
_Avoid_: Rope, cable, wire, grapple beam

**Swing**:
The tethered traversal state where the player arcs under gravity around a locked Anchor on a taut-or-slack Tether.
_Avoid_: Sway-state, hang, grapple-zip

**Release Boost**:
An upward and forward velocity impulse triggered when the player presses Jump to detach from a Swing.
_Avoid_: Grapple jump, eject boost, launch

**Slide**:
A low-profile rooftop traversal stance that preserves existing horizontal momentum across landings and accelerates down slopes.
_Avoid_: Crouch-walk, skid

**Air-Strafe**:
Directional mid-air steering applied by movement inputs while airborne or swinging.
_Avoid_: Air-control, strafe-jump

## Course & Run

**Course**:
An authored skyline route consisting of rooftops, `Anchor`s, `Checkpoint`s, and a `Finish`.
_Avoid_: Level, map, track, stage

**Run**:
A single timed traversal attempt through a `Course` from start until crossing `Finish` or restarting.
_Avoid_: Match, round, attempt, session

**Checkpoint**:
An ordered course gate that records a split time and sets the active respawn point for the current `Run`.
_Avoid_: Waypoint, save point, beacon

**Finish**:
The terminal gate of a `Course` that ends the active `Run` and records the final time.
_Avoid_: Goal, exit, end spire

**Abyss**:
The lower altitude boundary beneath the skyline rooftops where falling triggers a fail/respawn.
_Avoid_: Kill plane, death floor, void

**Personal Best** (`PB`):
The fastest completed `Run` time stored locally for a `Course`.
_Avoid_: High score, record
