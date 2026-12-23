# ADR-011: Player Position Interpolation (Spring-Damper Attraction)

## Status
**Implemented** - 2026 (revised from Predictive Lerp to Spring-Damper)

## Context

The application polls the player feed for player positions at 1000ms intervals (navigation) and 5000ms intervals (shop map dialog). Between polls, player markers remain static, causing visible "jumps" when new positions arrive — especially jarring during live navigation where the map follows the player.

### Constraints

1. **Cannot increase poll frequency** — the map server is a community resource not under our control; 1000ms is already aggressive
2. **No measurement noise** — the map server reports exact server positions, unlike GPS/sensor data
3. **Cross-dimension teleports** — players entering Nether portals appear to "jump" hundreds of blocks (Nether 1:8 ratio)
4. **Variable player behavior** — players walk, sprint, ride horses, stand still, change direction unpredictably
5. **Multiple simultaneous players** — shop map shows all online players, not just the navigating one
6. **Performance** — 60fps animation loop must be lightweight; no icon DOM rebuilds per frame

## Options Considered

| Technique | Pros | Cons | Verdict |
|-----------|------|------|---------|
| **Linear Lerp** | Simple, smooth | Always 1 poll behind (1s latency) | Rejected: too laggy |
| **Dead Reckoning** | Zero latency, predictive | Drifts when direction changes | Rejected: too jerky on corrections |
| **Kalman Filter** | Optimal for noisy sensors | Overkill — no measurement noise to filter | Rejected: unnecessary complexity |
| **Cubic Hermite Spline** | Very smooth curves | Needs 4+ samples, complex, still 1s behind | Rejected: complexity without benefit |
| **Predictive Lerp (Hybrid)** | Zero latency + smooth corrections | Discrete phase transitions create seams | Superseded |
| **Spring-Damper Attraction** | Continuous, phase-free, natural motion | Slightly more complex math | **Selected** |

## Decision

Implement **Spring-Damper Attraction** — a continuous force model inspired by Karamouzas et al. (2009) where the display marker is attracted toward a moving target using spring dynamics.

### How It Works

The display position is governed by a spring-damper equation:

$$F = k \cdot (target - display) - c \cdot v_{display}$$

where:
- $k$ = spring stiffness (25 s⁻²) — controls convergence speed
- $c$ = damping coefficient (10 s⁻¹) — critically damped (ζ = 1.0, no overshoot)
- $target$ = last server position + velocity × saturating(elapsed, τ=500ms)

```
Poll N arrives (t=0)        Poll N+1 arrives (t=1000ms)
    │                             │
    ▼                             ▼
 ┌──────────┐                ┌──────────┐
 │ Estimate │                │ Estimate │
 │ velocity │                │ velocity │
 └────┬─────┘                └────┬─────┘
      │                           │
      ▼                           ▼
 ┌──────────────┐            ┌──────────────┐
 │ Update target├───────────►│ Update target│
 │ (sample+vel) │  spring    │ (sample+vel) │  spring continues
 └──────────────┘  pulls     └──────────────┘  seamlessly
                   display                      toward new target
                   continuously
```

**Key difference from Predictive Lerp**: No discrete phase transitions. The spring force is always > 0 unless the marker is at the target with zero velocity (Karamouzas §4.3: "||p_α(x) - x|| > 0 unless x has reached the goal"). When a new sample arrives, the target simply updates — the spring state carries over with no seams or jumps.

**Phases:**
1. **Idle** — Fewer than 2 samples; return raw position
2. **Tracking** — Spring continuously pulls display toward moving target

### Safeguards

