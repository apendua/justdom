# justdom-xr

What every app with a headset session repeats, kept in one place: the emulated headset behind
`?emulator`, the phone's touch layer over it behind `?touch`, the offer of a session to a page that
can have one, `justdom-three`'s theming mode behind `?theming` and its outlines mode behind
`?outlines`, whether the platform can present at all, the session a page reads for the controls that
only make sense in a headset, and what a scene draws round the panels: the backdrop, and the
controller and hand models.

```
npm install justdom-xr justdom-three justdom-signal three
```

`justdom-three`, `justdom-signal` and `three` are peer dependencies, so the app and this package
share one copy of each; the emulator's `iwer` and `@iwer/devui` are dependencies. The package has
six entries for a page and no index, so that an app importing one does not pull in the others. The
emulator brings IWER and its dev UI with it, over half a megabyte, and is meant to be imported
lazily, as is the touch layer; the offer and the session import nothing from three.js, so a page can
load them before it knows whether it will ever make a scene; the scene entry and theming import
three.js and `justdom-three`, and belong in the chunk that makes the scene. A seventh entry, the
driver, is for the apps' check scripts and runs in Node.

## `justdom-xr/emulator`

```ts
const query = new URLSearchParams(location.search);
if (query.has("emulator")) {
  const { install } = await import("justdom-xr/emulator");
  install({ devUI: query.get("emulator") !== "bare" });
}
```

`install(options)` puts an emulated Quest 3 in an ordinary browser and returns the `XRDevice`. It
forces IWER's runtime in, since a desktop browser has a `navigator.xr` of its own that supports
nothing and IWER would otherwise step aside for it. It also leaves the device on `window.xrDevice`,
which is how the apps' check scripts drive the headset and controllers in headless Chromium.

| Option   | Default | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| -------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `devUI`  | `true`  | Draws IWER's panels over the page, and offers a HUD a place on it (`pageHud` in `justdom-three`) in the window's top left corner, which the panels leave free. `?emulator=bare` is the apps' convention for leaving them out, for a script that sets the poses itself or photographs the scene. Without them both controllers start turned half round, pointing away from the scene, so that no ray reaches anything until a script aims one, and a HUD stays in the scene. |
| `keyMap` | IWER's  | Moves the dev UI's controllers to other keys, by hand and by the dev UI's name for the input (`thumbstick-up`, `trigger`, `squeeze`, `pose`, …). The defaults are WASD, the arrow keys and Q/E/R, so a game that listens to those on a desktop gets every press twice in the dev UI's play mode.                                                                                                                                                                            |

Installing it also answers WebGL's three clear-state queries from a shadow kept by `clearColor`,
`clearDepth` and `clearStencil` (`src/clearState.js`). IWER reads them around its own clear every
frame, and each read is a pipeline sync that stalls the emulated session for as long as the GPU
takes to finish the frame. Nothing on a headset runs it.

The emulated session reports no `frameRate`. IWER's would be the emulated Quest's nominal rate, 120
once `requestFrameRate` has asked for the fastest, while its frames come from the window's
`requestAnimationFrame` at the monitor's rate. `supportedFrameRates` and `updateTargetFrameRate`
stay.

Import it lazily, as above, so that it lands in a chunk of its own, named `emulator-<hash>.js`. A
service worker that precaches the app should leave that chunk out; `minesweeper` and `todo` do it
with `globIgnores: ["**/emulator-*.js"]`.

## `justdom-xr/touch`

```ts
import { install } from "justdom-xr/emulator";
import { installTouch } from "justdom-xr/touch";

installTouch(install({ devUI: false }), {
  buttons: [{ label: "Throw", code: "Space" }],
});
```

`installTouch(headset, options)` puts a phone's touch screen in front of the emulated headset, so a
headset app can be played on a phone. It puts a layer over the page while a session is up, and only
then, so the page's own buttons, the one that starts the session among them, are tapped as they
always are. It learns of the session by wrapping the emulated `navigator.xr.requestSession`, so call
it after `install` and before the page asks for a session. `offerHeadset` does both for `?touch`.

