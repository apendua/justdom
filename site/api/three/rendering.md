# Rendering and sessions

`render()` owns the renderer, the scene, the camera and the WebXR session. The tree it is given
reads them through the context it hands down, and `createXRButton()` builds the button that starts a
session. The [guide](/guide/rendering-a-scene) shows the shape of a scene; this page lists every
option.

## Rendering

`render(fn, options)` owns the `WebGLRenderer`, the scene, the camera, resize handling, and — when
the device supports it — the WebXR session lifecycle. The tree it is given decorates that scene
rather than producing one. `getCamera(ctx)`, `getScene(ctx)`, `getXRSession(ctx)`, `size(ctx)`,
`controllers(ctx)` and `useFrame(ctx, fn)` read from the context it hands the tree, through the
`createProperty` context mechanism the rest of this monorepo's stack shares.

| Option                  | Default                                         | What it does                                                                                                                                                                                                                                              |
| ----------------------- | ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `container`             | the window                                      | The element to draw in. The canvas is put in it, fills its content box and follows it as the page lays it out again. See [Size](#size).                                                                                                                   |
| `camera`                | `{ fov: 70, near: 0.1, far: 20 }`               | The flat camera's vertical field of view in degrees and its near and far planes in metres. A session draws with the headset's cameras, which take only the near and far planes from it.                                                                   |
| `renderer`              | none                                            | Parameters for the `WebGLRenderer`, laid over `render()`'s default `powerPreference: "high-performance"`. All of three's `WebGLRendererParameters` but `canvas`, `context` and `antialias`, which is the option below.                                    |
| `antialias`             | `true`                                          | The renderer's antialiasing.                                                                                                                                                                                                                              |
| `foveation`             | `0`                                             | Fixed foveation for the headset's layer, 0 to 1.                                                                                                                                                                                                          |
| `presentingOnly`        | `false`                                         | Draw, run `useFrame` and pump portals only while a session is presenting. For a page with a flat interface of its own.                                                                                                                                    |
| `pointer`               | `false`                                         | The mouse, and a finger on a touch screen, as one more controller between sessions; `{ look: "orbit" }` also turns the camera on a drag that starts on nothing. See [Pointing with the mouse](./input#pointing-with-the-mouse).                           |
| `portalBudget`          | three tenths of a frame, clamped to 1.5 to 8 ms | Milliseconds of each frame every portal in the scene shares for mounting and settling content and taking closed panels down; a number or a getter read at the top of every frame. See [Loading, budget and updates](./panels#loading-budget-and-updates). |
| `portalPlugins`         | none                                            | Element plugins for every portal; `svgElements()` from `justdom-three/svg` is the one so far. See [Element plugins](./panels#element-plugins).                                                                                                            |
| `panelOptions`          | none                                            | What every panel starts from. See [Panel defaults](./panels#panel-defaults).                                                                                                                                                                              |
| `createControllerModel` | none                                            | Something to draw on a controller's grip space.                                                                                                                                                                                                           |
| `createHandModel`       | none                                            | Something to draw on a tracked hand's space. See [Hands](./input#hands).                                                                                                                                                                                  |
| `onBeforeRender`        | none                                            | Called with the renderer before each draw.                                                                                                                                                                                                                |
| `onAfterRender`         | none                                            | Called with the renderer after each draw.                                                                                                                                                                                                                 |

`useFrame(ctx, fn)` runs `fn` once a frame, on the session's frame loop while one is presenting. Use
it rather than `requestAnimationFrame`: once a session has the display the page stops being rendered
and the page's own animation frames stop with it, so a `requestAnimationFrame` loop stands still.
Under an emulator the page is presenting _and_ still rendering, so both work there and the
difference only appears on a headset.

While the WebGL context is lost no frame runs: `useFrame` callbacks, `onBeforeRender`,
`onAfterRender` and the portals' budget all stop, and start again once the browser gives the context
back. Safari on a phone takes it away when the page goes to the background or the screen locks. A
clock kept in `useFrame` sees one long gap between two frames, as it does after a hidden tab. The
draw after a resize, and a drag's picture of what it carries, are skipped while the context is lost.

`RendererContext` is the property behind `useFrame` and the once-a-frame events below; it is
exported so a test can mount a scene without a renderer: `RendererContext.set(ctx, {})` is enough
for a frame callback to be registered and never called. `runFrame(renderer, time, frame)` runs one
frame for such a renderer — the renderer's frame stream, then every `useFrame` callback, as
`render()`'s loop does before the late callbacks and the draw — so a test can see a carry follow the
hand or a panel mount.

### Size

Without a `container` the canvas is the window's inner size and the page puts `renderer.domElement`
where it likes, which is what a headset app wants. With one, `render()` puts the canvas in the
element as a block, sizes it to the element's content box and follows it with a `ResizeObserver`,
and takes it out again when the renderer goes. The element needs a size from the page's layout,
since the canvas takes the size it is given.

On every resize the size, the device pixel ratio, the camera's aspect and `size(ctx)` are read and
set together, and the scene is drawn again at once, so a resize never shows a cleared canvas. A
change of the pixel ratio alone, such as a window dragged to a screen of another density, is read at
the next resize. Nothing changes while a session is presenting, since the headset's layer has its
own size, and the size is read again when the session ends, so a resize during a session is not
lost. The session's end also puts back the camera's `fov` and `zoom` as they were when the session
started, since the headset's projection overwrote them. A resize outside a session leaves both
alone, so a pinch zoom or a zoom the app set survives it.

### Entering and leaving a session

`createXRButton(renderer, options)` builds the Enter AR / Enter VR button and sets the session up
the way the scenes here expect. It is the package's own button, `createSessionButton`, rather than
three's `ARButton` or `VRButton`: it keeps three's ids and wording, so anything selecting
`#ARButton` / `#VRButton` or reading the label works unchanged, records the session only
synchronously, and gives up the focus the click left on it once the session starts, so the first
`Enter` typed in the session does not press it and end the session. `button.js` says what three's
buttons get wrong.

| Option         | Default  | What it does                                                                                                                                                                                                                                                                                                               |
| -------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ar`, `vr`     | none     | The `XRSessionInit` for each mode. `hand-tracking` and `local-floor` are added as optional features unless the options below say otherwise, and a VR session asks for the default features `xr.js` lists.                                                                                                                  |
| `anchor`       | `true`   | Re-anchor the `local` origin to the first trustworthy viewer pose (`anchorToViewer`).                                                                                                                                                                                                                                      |
| `frameRate`    | `"high"` | Ask the runtime for its fastest rate; `"mid"`, a number in Hz, or `false` to leave the default (`requestFrameRate`).                                                                                                                                                                                                       |
| `offerSession` | `false`  | Let the browser offer the session from its own chrome, from a state of rest only.                                                                                                                                                                                                                                          |
| `autoEnter`    | `false`  | Ask for the session as soon as the button is built, where the platform hands the page an activation to spend (an installed PWA on Horizon OS). The button is built and returned either way.                                                                                                                                |
| `crashPanel`   | `true`   | A throw out of the frame loop, an uncaught exception or an unhandled rejection ends the session and writes the error, stack and all, onto the page, where it can be read on the headset. The panel's Copy button puts it on the clipboard, or selects it where it may not.                                                 |
| `handTracking` | `true`   | Ask for the `hand-tracking` feature. See [Hands](./input#hands).                                                                                                                                                                                                                                                           |
| `htmlInCanvas` | `false`  | Ask for the `html-in-canvas` feature, which keeps the canvas's own subtree laid out and painted during the session, so that an element drawn into the canvas goes on firing `paint`. The Quest Browser grants it only with its "WebXR experiments" flag on. See [Elements the browser draws](#elements-the-browser-draws). |

**Ending a session from inside it.** The system menu ends a session, and so does `end()` on the
session itself, which is how a control in the room — a power button on a desk, the × on a menu card
— lets the player leave with a press rather than through the headset's own menu:

```js
import { getXRSession } from "justdom-three";

getXRSession(ctx)?.end();
```

`getXRSession(ctx)` is reactive and null between sessions. A page mounted before there is a renderer
to ask reads the session from `xrSession` in `justdom-xr/session` instead, which the scene writes:
through `enterSession(getXRSession(ctx))` in minesweeper, Euclid, Knights, the todo app and the
desk. `apps/minesweeper`'s × and `apps/desk`'s power button both call `end()` on the session that
signal holds.

The parts of `createXRButton` are exported for an app that builds its own button:
`requestFrameRate(renderer, preference)`, `anchorToViewer(renderer)`, `installCrashPanel(renderer)`
with `CRASH_PANEL_ID`, `createUnsupportedButton(mode)` for a platform with no session to offer, and
`createSessionButton(renderer, { mode, init, offerSession, autoEnter })`. Such an app asks for
`local-floor` as an optional feature of its session, AR included, as `createXRButton` does:
`anchorToViewer` measures upright in it, and in a session without it the anchor falls back to
`local`, which IWER leaves tilted when a session is entered with the head tipped.
`suppressSessionOffers()` is for a page that mounts three's own buttons; `xr.js` says what hazard it
closes.

### Elements the browser draws

Five helpers are for a scene that shows an element the browser draws itself, with
[HTML-in-Canvas](/guide/html-in-canvas), beside or instead of a mirror. `canDrawHtmlInCanvas()` says
whether the browser can: it needs both `texElementSubImage2D` on WebGL2 and `requestPaint` on the
canvas, which Chrome has with no flag from 157. `drawInCanvas(canvas, element)` makes the element a
drawable child of the canvas (`content="drawable"` on the canvas, `drawable` on the element) and
asks for a `paint`; the function it returns takes both attributes off again, the canvas's once no
drawable child is left, and leaves moving the element out to the caller.
`createElementTexture(renderer, element)` returns `{ texture, upload, dispose }`: `texture` is a
three `ExternalTexture`, and `upload()` draws the element's latest picture into it with
`texElementSubImage2D`, at the element's size in device px, allocating the storage again when that
size changes. Its rows run from the element's bottom, as three's own uploads do, unless
`texture.flipY` is `false`. three's own `HTMLTexture` (r185 to r187) uploads with
`texElementImage2D`, which Chrome 157 no longer has. `paintedElement(event, element)` says whether a
`paint` event lists that element among those whose picture changed, so that `upload` has something
new to draw: before the first such paint there is no picture, and an upload throws. In an immersive
session a headset browser such as the Quest's stops painting the page, so the canvas fires no
`paint`. `createXRButton(renderer, { htmlInCanvas: true })` asks for the `html-in-canvas` feature,
which keeps the canvas's subtree painting. The Quest Browser grants it only with its "WebXR
experiments" flag on. `htmlTextureMaterial()` is the unlit, see-through material for that texture.
`texElementSubImage2D` writes RGBA8, which the GPU does not decode from sRGB, so a plain material
shows every colour lighter than the page drew it; this one decodes it in the shader. The desk's
texture mode and the showcase's `?panels=texture` both use them.

### What a frame costs

`frameTimingOf(ctx)` is the record of what the frames of the scene `ctx` is under cost, and null
outside a scene `render()` made. Making it measures nothing: `measure()` starts measuring and
returns the function that stops it, and with more than one caller the last to stop it stops it.
While nobody holds it, the loop and the code that charges work check one flag and read no clock.
While somebody does, the CPU side is measured, a clock read at each end of a frame, of each of its
two phases and of each piece of charged work. The record is written over in place at the end of
every measured frame, so read it inside a frame callback, where it holds the frame before:

```js
import { useEffect } from "justdom-signal";
import { frameTimingOf, useFrame } from "justdom-three";

const timing = frameTimingOf(ctx);
if (timing) {
  useEffect(() => timing.measure());
  useFrame(ctx, () => {
    console.log(timing.cpuMs, timing.drawMs, timing.draws);
  });
}
```

| Field          | What it holds                                                                                          |
| -------------- | ------------------------------------------------------------------------------------------------------ |
| `measuring`    | Whether anybody holds `measure()`.                                                                     |
| `cpuMs`        | From the top of the frame callback to `renderer.render()` returning, plus charged work between frames. |
| `cpuFrames`    | How many frames have been measured, so a reader can tell a new frame from one it has seen.             |
| `mirrorMs`     | The panels copying their DOM in (their budget, observers, animation clocks, text and draw flushes).    |
| `instrumentMs` | The part spent by panels with `instrument: true`, and by whatever else charges itself to it.           |
| `inputMs`      | Rays from controllers, hands and the mouse, and the carries and drags that follow them.                |
| `appMs`        | The frame callbacks (`useFrame`, `frames(ctx)`), less the work charged inside them.                    |
| `drawMs`       | `renderer.render()`, less the work charged inside it.                                                  |
| `draws`        | The last `render()`'s draw calls, as `renderer.info` counts them: each eye in a session.               |
| `mirrorDraws`  | How many of `draws` were the panels' own materials.                                                    |
| `gpuMs`        | The latest GPU time to come back, or `NaN`. Only while something holds `measureGpu()`.                 |
| `gpuFrames`    | How many GPU times have come back, so a reader can tell a new one from the last one again.             |
| `gpuSupported` | Whether the browser can time the GPU, or `null` until `measureGpu()` has been held for a frame.        |

- **The accounts and the phases do not overlap.** Work charged inside a phase is taken out of it, so
  `cpuMs` less `mirrorMs`, `instrumentMs`, `inputMs`, `appMs` and `drawMs` is what is left: the
  loop's own work, such as the world matrices brought up to date before the rays are cast.
- **Work between frames counts towards the next frame.** A mutation observer's callback runs between
  frames and delays the next one, so it is added to that frame's `cpuMs` as well as its account. An
  app's own event handlers between frames are counted nowhere.
- **The GPU is timed only while asked.** `measureGpu()` returns the function that stops it, on the
  same terms as `measure()`, and a frame is timed only while it is measured as well. One
  `EXT_disjoint_timer_query_webgl2` query wraps each frame, from a pool of `GPU_QUERY_COUNT` (6),
  and its result is read a few frames later. A result the GPU reports as disjoint is dropped, and a
  frame that finds every query still waiting goes untimed. Safari offers no such query, and neither
  do some mobile browsers.
- **Nothing allocates per frame.** The record is written in place, and the query pool is made once,
  and again only after a lost context comes back: the loss takes the extension and the queries, so
  the pool is dropped on `webglcontextrestored` and the next frame enables the extension again.
- **`charge(account, ms)`** adds time to `"mirror"`, `"instrument"` or `"input"`. An instrument that
  measures in its own frame callback charges that callback with it, as the diagnostics readout does.
- **A `render()` inside the render resets the count.** `draws` is what `renderer.info` holds after
  the scene's `render()`, and three.js starts that count again at each `render()`, so a mirror or a
  portal drawn through a render of its own leaves only the frame's last render's draws.
