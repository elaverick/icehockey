# Ice Hockey — Arcade League

A fast, colourful top-down arcade ice hockey game inspired by the energy and readability of 1990s sports games. Built as a static HTML5 browser game with PixiJS 8 as its renderer and a Canvas2D fallback.

## Play

No build or installation step is required. Run the included Node static server:

    npm start

Open http://localhost:4173.

PixiJS 8.23.0 is loaded from jsDelivr. The 8-direction player sprite atlas and puck are pixel-art assets stored locally in assets/players.png and assets/puck.png. The player atlas includes alternating skating strides, shooting, checking, hit-reaction and knockdown poses for both teams. If the PixiJS CDN is unavailable, the local Canvas2D renderer keeps the game playable.

## Arena art

The rink uses a generated, repeatable pixel-art ice-scuff tile, plus spectator and advertising-board strips derived from the arena concept artwork. These are rendered as separate world-space layers: crowd seating behind translucent glass, a sponsor fascia with a yellow kickplate facing the ice, and the textured playing surface. The arena geometry gives the camera physical space to reveal those layers as play moves towards the boards.

Files are stored in `assets/arena/`:
- `ice-tile.png` — repeating ice surface texture.
- `crowd-strip.png` — 384×16 spectator seating strip, tiled at native pixel size horizontally and vertically across the stands.
- `boards-strip.png` — 512×18 advertising fascia, tiled at native pixel size horizontally; the strip is centred within the side-board face.

The crowd and advertising artwork is repeated rather than stretched, preserving the original pixel density as the camera moves around the rink.

## Match format

- Portland Pioneers (red and cream) vs Oslo Icebreakers (blue and gold).
- Six players per team on the ice: five skaters and a goalie. Each side has two reserve five-skater lines available for injury replacements.
- Three periods, five displayed minutes each.
- The clock runs at 4× speed, so each period lasts 75 seconds in real time.
- Teams switch ends between periods.
- Goals trigger a short celebration and a centre-ice restart.
- Icing and two-minute minor penalties are included as light arcade rules.
- The game opens on the ice with both full teams in position.

## Controls

| Action | Keyboard | Gamepad |
|---|---|---|
| Skate | WASD / arrow keys | Left stick / D-pad |
| Sprint with puck | Hold Shift | Left shoulder |
| Pass / change player | Hold Enter to aim and release to pass when the controlled skater has the puck; tap Enter without possession to cycle through your active skaters by current distance to the puck | A / Cross or Y / Triangle; hold and release to pass with possession, press to cycle players without it |
| Shoot / check | Hold Space to aim; release shoots with the puck or checks without it | Hold X / Square or right trigger; release shoots with the puck or checks without it |
| Pause | Esc | Start |
| Restart after final horn | R | — |

The current build is single-player against the computer. Player-two controls are deliberately not wired up yet; the input layer is kept separate so local multiplayer can be added later.

## Gameplay notes

- Player selection follows the puck automatically. Without possession, Enter cycles active skaters from nearest to furthest from the puck; the order is recalculated on every press so it follows changes in player positions and puck location.
- Passing and shooting use the player's current skating/aim direction.
- Aim guidance appears only while the pass or action control is held; a green target marks a pass that has snapped to a teammate.
- The shared action control shoots when the controlled skater has possession and attempts a body check otherwise.
- The lower HUD displays only the currently controlled Portland skater's name, shirt number, position, line and health.
- Players track health, skating speed, feistiness and individual aggression towards each opponent. Health is spent while sprinting with the puck and when checked, and recovers slowly when off the puck.
- A check reduces health: above 80% a player can resist; below 80% they lose the puck but stay standing; at or below 60% they are knocked down, with lower health increasing recovery time. At zero health they are injured and replaced by a same-position reserve where one is available.
- A teammate receiving a loose puck immediately becomes the controlled skater.
- Skating, puck handling and checks are tuned for responsive arcade play.
- The camera tracks the puck with smooth following and rink-edge clamping.
- Nets sit on the goal lines, with a playable end-zone between each net and the end boards; skaters can move behind the goals.
- Goals are awarded only when the puck crosses the goal line between the posts.
- The puck uses a dedicated pixel-art sprite and square-pixel trail to match the players.
- A check away from the puck can result in a two-minute minor; the offending skater sits out while their team is shorthanded.
- A long, untouched dump from the defensive half that crosses the centre red line and the opposing goal line is called icing.

## Development and tests

    npm test
    npm run test:e2e
    npm run test:all

The Node test suite covers deterministic gameplay rules. Playwright runs browser-level checks for the opening teams, movement, passing, shooting, scoring, pause/resume and period changes. The opening-game screenshot and failure traces are saved under test-results/. GitHub Actions runs both suites on pushes and pull requests to main.