- **Teleport snapping**: If new sample is >50 blocks from display, snap instantly (no spring for portals)
- **Velocity rejection**: Speeds >12 blocks/sec (sprint=5.6, horse=10.6) zero the velocity (same as before)
- **Overshoot velocity correction**: On sample arrival, if display velocity points away from the new position (overshoot), velocity is zeroed
- **Saturating extrapolation**: Target uses asymptotic curve (τ=500ms) instead of linear, capping energy buildup
- **Max tracking**: Spring freezes after 3000ms without new sample (prevents runaway)
- **Dt clamping**: Individual spring steps clamped to 100ms to prevent instability from frame drops
- **Per-player state**: Each player gets an independent `PlayerInterpolator` instance managed by `PlayerPositionService`
- **Semi-implicit Euler**: Symplectic integrator (velocity-first) preserves energy better than explicit Euler

## Architecture

```
stores/player-position-service.ts (public API — singleton)
├── PlayerPositionService class
│   ├── pushSample(name, sample) — creates or updates per-player interpolator
│   ├── getCurrentPosition(name) → InterpolatedPosition | undefined
│   ├── getPositionAt(name, timestamp) → InterpolatedPosition | undefined
│   ├── getLastConfirmedPosition(name) → PositionSample | undefined
│   ├── getPhase(name) → 'idle' | 'tracking' | undefined
│   ├── getVelocity(name) → { vx, vz } | undefined
│   ├── resetPlayer(name) — reset interpolator state (e.g., portal crossing)
│   ├── removePlayer(name) — dispose single player's interpolator
│   ├── clear() — dispose all interpolators
│   ├── getPlayerNames() → string[]
│   └── size → number
└── Exported singleton: playerPositionService

stores/player-interpolator.ts (internal — per-player physics)
├── PlayerInterpolator class
│   ├── pushSample(sample) — updates attraction point, estimates velocity
│   ├── getDisplayPosition(now) → InterpolatedPosition | undefined
│   │   Runs spring step per frame:
│   │   - XZ: spring-damper pull toward last observation (attraction point)
│   │   - Y: exponential approach (~200ms to 95%)
│   │   - Yaw: shortest-path lerped over 200ms
│   └── reset()
└── No registry — PlayerPositionService manages the Map<string, PlayerInterpolator>

interpolation/interpolation.ts (pure math)
├── estimateVelocity(previous, current, dtMs)
├── springStep(displayPos, targetPos, displayVel, k, damping, dtMs) → { position, velocity }
├── lerpAngle(from, to, t) — shortest-path angular interpolation
├── SPRING_STIFFNESS = 25  (k, 1/s²)
└── SPRING_DAMPING = 10   (c, 1/s, ζ = 1.0)

navigation/live-navigation.ts (navigation context)
├── handleFoundPlayer → playerPositionService.pushSample + authoritative logic
├── handlePortalCrossing → playerPositionService.resetPlayer + re-push
├── fetchInitialPlayerPosition → playerPositionService.pushSample
└── stopNavigation → playerPositionService.removePlayer

navigation/nav-updates.ts (animation loop)
└── tick → playerPositionService.getPositionAt(name, now) for marker position

map/shop-map-dialog.ts (shop map context)
├── fetchPlayersAndUpdateCache → playerPositionService.pushSample for each player
├── startShopMapAnimLoop → playerPositionService.getPositionAt per marker
└── stopShopMapAnimLoop → playerPositionService.clear()

main.ts (wiring)
└── Injects playerPositionService into navigation and nav-updates deps
```

### Layering

```
 ┌─────────────────────────────────┐
 │  Consumers (nav, shop map, …)  │  ← sample at any time
 └────────────┬────────────────────┘
              │ getCurrentPosition / getPositionAt
 ┌────────────▼────────────────────┐
 │   PlayerPositionService         │  ← singleton, manages per-player state
 └────────────┬────────────────────┘
              │ internal Map<string, PlayerInterpolator>
 ┌────────────▼────────────────────┐
 │   PlayerInterpolator            │  ← spring-damper physics per player
 └────────────┬────────────────────┘
              │ springStep, estimateVelocity
 ┌────────────▼────────────────────┐
 │   interpolation.ts (pure math)  │  ← stateless functions
 └─────────────────────────────────┘
```

