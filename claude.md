# BattleforFunMiniApp - Game Documentation

## Project Overview

BattleforFunMiniApp is a turn-based strategy game inspired by Advance Wars, built with React 19, TypeScript, Tailwind CSS, `@react-three/fiber` for a 3D battlefield, and MapLibre GL JS for real-world map rendering. Players command units on a square grid (10×10, 15×15, or 20×20 — chosen in the lobby) that is overlaid directly on a real OpenStreetMap street map. Before the match, players pick a battle location anywhere in the world from the Lobby's interactive world map (defaults to Central Park / Upper West Side, NYC). The game includes an AI opponent with three difficulty levels.

## Table of Contents

- Game Features
- Technical Stack
- Game Mechanics
- AI Implementation
- 3D Rendering
- Project Structure
- Installation
- How to Play
- API Reference
- Future Enhancements

## Game Features

### Core Features

- **Turn-Based Gameplay**: Players alternate turns to move units and attack
- **Real-World Map Battlefield**: Units move directly on a live OpenStreetMap street map at the lobby-selected location. The game grid (10×10, 15×15, or 20×20 — picked in the lobby) is aligned to real geographic coordinates at 15 m per cell, so unit footprints roughly match real street/road width. Total battlefield area scales with grid size: 150 m / 225 m / 300 m on a side. Terrain type (Road, Forest, City, etc.) is fetched from the Overpass API and cached in localStorage (keyed by lat/lng/cellMeters/gridSize so different sizes get separate caches).
- **Selectable Map Size**: The lobby's Game Settings panel offers a 10×10 / 15×15 / 20×20 picker. The chosen size is passed to `Game.tsx` via router state (`location.state.mapSize`), which calls `setGridSize()` on the constants module before generating the grid — `GRID_SIZE` is a mutable `let` binding so all downstream modules (grid.ts, ai.ts, combat.ts, realMap.ts) see the new value automatically. Camera target, distance limits, and MapLibre initial zoom in `GameBoard3D`/`Game.tsx` scale with grid size so larger boards fit the viewport.
- **Lobby Location Picker**: Before starting, the host picks where to fight on an interactive MapLibre world map (`LocationPicker`). Click anywhere on the map or drag the red marker to choose any point on Earth; 6 preset cities (NYC, Paris, London, Tokyo, Rome, San Francisco) are available as quick picks. The chosen `[lng, lat]` is passed to `Game.tsx` via React Router navigation state (`location.state.battleLocation`).
- **Multiple Unit Types**: Infantry, Tanks, Artillery, Choppers and Support Trucks, each with distinct 3D shapes and stats. Choppers fly over every terrain (movement cost = 1 everywhere, including Water/Mountain).
- Each miniature has a health bar at its base. Hover over a unit or select it to see exact HP. A countdown appears while the unit is recharging. The Unit intel panel shows the selected unit’s stats.
- Both sides travel along terrain-aware routes. Infantry walk, tanks, artillery and trucks roll with dust trails, and choppers lift and bank. The base, health bar and minimap marker follow the same path.
- Blue tiles mark movement options. A gold ring marks the selected unit. Attackable enemies have red rings and clickable damage badges. A skull marks a lethal hit. When a Support Truck is selected, injured allies in range have green rings and heart badges showing the HP they will recover. Load and Unload switch to purple markers for eligible Infantry or open land.
- **Attack preview** shows the selected target's HP after the hit and the attacker's HP after any counterattack. The preview replaces the command feed while targets are available. A cyan outline identifies the target being previewed.
- **Enemy range** combines shots from the current tile and from every legal move for Infantry, Tanks and Choppers. When inspecting one of these units, solid orange marks its weapon range in place and stripes show additional tiles it could hit after moving. Artillery can only fire in place. In the combined view, orange stripes mean one attacker and red crosshatching means two or more distinct attackers. Warning triangles flag exposed Red units. The preview includes units on cooldown, excludes unarmed Support Trucks and passengers, and stays visible while planning movement.
- **Hover Highlight**: Mousing over any tile shows a white semi-transparent overlay
- **City Capture & Funds**: Infantry can capture neutral/enemy cities; capturing awards $1000
- **Counter-Attack System**: Close-range enemies (Infantry, Tank) retaliate when attacked; damage uses the same formula as a normal attack. Counter-attacks apply symmetrically — both when the player attacks AI units and when the AI attacks player units
- **Death Animation**: Defeated units play a fall-and-fade animation (collapse, tilt, sink) with rising white smoke particles over 600ms
- **Attack Animation**: Attacks fire an orange projectile ball from attacker to defender, followed by a yellow impact flash on landing; counter-attacks fire a second projectile back immediately after the first lands. The projectile's trajectory depends on shot distance:
  - **Close-range (distance ≤ 1.5 cells — Infantry, Tank, Chopper vs an adjacent target)**: flat straight-line shot, no arc, travels in ~247ms (55% of the base duration)
  - **Long-range (Artillery)**: tall parabolic arc (`arcHeight = 1.2 + dist * 0.35`), travels in the full 450ms. Impact flash and counter-attack timing scale with the actual travel time so hits stay in sync