Safari on an iPhone draws the page behind its status bar and its floating bottom bar, where nothing
`position: fixed` can reach, the session's canvas included. So while a session is up the layer also
covers the page there with the colour of the scene's `Backdrop`, or black without one.

A finger on the scene aims the right controller through the pixel it landed on, from just behind the
eye, as it lands, and presses nothing yet. The first finger down drives the right controller. It is
undecided until it does one of the first four things here, or until a second finger makes the two a
pinch:

- **Key.** If, 2 frames after it lands, the ray is on a key (an element marked with `KEY_ATTRIBUTE`
  from `justdom-three`, as every key of `justdom-three-ui`'s `keyboard` is), the finger presses the
  trigger at once where it landed and holds it until it lifts, as a phone's keyboard takes a finger.
  The key goes down under the finger and repeats while it is held. It is never a look or a long
  press: a move drags the ray with the finger, and a key held still stays held.

- **Look.** Moving more than 10 CSS px from where it landed turns the head: the scene follows the
  finger, by the angle the screen shows over that many pixels, and the head never tips past 1.4 rad
  up or down. A look presses nothing, and parks the controller at once.
- **Tap.** Lifting within 10 px pulls the trigger where the ray rests: at once, or 2 frames after
  the finger landed if it lifted sooner. It comes up 2 frames later, and 2 frames after that the
  controller is parked again. A finger that lands while the last press is still running its frames
  waits for the controller, behind any finger already waiting, so keys typed quickly one after
  another all type: once it is parked, the finger aims as if it had just landed if it is still on
  the screen and undecided, and runs its tap if it has lifted as one. A look or pinch it became
  while it waited presses nothing. Its 400 ms toward a hold count from when it has the controller,
  not from the touch, so a finger that waits is never a hold by then and a key under it still goes
  down.
- **Hold.** Staying within 10 px for 400 ms (`HOLD_MS`) keeps the ray where the finger landed,
  presses nothing yet, buzzes the phone for 15 ms (`HOLD_BUZZ_MS`), as a phone does for a long
  press, and puts up a magnifying glass 150 px across (`LOUPE_PX`) beside the finger, above it or,
  near the top of the screen, to the side with more room. The glass shows what the finger covers,
  1.5 times as large (`LOUPE_ZOOM`), with a crosshair where the ray rests: the landing point while
  the finger is a hold, and the finger itself once the hold drags. Its rim (`LOUPE_RIM`) is white
  while the finger holds and turns blue as the hold becomes a drag and the trigger goes down. An app
  sets another look, or shows the glass only while it carries something, with `configureLoupe` from
  `justdom-xr/loupe` (below). Safari on iOS has no `navigator.vibrate`, so there the layer ticks the
  phone through a near-invisible native switch laid over the scene, adapted from
  [`ios-haptics`](https://github.com/tijnjh/ios-haptics)' `hapticDrag`: the touch starts on the
  switch, and at the hold the switch shifts under the finger, so Safari flips it and ticks at the
  finger's next move, however small. Safari tracks the switch only as the touch moves, so a finger
  that stays dead still after the hold gets no tick. A second finger landing before the hold calls
  the tick off. The switch's own `click`, `input` and `change` do not bubble to the page. Whether it
  ticks depends on the iOS version and the phone's settings. The glass goes as the finger lifts. It
  copies its piece of the scene's canvas in a frame callback of the session that runs after the
  app's, every frame while it shows and never while it is hidden; where the scene draws nothing, as
  in AR, it shows the page's background colour, unless the app gives another. An app whose finger
  moves something that is not under it, such as a thing carried above the finger, points the glass
  at that thing with `focusLoupe` from `justdom-xr/loupe`, a module of its own so that importing it
  does not pull the touch layer into the app's main chunk. `focusLoupe({ x, y })` takes a point of
  the page, in CSS pixels, and `focusLoupe(position, renderer.xr.getCamera())` a point of the world,
  which the glass projects through that camera at every frame it copies. The glass still stands
  beside the finger, the crosshair marks the app's point, and the next hold, `focusLoupe(null)`, or
  a world point behind the camera shows the ray again. A point given before the finger holds is
  dropped. It has `data-xr-loupe`, with `data-state` set to `hold` or `drag` while the finger holds,
  for a test or a script that looks for it. That is whether the finger holds, not whether the glass
  is in sight: it stays out of sight until its first copy, a frame after it is due, and with
  `auto: false` (below), or on a hold that did not start on a draggable with `auto: "draggable"`,
  until the app gives a point, so its `display` tells whether it shows, and so does `loupeShown`
  from `justdom-xr/loupe`, a frame sooner. The layer cancels the browser's own long press, so a hold
  selects none of the page and opens no menu. What the finger does next decides the press:
  - **Drag.** Moving more than 10 px from where it landed pulls the trigger where the finger landed,
    and a finger that only jitters in place never gets that far. So does the app's `carryHold()`
    (`justdom-xr/loupe`, below), for a hold that has not moved. From 2 frames after the trigger the
    ray follows the finger, the head stays where it is, and the lift, or the browser's cancel, lets
    the trigger go and parks the controller 2 frames after. A trigger stays down for 2 frames at the
    least, however soon the finger lifts, so the app sees the press. This is what drags a panel's
    rows, cards and handles, and `drag()`'s things.
  - **Long press.** Lifting within 10 px, from a hold the app has not carried, presses the grip:
    grip down, 2 frames, grip up, 2 frames, parked. That is the right button on a panel, a
    `contextmenu`.

  A hold never turns the head. A hold the browser cancels presses nothing.

- **Second key.** A second finger that lands while the first is down aims the left controller. If, 2
  frames after it lands, its ray is on a key, it holds the left trigger there until it lifts, as the
  first finger does with the right, whatever the first is doing. One lifted sooner still taps the
  key, and one that lands while the left controller's last press is running its frames waits for it,
  in a queue of its own. So two keys can be held at once, and each comes up as its own finger lifts.

- **Pinch.** A second finger that lands on no key while the first is undecided or looking zooms the
  view as the page's pointer does: spreading the fingers twice as far apart draws the view twice as
  large (the tangent of half the vertical field of view goes inversely with the spread), between 20°
  (`MIN_FOVY`, the narrowest `justdom-three`'s pointer zooms to as well) and the headset's own 90°.
  A pinch cancels the first finger's tap and hold, and turns nothing. It ends when either finger
  lifts, and the one left does nothing until it lifts too, though another that lands on a key
  presses it. The zoom stays where the pinch left it. A tap's and a hold's ray, and a look's turn
  for each pixel, follow the field of view, so they work the same at any zoom.

A second finger on no key is ignored while the first is holding or dragging, and a third is ignored
while the second holds a key. While the first two pinch, or the second was ignored, a third that
lands on a key presses it. Unlike the page's pointer, the layer cannot move a held thing nearer or
further with a pinch: the thing hangs off the emulated controller, and the layer could only move it
by moving the controller into the view. The limits (`HOLD_MS`, `SLOP_PX`, `PITCH_LIMIT`, `MIN_FOVY`)
are `justdom-three`'s, re-exported here. Parked, both controllers sit under the head, turned with
it, pointing at the floor, so neither model nor ray is in the view. Aimed, a controller draws no
beam and no cursor either: `installTouch` clears `showPointing` in `justdom-three`, since the finger
is the pointer. `installTouch` sets `ipd` to 0, so the session is drawn from the head and a ray from
the head lands on the pixel touched. The session ending hides the layer, lets go of the trigger and
the grip, parks the controllers at once, forgets the fingers and zooms back out to the headset's own
field of view.

**Tilt**, in the top right corner, turns the head with the phone as well, as a window onto the room,
and the drag still turns it past where an arm will reach. It is off until tapped, since iOS hands a
page the phone's orientation only once a tap has asked for it.

**Exit**, in the top left corner, ends the session. The layer covers the whole screen while a
session is up, the page's own button for ending it included.

Between them, the layer offers a HUD a place on the page (`pageHud` in `justdom-three`): the middle
of the top row, what it holds centred between the two buttons. On a screen shorter than 500 px, a
phone on its side, it keeps to the left, right after **Exit**, so that what hangs under it leaves
the middle of the view to the scene, and asks for a card at four fifths of its size
(`PAGE_HUD_SCALE`). A touch on what a HUD mounts there is the page's, not the scene's: it neither
aims the controller nor loses its click. `PAGE_HUD_BUTTON` is the dress of the row's buttons, for a
HUD's own control to wear. The [diagnostics readout](/api/three-ui#diagnostics) puts its chip and
card there.

| Option    | Default | What it does                                                                                                                                                                                                   |
| --------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `buttons` | none    | The app's desk keys, as a row of buttons along the bottom: `{ label, code, hold }`. A touch sends `keydown` and `keyup` for `code`, the `KeyboardEvent.code`, at once, or with `hold` the `keyup` on the lift. |
| `pitch`   | `-0.45` | Where the head looks when the layer starts, in radians above the horizon. The default looks down at a table in front of the player.                                                                            |

The buttons go through the desk's own keys rather than calling into the app, so a touch does what
the key does. An app whose every control is a panel or a thing in the scene passes none.

The touch layer imports three.js, which splits three's core into a chunk of its own,
`three.core-<hash>.js`, shared with the scene's chunk, and `justdom-three/limits`, which lands in a
small `limits-<hash>.js` chunk the same way. It also reads `isHandOnKey` and `isHandOnDraggable`
from `justdom-three/page`, whose flags can land in a `flags-<hash>.js` chunk shared with the
scene's, and offers `pageHud` from there, which can land in a `pageHud-<hash>.js` chunk the same
way. A service worker that precaches the app should leave these out with the emulator's:
`minesweeper` and `todo` add `"**/touch-*.js"`, `"**/three.core-*.js"` and `"**/limits-*.js"` to
their `globIgnores`, and `minesweeper`, whose build splits the flags and `pageHud` off, adds
`"**/flags-*.js"` and `"**/pageHud-*.js"` too.

## `justdom-xr/loupe`

```ts
import { effect } from "justdom-signal";
import { carryHold, configureLoupe, focusLoupe, loupeShown } from "justdom-xr/loupe";
import * as THREE from "three";

declare const carried: THREE.Object3D | null;
declare const renderer: THREE.WebGLRenderer;
declare const palette: { edge: string };

// Once, and again as the theme flips: the glass shows only while the app
// carries something, 2.2 times as large, in the app's colours.
configureLoupe({
  auto: false,
  zoom: 2.2,
  rim: palette.edge,
  background: "#ffffff",
  crosshair: false,
  shadow: "0 4px 16px #0006",
  grow: false,
});

// In the app's frame: the carried thing, or nothing.
if (carried) {
  focusLoupe(carried.getWorldPosition(new THREE.Vector3()), renderer.xr.getCamera());
} else {
  focusLoupe(null);
}
// Buttons for the other thumb come up with the glass. One pressed during a
// still hold picks the thing up first, and acts once its drag has started.
const turn = document.createElement("button");
turn.addEventListener("pointerdown", () => {
  carryHold();
});
effect(() => {
  turn.hidden = !loupeShown.get();
});
```

`focusLoupe(point, camera?)` points the `?touch` hold's magnifying glass (see the hold under
`justdom-xr/touch`) at another point than the ray's: a point of the page, `{ x, y }` in CSS pixels,
or, with the camera the session's scene is drawn with, a point of the world, projected through it at
every frame the glass copies. It lasts until the glass hides, and `focusLoupe(null)` goes back to
the ray sooner. It allocates nothing, so it can be called in every frame, and it is a module of its
own, so an app can import it at its top level without pulling in the touch layer.

`configureLoupe(options?)` sets how the glass looks and when it shows. Each call states the whole
look, so a field left out goes back to its default and `configureLoupe()` restores them all. It
applies at once, to a glass that shows too, so an app that follows a light and a dark theme calls it
again as the theme flips. The glass keeps its size and its place beside the finger.

| Option       | Default                          | What it sets                                                                                                                                                                                                                                                                                                                                                                      |
| ------------ | -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `zoom`       | `LOUPE_ZOOM`, 1.5                | How much larger it shows things                                                                                                                                                                                                                                                                                                                                                   |
| `rim`        | `LOUPE_RIM`                      | One colour for its rim, or `{ hold, drag }`, one while the finger holds and one once it drags                                                                                                                                                                                                                                                                                     |
| `background` | `null`, the page's `body` colour | What it shows where the scene draws nothing                                                                                                                                                                                                                                                                                                                                       |
| `crosshair`  | `true`                           | Whether a crosshair marks its middle                                                                                                                                                                                                                                                                                                                                              |
| `shadow`     | `LOUPE_SHADOW`                   | Its CSS `box-shadow`                                                                                                                                                                                                                                                                                                                                                              |
| `grow`       | `true`                           | Whether it grows into place, over 120 ms, as it shows                                                                                                                                                                                                                                                                                                                             |
| `auto`       | `true`                           | Whether every hold shows it. With `false` it shows only while a finger holds or drags and the app has given a point with `focusLoupe`, and hides once the app gives `null`, so in the frame the app lets go. With `"draggable"`, a hold that starts with its ray on something `drag()` would pick up with the trigger shows it as with `true`, and any other hold as with `false` |

`loupeShown` is a signal that is true while the glass shows, from the moment the hold brings it up,
a frame before it is in sight, until it hides. The layer sets it, and an app reads it. An app with
controls of its own beside a carry, such as buttons on the page for the other thumb, shows them
while it is true, so that they come up with the glass on a still hold, before the finger has moved
and the trigger has gone down.

`carryHold()` makes a still hold a drag where it is, as moving the finger past 10 px would: the
trigger goes down where the ray rests at the controller's next step, whatever `drag()` is on there
starts, and the glass shows the drag. It is for such a control pressed during a still hold, which
then acts on the thing once its drag starts. The finger's lift is then the drag's end, not a long
press. It returns whether the hold is a drag now, and so whether a trigger is going down, and does
nothing for a finger that is not a hold, a hold without a controller, or none.

## `justdom-xr/offer`

```ts
import { offerHeadset } from "justdom-xr/offer";

offerHeadset(() => import("./xr"), { touch: { pitch: -0.15 } }).then((xr) =>
  xr?.offerXR(board, menu),
);
```

`offerHeadset(scene, options)` offers the page a headset if it can have one. It first installs the
emulated headset the address asks for, with `installEmulator(options)`, `options.touch` being
`installTouch`'s options. Passing `touch` at all says the app's controls work on a phone. The
address picks the flavour (`emulatorFor(query, { touch, coarse })` is the rule on its own):

| Address           | Laptop                      | Phone (`(pointer: coarse)`) |
| ----------------- | --------------------------- | --------------------------- |
| `?emulator`       | IWER's panels               | the touch layer, if `touch` |
| `?emulator=devui` | IWER's panels               | IWER's panels               |
| `?emulator=bare`  | no panels                   | no panels                   |
| `?touch`          | the touch layer, if `touch` | the touch layer, if `touch` |

An app that passes no `touch` gets IWER's panels for `?emulator` on a phone too, and ignores
`?touch`, since its controls have not been tried on a phone. Then `offerHeadset` asks
`canPresent()`, and only then calls `scene`, a dynamic import of the module that makes the renderer
and the scene, and resolves to that module, or to null on a platform that cannot present. Nothing
here imports three.js, so on a laptop the page is the page and the scene's chunk, with three.js in
it, is never fetched.

If the emulator's chunk, the touch layer's or the scene's cannot be fetched because the page came
from a service worker's precache and a deploy has replaced the chunks it names, the page reloads
once a newer worker has taken it over, and at once if one already has. A page whose worker has not
been replaced has no newer page to reload into, so it waits rather than loops. Minesweeper, Euclid,
Knights, the todo app and the desk offer their sessions this way.

A page that offers its session another way, through `justdom-three`'s own Enter button, calls
`installEmulator(options)` before it renders, so `navigator.xr` is the emulator's by the time
three.js asks. It resolves once the headset is in, logs a chunk it could not fetch rather than
throwing, and reloads into a new deploy as `offerHeadset` does. Castle and the showcase do this,
each with `touch`.

## `justdom-xr/scene`

What the scene of a headset app repeats. It imports three.js and `justdom-three`, so import it from
the module that makes the scene, never from the page's entry.

- `Backdrop(color)` sets the view against one colour, shown while `backdropShown()` says so. In an
  `alpha-blend` session three clears the frame to transparent whatever `scene.background` says, so
  that the passthrough shows. The backdrop is a mesh with nothing to draw, first in the scene's
  order, whose `onBeforeRender` clears the colour again, opaque. In a session it clears the whole
  target once, at the first eye, straight after three's own clear, which a tiled GPU such as the
  Quest's can take as a fast clear; the later eye clears nothing. Anywhere else, or when the
  session's target has a scissor on, it clears each view alone, scissored to the camera's viewport
  and to any scissor in force, since a page may draw into part of its canvas. The depth buffer, the
  renderer's clear colour and its scissor are left as they were. A clear shades nothing, where the
  sphere it replaces (up to justdom-xr 0.7.9) shaded the whole view once more. Like
  `scene.background`, and unlike that sphere, the backdrop is neither fogged nor tone-mapped. A
  scene sets its `background` to the same colour for a VR session, where three honours it. On a
  phone, the touch layer also covers the page round the canvas with this colour.
- `inputModels(profiles?)` returns `createControllerModel` and `createHandModel` for `render()`'s
  options. Both read the WebXR input profiles when a controller or hand connects. With no argument
  they read them from three's default, the jsDelivr CDN, so a headset with no network draws neither.
  `profiles` names a copy of `@webxr-input-profiles/assets`' `dist/profiles` that the app serves
  itself, such as `` `${import.meta.env.BASE_URL}profiles` ``, resolved against the page's address;
  a service worker that precaches its `.glb` and `.json` files lets an offline headset draw them.
- `clientRect(element)` is the element's client rect, read again whenever the element is resized:
  called inside a panel's `effects`, it runs them again on each resize. A scale worked out from it
  follows the element when the window is resized during a session, rather than keeping the one it
  had as the session started.

- `sessionCanvas(renderer, { zIndex }?)` gives the canvas of the renderer `render()` emits to the
  session: it puts the canvas in the page, fixed over everything at `zIndex` (1 unless given), and
  shows it only between `sessionstart` and `sessionend`. A headset shows the page nothing while
  presenting, so this is for the emulator, where the session is drawn on the canvas. It returns a
  function that takes the canvas out again.
- `whilePresenting(ctx, render)` mounts what `render()` makes for as long as a session is
  presenting, and takes it down when the session ends. `render` runs again for the next session. It
  is for a panel: one kept up between sessions would go on mirroring the page into a scene nobody is
  looking at.

```ts
import { effects } from "justdom-signal";
import { dom, render } from "justdom-three";
import { clientRect, sessionCanvas, whilePresenting } from "justdom-xr/scene";

whilePresenting(ctx, () =>
  dom(ctx, board, [
    effects((o) => {
      const { width, height } = clientRect(board);
      o.scale.setScalar(boardScale(width, height));
    }),
  ]),
);

render(scene, { presentingOnly: true }).subscribe((renderer) => {
  sessionCanvas(renderer);
});
```

## `justdom-xr/theming`

```ts
import { followOutlinesQuery, followThemingQuery } from "justdom-xr/theming";

const query = new URLSearchParams(location.search);
followThemingQuery(query);
followOutlinesQuery(query);
```

`followThemingQuery(query)` turns on `justdom-three`'s `enableThemingMode()` when the query has
`?theming`, and returns what turns it off again, or null when the query did not ask. The panels then
follow rules edited, added or switched off in the browser's developer tools, which they otherwise
miss; [Theming mode](./three/tooling#theming-mode) says what it reads and what that costs. The apps
never turn it off, so it stays on for the life of the page.

`followOutlinesQuery(query)` is the same switch for `enableOutlinesMode()` and `?outlines`: every
panel outlines the elements that change, and the ones the mirror measures again for nothing.
[Outlines](./three/tooling#outlines) says how to read them.

This entry imports `justdom-three`, so import it only from a module that already does.

## `justdom-xr/session`

- `canPresent()` resolves to whether the platform can open an `immersive-ar` or `immersive-vr`
  session. Ask it before making a scene, a renderer or an Enter button, and after installing the
  emulator, which is what answers it in a desktop browser.
- `backdropColor` is a signal holding the CSS colour of the `Backdrop` the scene has mounted, or
  null. `Backdrop` writes it through `showBackdropColor(css)`, which returns the function that takes
  the colour back and leaves that of the last backdrop still up.
- `xrSession` is a signal holding the session the page is shown in, or null. The scene writes it,
  through `enterSession(getXRSession(ctx))` or `xrSession.set`, and the page reads it, since a page
  is mounted before there is a renderer to ask.
- `enterSession(session)` records a session starting or ending, and turns the passthrough off with
  it: every session starts in a room of its own.
- `passthrough` is the switch, `canPassThrough()` says whether the session can show the room and
  hide it again (only an `alpha-blend` one), and `backdropShown()` says whether an opaque backdrop
  should stand round the viewer: in a session, unless the room has been asked for and can be had.

The signals are module state, one set per page.

## `justdom-xr/driver`

What an app's `tests/xr-check.mjs` imports to drive a session on the emulated headset from Node,
through the device `install` leaves on `window.xrDevice`:

| Export                                         | What it does                                                                                                                                       |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `launch({ args })`                             | Chromium on SwiftShader, which is what draws a session with no GPU. `args` adds flags a check needs on top, such as a Blink feature.               |
| `frames(page, n)`                              | Waits for the page to draw `n` frames.                                                                                                             |
| `observeThree(page)`                           | Keeps the scenes and renderers three makes in `window.threeScenes` and `window.threeRenderers`.                                                    |
| `headPosition(page)`                           | The origin of the `local` space.                                                                                                                   |
| `aimAt(page, head, target)`                    | Points the right controller's ray through a point, while the left one stays turned away as `install` left it.                                      |
| `rotate(v, pitch, yaw)`                        | Turns a point on a panel into the scene by the panel's angles.                                                                                     |
| `press(page, button)`                          | Presses `"trigger"` or `"squeeze"`.                                                                                                                |
| `hold(page, button, 1 \| 0)`                   | Closes or opens a button, for a drag.                                                                                                              |
| `check(ok, what)`, `finish()`, `closeAll(...)` | The tally, the exit code and the teardown.                                                                                                         |
| `precache(build, root)`                        | Builds an app with its own Vite and says which chunks its service worker precaches and which the page loads, for a check that holds the two equal. |

It is in `driver/` rather than `src/`, since it runs in Node and never in a page. It imports
`playwright-core`, an optional peer dependency, so a project that runs a check installs it beside
`justdom-xr`. It launches the Chromium at `/opt/pw-browsers/chromium-1194`, or the one `CHROMIUM`
names. Minesweeper's, the desk's, Euclid's and Knights' checks use it, by hand.

## Tests

`npm test` in the package, or `rush build --to justdom-xr`, runs `node --test` over `src`: the
session's rules, `canPresent` against a stubbed `navigator.xr`, the offer against a stubbed
platform, service worker and emulator, the touch layer's look, tap, hold, drag, long press and
buttons against a stand-in headset under jsdom, the controller and hand models' addresses against a
stubbed `fetch`, `clientRect` against a stand-in `ResizeObserver`, the clear-state shadow against a
stand-in WebGL context, and which queries `followThemingQuery` and `followOutlinesQuery` take.
`install` itself needs a browser, and is exercised by the apps' own check scripts, as is the driver.
Minesweeper's also plays a session through `?touch`, with a long press, a tap and a tap on the ×.