Any feature that needs a player's interpolated position calls `playerPositionService.getPositionAt(name, timestamp)`. The service lazily creates a `PlayerInterpolator` on the first `pushSample` and manages its lifecycle. Consumers never interact with `PlayerInterpolator` directly.

### Rendering Separation

Two distinct update paths prevent expensive DOM operations at 60fps:

- **On poll** (1000ms/5000ms): `updatePlayerMarker()` — creates the marker once (a dot and a view beam, `renderToElement()`), then only moves it and toggles its world class; updates authoritative distance/auto-advance calculations
- **On rAF** (~16ms): `marker.setLatLng()` + the beam's heading through the `--heading` custom property — moves and turns the existing marker without DOM reconstruction
- Whatever the navigation map draws from the player starts at the marker, not at the polled position: the line to the next stop is moved with the marker in the same frame (`placeMarker()`, ADR-065 §6)

The shop map's other players follow the same rule (`src/map/player-layer.ts`): each player keeps one map marker and one rim marker for as long as they are online. A poll only adds or removes players; every frame moves the markers (rim markers via `transform`) and shows the right one, with no DOM rebuilds or layout reads. The shop map shows only the shops of the current results (at most 300, overlapping ones grouped, ADR-043), so a pan or zoom animation moves a few hundred markers at most instead of every shop.

## Consequences

### Positive
- Player markers glide smoothly between polls instead of jumping
- **No phase transition seams** — eliminates the correction→extrapolation jump of Predictive Lerp
- **No overshoot** — critical damping (ζ=1.0) toward a fixed attraction point is mathematically guaranteed to converge monotonically
- **Direction changes handled naturally** — spring automatically adjusts, no discrete correction needed
- Works for all players on the shop map, not just the navigating player
- Minimal CPU: one rAF loop per context, `setLatLng` is a single CSS transform
- No new dependencies — reuses existing Leaflet, debug libraries
- Teleport/portal detection prevents visual glitches

### Negative
- Display lags ~0.5–1s behind actual player position (no predictive leading)
- Slight visual lag when player changes direction abruptly (spring needs ~400ms to converge)
- Semi-implicit Euler is less accurate than RK4, but adequate for visual interpolation
- Additional ~250 lines of code to maintain

### Neutral
- Max tracking (3s) means markers freeze if polling stops — same as previous behavior
- `PlayerPositionService` is a singleton but lightweight; interpolators for offline players are removed by consumers (`removePlayer` / `clear`)
- Spring constants (k=25, c=10) are critically damped — tuned to eliminate overshoot

## Testing

- **Unit tests** in `src/interpolation/interpolation.test.ts`, `src/stores/player-interpolator.test.ts` and `src/stores/player-position-service.test.ts` covering:
  - `springStep`: convergence, damping, dt clamping, stiffness scaling, axis proportionality
  - `estimateVelocity`: teleport rejection, speed validation
  - `lerpAngle`: wrapping, clamping, normalization
  - `PlayerInterpolator`: tracking convergence, seamless sample transitions, teleport snap, Y/yaw interpolation, freeze on timeout, reset, direction changes, **overshoot prevention** (player stops, reverses, polling sync mismatch)
  - `PlayerPositionService`: pushSample creation, getCurrentPosition/getPositionAt, case-insensitive names, removePlayer, clear, getPlayerNames, getLastConfirmedPosition, resetPlayer, getVelocity, getPhase, undefined for untracked players
- Integration tested via existing BDD scenarios (markers still render correctly)

## References

- Karamouzas, I., Geraerts, R., & Overmars, M. (2009). "Indicative routes for path planning and crowd simulation." *Computer Graphics Forum*, 28(8), 2085–2095. § 4.3: Attraction point model with force always > 0 unless at goal.
- Dead reckoning: Standard game networking technique (Gaffer On Games)
- Minecraft movement speeds: Sprint=5.6 b/s, Horse=10.6 b/s, Elytra=variable
- Nether coordinate ratio: ADR-008