- **Sound Effects**: Synthesized audio via Tone.js for all combat events — attack, impact, destroy, counter-attack, move, select, heal, capture, victory, defeat; mute toggle in the UI
- **MapLibre Terrain Backdrop**: A real OpenStreetMap raster map renders behind the transparent R3F canvas. The open ground shows the street map through the spaces between the miniatures. Roads and water join across neighboring tiles. The map bearing and pitch sync in real-time with the 3D camera via an imperative `MapLibreBackdropHandle` ref. The R3F canvas uses `gl={{ alpha: true, premultipliedAlpha: false }}` + a `SceneClear` component (via `useThree`) to ensure true WebGL compositing transparency. `MapLibreBackdrop` uses a `ResizeObserver` to defer map initialization until the container has non-zero CSS dimensions.
- **MapLibre Minimap**: A responsive MapLibre map shows terrain and live unit positions. It sits at the bottom left on narrow screens and the bottom right on larger screens. It renders at 112×112px on mobile and 144×144px on larger screens, derives its orientation/bounds from the active grid size, and uses a minimal offline style with no external tile server.

### AI Features

- **Single-Player Mode**: Play against a computer opponent (Blue)
- **Three Difficulty Levels**: Easy (random), Medium (prioritizes attacks), Hard (targets weakest enemies)
- **Automated Turn Execution**: AI acts every 3 seconds via interval
- **Intelligent Targeting**: AI prioritizes weak enemies and optimal positioning
- **Support Trucks** deliver passengers when possible and heal the lowest-HP ally they can reach. When no attack or higher-priority action is available, a truck can approach a hurt ally or pick up distant Infantry for a ride.
- **Unit Production**: The AI spends its funds to produce new units from Blue-owned empty cities. When outnumbered it prioritises Tank → Chopper → Artillery → Infantry; when even it prefers Artillery → Tank → Chopper → Infantry. Easy difficulty prefers cheaper units first (Infantry → Tank → Artillery → Chopper).

## Technical Stack

- **Frontend Framework**: React 19
- **Language**: TypeScript
- **Styling**: Tailwind CSS
- **3D Rendering**: `@react-three/fiber` v9 + `@react-three/drei` v9 + `three` v0.183
- **Map Rendering**: `maplibre-gl` — terrain backdrop + minimap overlay
- **Routing**: React Router v7
- **Icons**: Tabler Icons
- **Sound**: Tone.js (synthesized, no audio files)
- **Build Tool**: Vite

## Game Mechanics

### Unit System

```typescript
interface Unit {
  id: string;
  type: UnitType;        // 'Infantry' | 'Tank' | 'Artillery' | 'Chopper' | 'Support Truck'
  health: number;
  attack: number;
  defense: number;
  moveRange: number;
  attackRange: number;
  position: [number, number];  // [x, y] grid coordinates (0 to GRID_SIZE-1)
  player: Player;              // 'Red' | 'Blue'
  passenger?: Omit<Unit, 'position' | 'passenger'>;
}
```

### Movement Rules

