# Periodic Table

The 118 elements in Mendeleev's arrangement, with four ways to colour them: by category, by state at
a temperature you set, by electronegativity, and by the year each was discovered, with the gaps
Mendeleev left in 1869 and 1871 shown as the elements he predicted, under the names he gave them
in 1871. Point at a tile and a popup comes up over it while the panel above the transition metals
shows the element in full, with a Bohr model of its shells. In a headset it is the same DOM,
mirrored into one panel bent round the viewer, without the popup or the Bohr model, and the atom of
the element under the ray turns in three dimensions under the table. Point at the atom and squeeze
the grip, and it comes straight into that hand, at half its size, to look at from any side; let go
and it goes back under the table. The other hand cannot take it from the first. While you hold it,
the same hand's ray still points at tiles, and the atom in your hand changes with them. A session's
header has a Passthrough switch, an **FPS** button and a ×. The frame rate is off until FPS is
pressed, and no frames are counted while it is off.

## Running it

```
npm run dev        # http://localhost:5173/demos/periodic/
npm run build      # what `rush build` runs
```

On a laptop the page is all there is: no session can be opened, so no Enter button is shown and
three.js is never fetched, not even by the service worker. `?emulator` installs a headset in the
browser (IWER, with its dev panels) and the **Enter** button appears at the bottom; `?emulator=bare`
installs the runtime without the panels. `?touch` installs it with `justdom-xr`'s touch layer
instead, for a phone: a drag turns the head, a tap on a tile pins it, and two fingers pinch the view
in and out. On a phone `?emulator` installs the touch layer too.

While a session's table reads what a press changed and that takes it a moment, such as another view,
a line fills the card's border, and stays for a second at the least. That is the panel's update
indicator. The card is marked `data-xr-surface`, so its stylesheet gives the indicator and the
loading frame before it their colour, width and corners. `?indicator=` and one of `border`, `comet`,
`bar` and `glow` picks the look, `&delay=<ms>` is how long a change runs before the line shows, 200
by default, `&dim=<ms>` dims the old page after that long, and `?indicator=off` draws no indicator.
The check below and the site's clips use `off`, so that what they photograph does not depend on how
long an update took.

The panel is bent onto a cylinder about the viewer's head, so the columns at its sides face them as
the middle ones do and are no further away. `?curve=off` leaves it flat, to compare the two.

`node tests/xr-check.mjs` first builds the app for production and fails unless its service worker
precaches exactly the JS the page loads. It then loads the page alone in headless Chromium, which
can present nothing, and fails if the headset scene is fetched. Then it plays a session on the
emulated headset: it points the ray at iron's tile and checks that the inspector shows iron, that no
popup comes up and that nothing on the table has a transition to run, pins it with the trigger,
points at a tile at each edge of the curve, checks that the atom stands under the middle of the
table, that the grip with the ray on it brings it into the hand, that the hand holding it can still
point at a tile and that letting go puts it back, presses Discovery and the 1869 chip and checks
that the table counts 63 known elements with gallium's tile a predicted gap, checks that no frame
rate shows until the header's FPS button puts it up and that a second press takes it down, and
leaves by the ×. Last it enters and leaves a second session and fails if the renderer then holds
more geometries than after the first. `SHOTS=<dir>` also photographs the page and the session, and
`STACKS=1` prints a stack for anything the page throws. It drives the browser and the controller
through `justdom-xr/driver`; `CHROMIUM=<path>` points it at a Chromium other than the one it looks
for. A pull request that changes this app or a package it imports runs it, with the other apps'
checks, from `.github/workflows/driven.yml`.

## How it is put together

| File                      | What it is                                                                                                                                                                  |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/data/elements.ts`    | The elements, one line of figures each, and where each sits in the table. The electron shells are worked out from the configuration, so the two cannot disagree.            |
| `src/looks.ts`            | How a tile is coloured in each view: a plain function of the element and the view's settings, shared by the tiles, the popup, the inspector, the legend and the atom.       |
| `src/facts.ts`            | How the popup and the inspector write a figure: units, blanks and the one-line notes.                                                                                       |
| `src/store/TableState.ts` | The one store the page and the headset read: the view and its setting, the element under the pointer and the one pinned.                                                    |
| `src/store/pointer.ts`    | Where the pointer is: `hovered` at once, and `inspected`, which the inspector and the atom show, once a ray has settled.                                                    |
| `src/store/player.ts`     | The discovery view's Play: one timer that steps the year, more slowly in a session, which every control stops.                                                              |
| `src/components/`         | The table (`PeriodicTable`), its tiles, the popup, the inspector with its Bohr model, the header with the views and their sliders, and the legend.                          |
| `src/xr.ts`               | The session: makes the renderer with the controller and hand models from `justdom-xr`'s `inputModels()`, and the Enter button.                                              |
| `src/components/Scene.ts` | The scene: the panel, a backdrop, lights, the cursors, the frame rate and the atom.                                                                                         |
| `src/components/Atom.ts`  | The atom in three dimensions: nucleons as one instanced mesh, electrons as another, running round tilted shells. Everything is made once, and a frame only writes matrices. |
| `src/placement.ts`        | Where the panel and the atom stand, in plain numbers, shared with `tests/xr-check.mjs`.                                                                                     |

The table is one element, so a session mirrors it into one panel, and everything on it reaches the
headset the way it reaches the mouse. A tile is a `<button>`: its `pointerenter` sets the hovered
element through `src/store/pointer.ts`, which mounts the popup over it and fills the inspector, and
its `click` pins it. A ray sends the same events, so neither needs to know about the headset. The
tile's `:hover` rule lifts it on the page; in a panel justdom-three rewrites that rule to answer its
ray too, and one more rule, on `[data-xr-hover]`, lifts the tile off the panel towards the viewer
with `translateZ`.

The temperature and year sliders are drawn from `<div>`s rather than `<input type="range">`, so that
a ray can drag them: a press captures the pointer and the moves are read off the track. The
discovery view plays its years on a timer, since the page's animation frames stop while a session
has the display.

The setting under the header and the legend under the table differ from view to view, and each is
built once for all four views: a change of view shows one view's version and hides the others with
`display: none` (`src/components/shownIn.ts`). Taking the old ones down and building the new put
that work on the frames after the press: on a Quest 3 the 95th percentile frame of a switch was 12
ms, against 7 ms now. The new view still shows about 1.2 s after the press. A view recolours and
relabels every tile, the panel cannot re-read all of that in the share of each frame it has, and
after a second the panel reads the rest in one long frame and draws (`MAX_COMMIT_WAIT` in
`packages/three/src/elements/portal/portalPump.js`).

The table's narrow layouts are container queries on `#table`, not media queries on the window. On a
phone the columns keep a width a finger can hit and scroll sideways, and the inspector docks at the
bottom of the screen. A session lays `#table` out at a wide window's width on any device, so a
phone's session shows the same table a laptop's does.

A session changes four things, each of which would otherwise be work for the panel on every frame or
every tile the ray crosses:

- the popup is not mounted, since the inspector and the atom show the same element;
- the inspector and the atom follow the ray only once it has rested 150 ms on one tile, so a sweep
  across the table changes them once, where it ends;
- nothing on the card has a CSS transition, so a change of view lands in one step rather than as
  half a second of fades on 118 tiles;
- Play steps 5 years four times a second, not 2 years every 60 ms;
- the inspector has no Bohr model, since the atom under the table shows the same shells, and the
  panel would build a node for every electron again for each tile the ray rests on.

The figures are the usual reference values, rounded; `src/data/elements.ts` says which are predicted
and how a blank is written.