- `planMovement` in `src/lib/grid.ts` runs Dijkstra’s algorithm for both teams. It returns legal destinations and a `pathTo(x, y)` function. Routes include the starting tile. Friendly units allow passage, while enemy units block the route. An occupied tile cannot be a destination.
- **Range Limit**: Units cannot move beyond their `moveRange`
- **Collision Detection**: Units cannot move onto occupied tiles
- **Grid Boundaries**: Movement is restricted to the active grid (`GRID_SIZE × GRID_SIZE`, set from the lobby's Map Size picker)
- **Terrain Movement Costs**: Road 0.5, Plain/City 1, Forest 2, Mountain 3, Water 4 — Water is traversable but expensive, so Tanks and Support Trucks can cross a single Water tile. Choppers ignore terrain cost entirely (always 1 per tile) and can fly over Water/Mountain freely. `findPassableTile` in `Game.tsx` avoids Water and Mountain tiles unless no other unoccupied tile is available within four steps.

### Combat System

1. **Damage Calculation**:
```typescript
damage = max(10, attacker.attack - (defender.defense + terrain_defense_bonus))
// capped at defender.health
```

2. **Counter-Attack**: When a close-range enemy (`attackRange === 1`) survives a hit and the attacker is adjacent (distance ≤ 1), it immediately retaliates:
```typescript
counterDamage = calculateDamage(defender, attacker, attackerTerrain)
```
Artillery (`attackRange === 3`) never counter-attacks.

3. Artillery can move or attack once per cooldown. Its move immediately ends the action. Infantry, Tanks and Choppers can attack after moving.

4. **Unit Elimination**: Units with 0 HP are removed from the battlefield

5. `previewAttack` computes the hit and retaliation using the terrain of each unit taking damage. `Game.tsx` derives previews from the live grid for all legal targets. Selecting a target for comparison changes only `selection.previewId`. An attack applies the clicked target's result through `applyAttack`. Run `node --test` for combat and support regression tests.

### Support Trucks

Each team starts with one truck. An owned, empty city can produce another for $200 and 1 AP. A truck has 100 HP, 10 defense and 4 movement points. It cannot attack, counter-attack or heal itself.

Select Infantry and tap a friendly truck marked **Board** to walk up and climb in. A stationary truck with an empty seat is eligible if the Infantry starts beside it or can reach an open tile sharing an edge with it. After a move, only adjacent trucks are eligible. Boarding uses the Infantry's action and starts its 10-second cooldown. A ready truck can drive immediately. Boarding leaves any existing truck cooldown unchanged.

A truck may also move first, then perform one action on a tile sharing an edge. When the truck initiates the order, only the truck enters the 10-second cooldown. Both ways of boarding use the same passenger handling in `src/lib/support.ts`.

- **Heal** restores up to 25 HP to one injured ally, capped at 100 HP. A loaded truck can still heal allies on the board.
- **Load** takes one friendly Infantry off the board and resets any partial city capture on its old tile. The passenger keeps its ID, HP and cooldown. It counts toward the team total and cannot act or be targeted separately. Destroying the truck also removes the passenger.
- **Unload** places the passenger on one unoccupied adjacent land tile, including cities. Unloading does not start a capture or reset the Infantry cooldown.

### Economy System

- **Starting Funds**: Each player begins with $1000
- **City Capture**: Infantry on a City tile uses the Capture action; awards **$1000** when progress reaches 20
- **Spending Funds**: Funds spent to produce units at owned city factories (`handleBuyUnit` in `Game.tsx`)

### Win Conditions

- **Victory**: Eliminate all enemy units
- **Defeat**: Lose all your units (including via counter-attack)

### AP & Cooldown System

- **Max AP**: 10 per player
- A move, stationary attack, boarding order or truck action costs 1 AP. A follow-up attack, boarding, heal, load or unload is free, even when the move spends the last AP. Capturing a city costs 1 AP separately.
- **Cooldown**: Units lock for 10 seconds after any action
- Both teams regain 1 AP every 10 seconds.

## AI Implementation

### Architecture

AI logic lives in `src/lib/ai.ts` as a pure function `computeAIAction()` that returns an action without touching React state. `Game.tsx` calls it on a 3-second interval.

```
Game.tsx: tryAIAction() (useCallback)
└── ai.ts: computeAIAction({ grid, actionPoints, cooldowns, difficulty, funds })
    ├── Find available Blue units and injured allies
    ├── Deliver a passenger or heal a reachable ally if a truck is ready
    ├── Produce a unit at a Blue-owned empty city (if funds allow)
    ├── Pick unit (difficulty-based selection)
    ├── Try attack first (difficulty-based targeting)
    ├── Consider loading Infantry for transport
    ├── Choose a reachable destination and return its path for movement
    └── Returns { type: 'produce' | 'attack' | 'move' | 'heal' | 'load' | 'unload', unit, newGrid, ... } or null

computeAIAction uses previewAttack and applyAttack to include retaliation
in newGrid. tryAIAction uses counterDamage for feedback and animations.
On 'produce' actions it deducts the unit cost from resources.Blue.
```

### Difficulty Levels

| Difficulty | Unit Selection | Target Selection | Production Preference |
|------------|---------------|-----------------|----------------------|
| Easy | Random | Random | Infantry → Tank → Artillery → Chopper |
| Medium | Prefer units that can attack | Random attackable enemy | Artillery → Tank → Chopper → Infantry (when even); Tank → Chopper → Artillery → Infantry (when outnumbered) |
| Hard | Prefer units near weak enemies | Lowest-HP enemy | Artillery → Tank → Chopper → Infantry (when even); Tank → Chopper → Artillery → Infantry (when outnumbered) |

Across all difficulties, the AI prioritizes a replacement Support Truck when it has injured units and no truck. The AI spends 1 AP per production (same as a move/attack) and production is gated on having at least one Blue-owned, unoccupied city and enough `resources.Blue` to cover `UNIT_COSTS[type]`.

## 3D Rendering

### Architecture

The 3D board is in `src/components/GameBoard3D.tsx`. It receives pure data props from `Game.tsx` and handles all Three.js rendering. All game logic stays in `Game.tsx`.

```
Game.tsx (state, logic)
├── MapLibreBackdrop.tsx (absolute z:0 — OSM raster map; ResizeObserver init; setCamera() handle)
├── GameBoard3D.tsx (absolute z:1 — transparent Canvas + OrbitControls)
│   ├── SceneClear (useThree — sets gl.setClearColor(0,0,0,0) + scene.background=null)
│   ├── GridScene (ambientLight, directionalLight, OrbitControls)
│   │   ├── EnemyRangeOverlay (one transparent ground plane with a range texture)
│   │   ├── useFrame → computes bearing/pitch → calls mapBackdropRef.setCamera()
│   │   ├── Tile3D × N² (one per grid cell, where N = GRID_SIZE)
│   │   │   ├── Invisible ground hitbox
│   │   │   ├── Cached terrain mesh with click handling for raised scenery
│   │   │   ├── Highlight overlay (blue/red/yellow transparent plane)
│   │   │   ├── Hover overlay (white transparent plane on pointer-over)
│   │   │   └── UnitPiece (team base, selection ring and clickable miniature)
│   │   ├── MovementTrail (dust along tank and artillery paths)
│   │   ├── DyingUnit × N (fall-fade-tilt animation + smoke particles on unit death)
│   │   ├── Projectile (orange arc ball traveling attacker → defender on attack)
│   │   ├── Projectile (second ball defender → attacker for counter-attacks)
│   │   └── ImpactFlash × 1-2 (yellow plane burst at impact point; two shown when counter-attack occurs)
│   └── UnitGauges (DOM overlay positioned by PositionGauges)
├── AttackPreviewPanel.tsx (active target and counterattack)
├── EnemyRangePanel.tsx (inspected enemy or combined range key)
└── MinimapOverlay.tsx (unit position minimap)
```

### Terrain Visual Config

`terrainModels.ts` creates stylized miniatures from each grid cell's terrain type. Tile coordinates determine the design and orientation. These buildings represent city tiles and do not trace individual OSM footprints. The renderer caches merged geometry by design, city ownership and neighboring terrain. Roads and water stay connected while tall scenery moves to a corner on occupied tiles and along active routes. A gold bar below the unit's health shows city capture progress.

| Terrain | OSM Source | Decoration |
|---------|-----------|------------|
| Plain | Residential / uncategorised | Open map with occasional wildflowers |
| Road | `highway` tags (motorway→living_street) | Connected asphalt, curbs, dashed lines and crossings |
| Forest | `natural=wood/grass`, `leisure=park/garden` | Groves of tiered pines and broadleaf trees on raised turf |
| Mountain | (random-gen only) | Snowcapped ridges, loose rocks and small pines |
| City | `landuse=commercial/retail/industrial` | Neutral cities have terracotta roofs, shops and trees. Owned cities become factories with striped stacks, a loading bay, a rooftop gear and a team flag. |
| Water | `natural=water/wetland`, `waterway` | Faceted water, shallow edges, shoreline rocks and ripples |

### Unit 3D Models

The two teams face opposite ways on red or blue bases. Occupied tiles keep smaller terrain decorations in a corner. A white ring marks the hovered piece and a gold ring marks the selection.

| Unit | Distinguishing features |
|------|-------------------------|
| Infantry | Striped helmet, cyan visor, field pack and staggered stance |
| Tank | Low tracked hull, inset wheels and striped turret |
| Artillery | Large wheels, split carriage and steeply raised silhouette |
| Chopper | Two cockpit windows, landing skids and a spinning rotor |
| Support Truck | Team-colored cab, rolling wheels and a green roof wrench that changes to an Infantry helmet when occupied |

`unitModels.ts` caches the merged geometry of stationary units. During movement, the model uses separate leg or wheel meshes for animation. The chopper rotor spins separately. Live and defeated units share `UnitModel`.

### Animated movement

`Game.tsx` commits the destination and deducts AP immediately. `useUnitMoves` tracks each active animation by unit ID, so concurrent moves finish independently. Follow-up orders appear on arrival and use the live board. An attack against a moving unit finishes its movement at the destination before combat. Players who prefer reduced motion skip travel and camera follow.

`sampleMove` in `src/lib/movement.ts` interpolates the route using elapsed time, with acceleration, rounded turns and braking. Each journey lasts at most 1.75 seconds. The board and health bars sample each frame. The minimap updates its markers every 50 ms during travel.

### Camera & Controls

- **Initial position**: `[center, 13·SCALE, center + 11.5·SCALE]` looking toward `[center, 0, center]`, where `center = (GRID_SIZE − 1) / 2` and `SCALE = GRID_SIZE / 10`. For a 10×10 grid this is `[4.5, 13, 16]` → `[4.5, 0, 4.5]`; for 20×20 it's `[9.5, 26, 32.5]` → `[9.5, 0, 9.5]`.
- On portrait screens, the initial camera pulls back as needed to fit the near team.
- The camera follows the most recent Red move near the edge of the screen. Manual camera input stops following that move. Blue moves leave the view alone.
- **OrbitControls**: drag to rotate, scroll to zoom, right-drag to pan
- `minDistance` / `maxDistance` scale linearly with `SCALE` so larger grids can be zoomed out further
- `<Canvas key={N}>` remounts the canvas when grid size changes so the camera resets cleanly
- `maxPolarAngle`: prevents camera going below ground

### MapLibre Backdrop Sync

`GridScene` runs a `useFrame` loop that computes **bearing** and **pitch** from the Three.js camera position relative to the current orbit target.

```typescript
bearing = atan2(-dx, dz) * (180 / π)           // MapLibre bearing; 0° when camera is at +Z of target (grid y=0 = geographic north)
pitch   = clamp(90 − atan2(dy, horiz) * (180/π), 0, 60)  // MapLibre: 0=top-down, 60=horizon
```

The camera sends updates for changes in bearing, pitch, zoom or position. `mapBackdropRef.current.setCamera(bearing, pitch, zoom, offsetX, offsetY)` uses normalized Mercator offsets from the initial center to keep the backdrop aligned during panning. `MapLibreBackdrop` applies the view with `map.jumpTo`.

Zoom is derived from camera distance to the orbit target. The unit-distance → MapLibre-zoom relationship is invariant across grid sizes (one cell is always 15 real metres), so `BASE_DIST` and `BASE_ZOOM` are constants — bigger grids just need the camera further out, and the log2 formula naturally produces a lower zoom:
```typescript
const BASE_DIST = Math.sqrt(13² + 11.5²)  // ≈ 17.36 — 10×10 reference distance
const BASE_ZOOM = 18                        // MapLibre zoom at that distance
zoom = clamp(BASE_ZOOM - log2(dist / BASE_DIST), 10, 20)
// doubling camera distance → zoom −1; halving → zoom +1
```

The MapLibre backdrop's *initial* zoom is set in `Game.tsx` to `BASE_MAP_ZOOM − log2(MAP_SIZE / 10)` so the first frame is already roughly framed for the chosen grid size.

### Canvas Transparency

The R3F `Canvas` uses `gl={{ alpha: true, premultipliedAlpha: false }}`. A `SceneClear` component inside the Canvas calls `gl.setClearColor(0x000000, 0)` and `scene.background = null` via `useThree` + `useEffect` — this is more reliable than `onCreated` because it runs inside the React commit cycle and isn't reset by R3F internals.

The board container in `Game.tsx` uses CSS stacking: `MapLibreBackdrop` at `position: absolute; inset: 0; z-index: 0`, `GameBoard3D` wrapper at `position: absolute; inset: 0; z-index: 1`. Both use `position: absolute; inset: 0` so they overlay exactly.

### MapLibreBackdrop Initialization

`MapLibreBackdrop` uses a `ResizeObserver` to defer `new maplibregl.Map(...)` until the container has non-zero `clientWidth`/`clientHeight`. This is required because the container is sized by CSS (`absolute inset-0`) and may have zero dimensions when React's `useEffect` first fires (before flex layout resolves). The style includes an explicit `background` layer (`#d4e9c8`) so the canvas is never transparent while tiles are loading.

### Click Handling & Hover Hitbox

Each tile’s invisible ground plane, raised scenery and unit share the same click and hover handlers. Clicking the top of a unit selects its tile even if a different tile is visible behind it. The factory menu uses the pointer position. The selected unit and its options are derived from the live grid. Each attack, heal, board, load or unload badge is a keyboard-accessible button that uses the same tile handler as the model.

Health bars and cooldown timers let pointer events reach the board. Target badges accept clicks and taps. `PositionGauges` projects each base into screen space every frame and moves its label to the side when another unit stands directly in front.

## UI Layout

The lobby and game share a dark “tactical command center” visual system defined in `src/index.css`: a navy grid backdrop, translucent HUD panels, cyan interaction accents, rose Red-team accents, blue AI accents, and visible focus states.

The Lobby uses a two-column layout on `lg+` screens:

- **Battle zone** (larger left column): the interactive location map, readable selected-location overlay, and preset deployment points
- **Mission setup** (right column): AI difficulty, grid size, accurate rules summary, deployment summary, and the primary Deploy action

On mobile the Lobby stays in mission order: location first, configuration second, deployment last. Controls are at least 44px tall and the map remains the dominant surface.

On `lg+` screens the game uses a three-column layout that fills `100dvh`:

- **Left HUD** (`lg:w-64 xl:w-72`): live status, team funds/unit counts, accessible AP meters, Next Unit, and AI controls
- **Center** (`flex-1`): 3D board with floating command feed, grid label, responsive minimap, loading state, and game-result overlay
- **Right HUD** (`lg:w-56 xl:w-64`): selected-unit health/stats and a compact camera/gameplay field guide

On mobile the battlefield is deliberately first (`order-1`) at `58dvh` with a 420px minimum, followed by the status/AI cards and then unit intel/field guide. The factory menu becomes a bottom sheet on narrow screens. On short screens only the unit list scrolls, keeping funds, AP and the close button visible.

Factory orders use a native dialog. Click a row to produce a unit, or use the up and down arrows and press Enter. Escape, the close button or a tap outside dismisses the menu. The menu closes if the factory becomes occupied. The six frames of `factory-models.webp` show Infantry, Tank, Artillery, Chopper, Support Truck and the factory in that order. They are pre-rendered from the Red team's 3D geometry to avoid additional WebGL contexts.

Key CSS entry points:
- `html, body, #root { height: 100% }` in `src/index.css`
- `.tactical-grid`, `.hud-panel`, `.hud-label`, `.focus-ring`, and `.thin-scrollbar` in `src/index.css`
- Root game div: `flex h-screen h-[100dvh] flex-col overflow-hidden`
- Main area: `flex flex-col lg:flex-row flex-1 overflow-y-auto lg:overflow-hidden`

## Project Structure

```
src/
├── pages/
│   ├── Game.tsx              # Main game component (state, logic, UI panels); reads battleLocation from router state
│   └── Lobby.tsx             # Pre-game lobby; AI difficulty picker, settings, chat, and LocationPicker
├── components/
│   ├── GameBoard3D.tsx       # Transparent 3D canvas: units, decorations, highlights (r3f)
│   ├── model.ts              # Shared builder for painted, merged Three.js geometry
│   ├── terrainModels.ts      # Terrain variants, city ownership and connected road and water meshes
│   ├── unitModels.ts         # Cached miniature and base geometry
│   ├── UnitPiece.tsx         # Unit rendering, rotor animation and selection rings
│   ├── MovementTrail.tsx     # Vehicle dust particles
│   ├── useUnitMoves.ts       # Per-unit animation lifetimes and reduced motion
│   ├── UnitGauges.tsx        # Screen-space health bars and cooldowns
│   ├── AttackPreviewPanel.tsx # Compare damage and return fire before attacking
│   ├── EnemyRangeOverlay.tsx # Draw enemy coverage on the 3D board
│   ├── EnemyRangePanel.tsx   # Show enemy reach, cooldown and exposed unit count
│   ├── FactoryMenu.tsx       # Production costs, unit roles and purchase availability
│   ├── LocationPicker.tsx    # Interactive MapLibre world map in the Lobby — click/drag marker or use presets
│   ├── MapLibreBackdrop.tsx  # OSM raster map behind the 3D canvas; ResizeObserver init; setCamera() handle
│   └── MinimapOverlay.tsx    # MapLibre minimap (terrain polygons + unit dots)
├── lib/
│   ├── ai.ts                 # AI decision logic (computeAIAction)
│   ├── combat.ts             # Attack preview, combat resolution, win condition checks
│   ├── constants.ts          # Game constants, unit stats, terrain definitions; GRID_SIZE is a mutable `let` with setGridSize()
│   ├── grid.ts               # Grid generation, movement/attack range, terrain helpers
│   ├── movement.ts           # Path interpolation and travel timing
│   ├── realMap.ts            # Overpass API fetch → TerrainType[][] grid; localStorage cache; multi-endpoint fallback
│   ├── sounds.ts             # Tone.js synthesized sound effects
│   ├── support.ts            # Healing, boarding and unloading
│   └── units.ts              # Unit factory (createUnit)
└── types/
    └── game.ts               # Type definitions (Unit, Tile, Terrain, City, etc.)
```

## Installation

**Prerequisites**: Node.js 18+, npm

```bash
git clone https://github.com/ysongh/BattleforFunMiniApp.git
cd BattleforFunMiniApp
npm install        # includes maplibre-gl
npm run dev
```

## How to Play

### Lobby

1. **Pick your Battle Location**: On the world map in the right column, click anywhere to drop the marker, drag the marker to refine, or use a preset city (NYC, Paris, London, Tokyo, Rome, San Francisco).
2. **Pick AI Difficulty** (Easy / Medium / Hard) in the left column. The game is always Red (human) vs Blue (AI) — there is no multiplayer or faction selection in the lobby.
3. **Pick Map Size** (10×10 / 15×15 / 20×20) in the Game Settings panel. Bigger maps mean more terrain to explore and longer matches.
4. Adjust other game settings (optional) and hit **Start Game**. The selected `[lng, lat]`, difficulty, and map size are handed to `Game.tsx` via router state.

### Player Turn (Red)

Before selecting a Red unit, hover over a Blue unit to preview its range or tap it to pin the preview. Choose **All** in the preview or **Enemy range** in the header to see combined coverage. Use **×**, **Escape** or the active header button to dismiss it. Inspecting costs no AP. Tapping a marked attack target still fires immediately.

1. **Select a Unit**: Click on one of your red units in the 3D scene
2. **Move**: Click a blue-highlighted tile to move there
3. Compare damage by hovering over an enemy, focusing a red badge with Tab or using the preview arrows. This costs no AP. Tap a red-marked enemy or its badge to attack immediately. The targets refresh as units move.
4. Select Infantry and tap a purple **Board** badge or the truck itself. Alternatively, select a Support Truck, choose **Load** and tap an adjacent soldier. When the truck is ready, drive to the destination, select **Unload** and tap a purple arrow. **Back** exits targeting without spending AP. Trucks can also tap a green heart to heal.
5. Moving Artillery starts cooldown immediately. If a follow-up is available, attack, use a truck action, capture with eligible Infantry or choose Wait to finish the action.
6. Tap an empty red factory to produce units. On the minimap, white outlines mark team-colored factory squares and yellow tiles mark neutral cities.

### Camera Navigation

- **Rotate**: Left-click drag
- **Zoom**: Scroll wheel
- **Pan**: Right-click drag

### Strategy Tips

- Use Artillery (long range, no counter-attack) to weaken enemies before moving Infantry/Tanks in
- Capture cities with Infantry to earn $1000 and produce reinforcements
- Units on cooldown are dimmed — check the floating timer before planning attacks
- AP regenerates over time — avoid wasting it on low-value moves

## API Reference

### GameBoard3D Props

```typescript
interface GameBoard3DProps {
  moves?: ActiveMoves;
  grid: Tile[][];
  selectedUnit: Unit | null;
  movementRange: [number, number][];
  enemyRange: EnemyRange | null;
  onEnemyHover?: (unitId: string | null) => void;
  targets: ReadonlyMap<string, BoardTarget>;
  previewId?: string;
  onPreview: (unitId: string) => void;
  unitCooldowns: Record<string, number>;
  now: number;
  onTileClick: (x: number, y: number, screenX: number, screenY: number) => void;
  attackEvent: { attackerPos: [number, number]; defenderPos: [number, number]; timestamp: number; hasCounter: boolean } | null;
  mapBackdropRef?: React.RefObject<MapLibreBackdropHandle | null>;  // optional; camera sync to MapLibre
}
```

### MapLibreBackdropHandle

```typescript
export interface MapLibreBackdropHandle {
  setCamera: (bearing: number, pitch: number, zoom: number, offsetX: number, offsetY: number) => void;
}
```

Obtained via `useRef<MapLibreBackdropHandle | null>(null)` in `Game.tsx` and passed as `ref` to `<MapLibreBackdrop>`.

### LocationPicker Props

```typescript
interface LocationPickerProps {
  value: [number, number];                           // [lng, lat]
  onChange: (lngLat: [number, number]) => void;
}
```

Used by `Lobby.tsx`. Renders a full-interactive MapLibre raster map (OSM tiles) with a draggable red marker and 6 preset cities. Parent preset changes trigger `map.flyTo({ center, zoom: 13 })`; marker drags and map clicks emit `onChange`.

### Lobby → Game Navigation State

```typescript
// Lobby.tsx
navigate('/game', {
  state: {
    isAIEnabled,
    aiDifficulty,
    battleLocation,    // [lng, lat]
    mapSize,           // 10 | 15 | 20
  },
});

// Game.tsx
const lobbyState = location.state as {
  isAIEnabled?: boolean;
  aiDifficulty?: 'easy' | 'medium' | 'hard';
  battleLocation?: [number, number];
  mapSize?: 10 | 15 | 20;
} | null;
const MAP_CENTER: [number, number] = lobbyState?.battleLocation ?? DEFAULT_MAP_CENTER;
const MAP_SIZE = lobbyState?.mapSize ?? 10;

useEffect(() => {
  setGridSize(MAP_SIZE);                                          // mutate the live GRID_SIZE binding
  fetchRealTerrain(MAP_CENTER[0], MAP_CENTER[1], MAP_SIZE).then(initializeGame);
}, []);
```

`MAP_CENTER` feeds both `fetchRealTerrain(lng, lat, MAP_SIZE)` for Overpass terrain lookup and `<MapLibreBackdrop center={MAP_CENTER} zoom={BASE_MAP_ZOOM − log2(MAP_SIZE/10)} />`. Calling `setGridSize()` before any grid logic ensures every consumer of `GRID_SIZE` (grid.ts, ai.ts, combat.ts, realMap.ts) reads the new value via live ES module bindings.

### Key State in Game.tsx

```typescript
const [grid, setGrid] = useState<Tile[][]>([]);
const [selection, setSelection] = useState<{
  unitId: string; x: number; y: number; justMoved: boolean; transport?: boolean; previewId?: string;
} | null>(null);
const [actionPoints, setActionPoints] = useState<Record<Player, number>>({ Red: 5, Blue: 5 });
const [unitCooldowns, setUnitCooldowns] = useState<Record<string, number>>({});
const [resources, setResources] = useState<Record<Player, number>>({ Red: 1000, Blue: 1000 });
const [factoryMenu, setFactoryMenu] = useState<{ x: number; y: number; screenX: number; screenY: number } | null>(null);
const [isAIEnabled, setIsAIEnabled] = useState(false);
const [aiDifficulty, setAiDifficulty] = useState<'easy' | 'medium' | 'hard'>('medium');
const [attackEvent, setAttackEvent] = useState<{ attackerPos: [number, number]; defenderPos: [number, number]; timestamp: number; hasCounter: boolean } | null>(null);
const [isMuted, setIsMuted] = useState(false);
```

## Future Enhancements

### Gameplay

- Fog of War: hide enemy units outside vision range
- Special Abilities: unique per-unit abilities
- Multiple Maps: different battlefield layouts

### 3D / Visual

- Camera auto-pan: smooth camera follow when selecting units
- Terrain shadows and ambient occlusion

### AI

- Predictive analysis: consider player's potential responses
- Defensive positioning: protect weak units
- Tactical retreat: move wounded units away from enemies

### Technical

- Multiplayer (online)
- Save/Load game state
- Mobile touch controls optimized for 3D

---

Version: 1.16.0
Last Updated: July 2026
