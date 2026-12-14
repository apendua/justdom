# justdom-three-ui

The widgets a panel is made of, for panels that have to work in a room as well as on a page: a
dropdown, a keyboard, a scrolling window with a bar, and the frame rate readout every headset app in
the demos wears.

All of it is ordinary DOM. [`justdom-core`](./core) builds the trees and
[`justdom-signal`](./signal) keeps them current, which is what lets the same widget be a control on
a flat page and a control in a scene: a [`justdom-three`](./three/) portal mirrors elements, so
anything built out of elements can be pointed at with a ray.

```
npm install justdom-three-ui justdom-three justdom-core justdom-signal three
```

`justdom-three`, `justdom-core`, `justdom-signal` and `three` are peer dependencies. Only the
diagnostics panel reaches for three.js; the three widgets are DOM and nothing else, and work on a
page with no scene anywhere near them. A page that bundles only them carries none of three.js
either: what they ask of `justdom-three` they ask of `justdom-three/page`, which imports none of it,
and the package says it has no side effects, so a bundler leaves the diagnostics out of a page that
does not use them. `src/pageWidgets.test.js` holds the widgets to both.

## Nothing here ships colours

Every widget is dressed in class names the caller supplies, one per part, each a source of a class
name such as `className` or `stylesheet` returns. The structure is the shareable half: a panel's
dropdown has to look like that panel. What each class has to _do_, `position: relative` here,
`overflow: hidden` there, `cursor: pointer` on anything meant to be a ray target, is on the
`Classes` typedef beside each widget and listed below, because those few are load-bearing rather
than decorative.

## Dropdown

A native `<select>` cannot work in a scene: `<option>` has no CSS box to mirror, and the list the
browser pops up is chrome rather than DOM. `dropdown(props)` is one built out of ordinary elements:

```js
import { dropdown } from "justdom-three-ui";

dropdown({
  options: () => outputs.get().map(({ id, name }) => ({ value: id, label: name })),
  selected: () => chosen.get(),
  onSelect: (value) => chosen.set(value),
  classes: { root, trigger, caret, menu, option, optionSelected },
  placeholder: "Choose…",
});
```

| Prop          | What it is                                                                                                                       |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `options`     | An array of `{ value, label }`, or a getter of one, read reactively: the open menu follows a list that changes under the player. |
| `selected`    | A getter of the chosen value, read reactively.                                                                                   |
| `onSelect`    | Called with the value of the row pressed.                                                                                        |
| `classes`     | See below.                                                                                                                       |
| `placeholder` | Shown on the trigger when nothing in `options` is selected.                                                                      |
| `caretMarks`  | What the caret says when the menu is open and when it is shut; `["▲", "▼"]` by default.                                          |

| Class            | Requirement                                                                                                                                                                                                    |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `root`           | The positioning context the menu is placed against: `position: relative`.                                                                                                                                      |
| `trigger`        | The closed control, naming whatever is chosen. Needs `cursor: pointer` to be a ray target.                                                                                                                     |
| `caret`          | Optional. The open/closed mark.                                                                                                                                                                                |
| `menu`           | The list. Must be positioned and stacked above, `position: absolute; z-index: 1`, and out of the flow, or opening it resizes the panel it hangs off. `top: 100%` or `bottom: 100%` decides which way it opens. |
| `option`         | One row.                                                                                                                                                                                                       |
| `optionSelected` | Optional. Added to the row that is chosen.                                                                                                                                                                     |

In a scene the `menu` class is what pushes the open menu clear of the surface it covers and gives it
a ray blocker of its own, so a ray landing between two rows stops at the menu rather than pressing a
button a few millimetres behind it; [Paint order](./three/css#paint-order) says what that costs and
why. The menu is mounted when it opens and unmounted when it closes, and it closes on a click
anywhere else in the panel, scoped to the panel through `getPortalRoot`, so the mouse click that is
busy pressing the trigger on the page behind does not also close it. The panel is looked up per
click, not once when the menu opens.

## Keyboard

The system keyboard cannot reach a panel either: it is not even the browser's, it is the
compositor's. `keyboard(props)` is one you press with a pointer, with a phone's layout, which is the
right one for a board you point at: four rows, no function row, no arrows, no chording modifiers,
every key either typing or changing what the board types next.

```js
import { keyboard } from "justdom-three-ui";

keyboard({
  classes: { root, row, key, keyActive },
  onKey: ({ key, code, shiftKey }) => {
    if (key === "Backspace") {
      typed.set(typed.get().slice(0, -1));
    } else if (key.length === 1) {
      typed.set(typed.get() + key);
    }
  },
});
```

| Prop            | What it is                                                                                                                                                                                             |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `onKey`         | Called with a `KeyPress` for every key that types something. Modifiers are not reported; they arrive as flags on the press that follows.                                                               |
| `classes`       | `root`, the whole board; `row`, one row; `key`, one key, which needs `cursor: pointer` to be a ray target; `keyActive`, optional, added to a modifier key while it is engaged.                         |
| `layout`        | The one layout the board always shows, as an array of rows of `KeyboardKey`. `MOBILE_LAYOUT` by default, or whichever of `MOBILE_LAYOUT` and `numericLayout` the field asks for when `field` is given. |
| `field`         | A getter of the field being typed into, read reactively. The `field` on the target `justdom-three` hands a board's factory is exactly this. Ignored when `layout` is given.                            |
| `numericLayout` | What a numeric field gets. `NUMERIC_LAYOUT` by default.                                                                                                                                                |
| `repeat`        | How a held key repeats: `{ delay, interval }` in ms, `KEY_REPEAT_DELAY` (500) and `KEY_REPEAT_INTERVAL` (50) by default. `false` turns repeat off.                                                     |

A `KeyPress` is shaped like the `KeyboardEvent` it stands in for: `key`, `code`, `shiftKey`,
`ctrlKey`, `altKey`, `metaKey`, plus `capsLock` and `fnKey`. `code` is the physical key, `"KeyA"`,
`"Space"`, and is also on each key's element as `data-code`, which is what a test or an app that
lights a key up reaches for; it names the position, not the face, so a key showing its symbols face
still reports the code it was built with.

- A key types as it goes down, at its `pointerdown`, which is the trigger closing on it in a
  headset, and not at the click after the release, as a real key types under the finger. Held, it
  types the same press again after `delay` and every `interval` after that, until the pointer lets
  go, is cancelled or leaves the key. One key repeats at a time, the one pressed last. `enter` and
  `esc` type once, as does any key whose `KeyboardKey` says `repeat: false`; a modifier changes
  state as it goes down and never repeats. Only the primary button presses a key. Every key carries
  `KEY_ATTRIBUTE` from `justdom-three`, so a finger on a phone, in pointer mode or under `?touch`,
  presses a key as it lands and holds it until it lifts, rather than tapping it on the lift.
- `keyRepeat(options)` is the repeat on its own, for a board of your own:
  `hold(element, pointerId, type)` as a key types, `release(pointerId)` on that pointer's
  `pointerup` and `pointercancel` wherever they arrive, `leave(element, pointerId)` on its
  `pointerleave` of the key, `leave(element)` as the key is unmounted, and `stop()` before the next
  key types or as the board goes. The desk's keyboard in `apps/desk` is built on it.
- Digits and punctuation live behind the `?123` key, as on a phone: pressing it turns every key's
  symbols face, and `ABC` on the same key reads the way back. The view is sticky, unlike shift.
  Shift flips each view's faces and stays one-shot, released by the key it modified. Between the two
  views and shift, the whole printable ASCII set is never more than two clicks away, and a test pins
  that.
- The root and its rows are flex boxes, and each key gets the `flex-grow` its width calls for: 1 for
  a letter, 1.5 for shift, backspace and enter, 5 for the space bar, every row adding up to 10.
  Gaps, corners, colours and type are the caller's.
- The tree is built once and never changes shape: a state change moves a class name and the text
  inside a key. Switching between the letters and the number pad is the one time the tree is built
  again, since the two have no keys in common, and it happens only as the typing moves between a
  number field and a text one, starting the new board with nothing held.
- `MOBILE_LAYOUT` and `NUMERIC_LAYOUT` are exported, and a custom layout may use the modifiers the
  default one leaves out: caps lock, ctrl, alt, meta, fn.

### Following the field

Given `field`, the board follows the field being typed into the way a phone's keyboard does: a field
that asks for digits gets `NUMERIC_LAYOUT`, which is `<input type="number">` and any field whose
`inputmode` is `numeric` or `decimal`; `isNumericField(input)` is that test, exported. Every other
field gets `MOBILE_LAYOUT`. `NUMERIC_LAYOUT` is a phone's pad, four keys across: the digits, a minus
and a decimal point, with backspace, and `esc` and `enter` bottom left and bottom right.

```js
import { render } from "justdom-three";
import { keyboard } from "justdom-three-ui";

render(Scene, {
  panelOptions: {
    keyboard: {
      create: ({ onKey, field }) => keyboard({ classes, onKey, field }),
    },
  },
});
```

## Scrollable

In a scene, a list scrolls by itself: `justdom-three` makes anything that clips its overflow
draggable the moment it has more inside than fits. For a scrollbar's kind of control, visible,
precise, resting, there is `scrollable(props)`: arrows, a track and a thumb, built out of ordinary
elements like the dropdown.

<!-- snippet: skip -->

```js
import { scrollable } from "justdom-three-ui";

scrollable({
  classes: { root, viewport, bar, button, track, thumb, page },
  content: [$("ul", [...])],
  step: 48,
});
```

| Prop             | What it is                                                                                                        |
| ---------------- | ----------------------------------------------------------------------------------------------------------------- |
| `classes`        | See below.                                                                                                        |
| `content`        | The sources being scrolled, as `children` takes them.                                                             |
| `step`           | How far one press of an arrow moves the content, in px. A row's height is the number to reach for. 48 by default. |
| `marks`          | What the arrows say; `["▲", "▼"]` by default.                                                                     |
| `repeatDelay`    | How long an arrow must be held before it starts repeating, in ms.                                                 |
| `repeatInterval` | How often it repeats after that.                                                                                  |

| Class      | Requirement                                                                                                                                |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `root`     | Content and bar side by side: `display: flex` and a height.                                                                                |
| `viewport` | The window. Must hide its overflow; in a scene that is what makes the content below the fold stop being drawn and stop being a ray target. |
| `bar`      | The column the controls live in. Mounted only while there is something to scroll.                                                          |
| `button`   | An arrow. Needs `cursor: pointer`.                                                                                                         |
| `track`    | What the thumb slides in: `position: relative`, and tall enough to be worth pointing at.                                                   |
| `thumb`    | Positioned absolutely; `top` and `height` are written onto it as percentages of the track.                                                 |
| `page`     | Optional. The free track above and below the thumb, which jumps a window at a time. Positioned absolutely, and `cursor: pointer`.          |

The arrows scroll through `scrollElementByHand` rather than by writing `scrollTop`, which matters
only inside an immersive session: the page stops being rendered there, and the `scroll` event goes
with the rendering, so the write would go through, the portal would never hear about it, and the
thumb would slide down a list that stays where it was. A press is a hand's, so the panel shows the
new offset in the frame the press is in. Make the controls chunky: a ray is a blunter instrument
than a mouse.

## Diagnostics

A frame rate panel in the corner of the page measures the desktop preview, and the moment the
headset takes the display the page stops being drawn. This is the same reading, in the room. Two
pieces: an object holding what the readout knows and whether it is shown, and an effect that
measures and draws it.

```js
import { effects, effectsOnly, useEffects } from "justdom-signal";
import { children, getScene } from "justdom-three";
import { createDiagnostics, useDiagnostics } from "justdom-three-ui";

const App = effectsOnly((ctx) => {
  const diagnostics = createDiagnostics();

  useEffects(getScene(ctx), [
    effects(() => {
      useDiagnostics(ctx, diagnostics);
    }),
    children(/* the game */),
  ]);
});
```

`useDiagnostics(ctx, controls)` is an effect rather than something to mount because the panel adds
itself to the camera, which is already in the scene. Call it from any effect, the way `useFrame` is
called, and the surrounding computation owns the meter and the panel both.

`createDiagnostics(options?)` returns the controls; `{ visible: false }` starts the panel hidden,
`{ view: "timings" }` starts it on another view, and `{ place: "above" }` hangs it above the eye
line in the scene instead of below it (_What it draws_). The place is fixed for the controls' life,
and the controls carry it as `place`.

| Control        | What it is                                                                                                                                                                                                  |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `visible`      | A `Signal<boolean>`: whether the panel is drawn. Frames are counted either way, so a panel switched back on has the last minute of the frame rate to show; frame times are measured only while it is drawn. |
| `toggle()`     | Shows the panel, or hides it. What a button in the app's own panel calls.                                                                                                                                   |
| `view`         | A `Signal<"fps" \| "timings" \| "averages" \| "text">`: what the panel shows.                                                                                                                               |
| `nextView()`   | Shows the next view, after the last the first. What the panel's own switch calls.                                                                                                                           |
| `reading`      | A `Signal<Reading \| null>`: every two seconds, the frame rate, the mean frame times and the CPU's parts, and the last frame's draw calls, or null before there is one.                                     |
| `history`      | A `Signal<readonly Sample[]>`: the charts, thirty two-second bars, oldest first.                                                                                                                            |
| `averages`     | A `Signal<Averages \| null>`: mean, spread and worst frame of each measure over the last minute.                                                                                                            |
| `gpuSupported` | A `Signal<boolean \| null>`: whether the browser can time the GPU, or null before it has been asked.                                                                                                        |
| `ceiling`      | A `Signal<number>`: the display's rate, in fps, which full height on the frame rate chart means.                                                                                                            |

`diagnosticsButton(controls, className)` is the switch that shows and hides the panel, for an app's
own panel to carry: only the wording and the wiring are shared, and it wears the class name the app
supplies.

### What it draws

A card 27 cm across, a metre out, its tallest view's middle ten degrees left of straight ahead and
fourteen below it: below and left of the middle, clear of the top, where a page's heading is, and
below the eye line, where the eyes turn more easily than above it. A shorter view hangs from the
same bottom edge, so the switch stays where it was pressed. On a Quest it does not get in the way of
typing on a keyboard open under the panel it types into. `{ place: "above" }` turns it over the
horizon, ten degrees left and fourteen up, tilted down to the eye, for a scene whose own business is
below the eye line, such as a board on a table, that the card hung below would cover. Its views
still line up on the bottom edge, so a short one sits nearest the eye line. Over a light panel the
card's ground is darker in the scene than on the page. Along its bottom a switch names four views
and marks the one shown; a press anywhere on the switch shows the next:

- **FPS**: the frame rate, and a minute of history as thirty two-second bars, coloured as fractions
  of the display's own rate, since 72 fps is perfect on one headset and a quarter of the frames
  dropped on another. The display's rate is the one the session reports (`XRSession.frameRate`),
  read again at every readout, since a runtime may change it after the session starts. Where the
  session reports none, it is the highest rate the display has kept up, and it is measured again
  from the start whenever a session starts or ends, so the page's own rate before a session does not
  set the scale for the headset. The first readout after that counts frames from both sides and is
  left out, so such a session's first bar is drawn against 60 and the scale moves at the second,
  about four seconds in.
- **CPU/GPU**: what a frame costs on each side, in milliseconds, side by side, and a minute of bars
  for each, the CPU's chart over the GPU's. A bar is the two seconds' mean, and a tick above it is
  their slowest frame, which the mean would average away. Full height is a frame budget and a
  quarter, and the dashed line at four fifths of it is the budget; a bar or a tick past the top is
  held there, and the tick turns red. A CPU bar is stacked from four parts in fixed colours, named
  in a key under the chart: **mirror** (blue), the panels copying their DOM into the scene; **draw**
  (purple), `renderer.render()`; **callbacks** (teal), the frame callbacks; and **other** (grey),
  what is left. The CPU time is the scene's, less the readout's own, which the caption gives, and
  the four add up to it, as a bar's tick, the slowest frame, leaves the readout out too. A GPU bar
  is coloured by health, as the readings are. Where the browser cannot time the GPU, as in Safari,
  its reading says `n/a`.
- **AVG**: over the last minute, the mean, the standard deviation of single frames around it and the
  worst frame, for the frame rate, the CPU time and its parts, and the GPU time. The callbacks are
  split into **input**, rays from hands and pointers and the carries and drags they move, and
  **app**, the app's own `useFrame` callbacks and the rest of the frame's. The mirror's and the
  draw's labels carry the last frame's draw calls in brackets, the panels' own and all of them, as
  `mirror (6)` and `draw (38)`; a count hardly changes, so it gets no mean of its own. For the frame
  rate the mean is frames over time, the spread is of each frame's own rate and the worst is the
  slowest frame's. The means and worst frames of the frame rate, the CPU and the GPU are coloured as
  the charts are; the spread and the parts, which have no budget of their own, are not.

- **TEXT**: what getting text ready cost over the last minute, as the AVG view gives it, mean,
  spread and worst. A panel draws its text again, sharper, before the viewer is near enough to need
  it, a run at a time in what the frame has left
  ([text sharpness](/api/three/panels#how-sharp-the-text-comes-out)). **prep** is what that took in
  a frame, split into **draw**, drawing runs on their canvases, and **upload**, handing them to the
  GPU. Under **longest** are the longest single draw and the longest single upload of each two
  seconds. That work stops between runs when the frame's time is up and cannot stop inside one, so a
  run that takes several milliseconds is one that can drop a frame, whatever the budget. Drawing is
  what a worker could take off the frame; uploading has to stay where the GL context is. Text drawn
  in the update that shows it, such as a label whose content changed, is the mirror's and not
  counted here, and neither is what the GPU does with an upload after the call returns. The figures
  are what `textWork(ctx)` from `justdom-three` keeps.

The parts are where the time went, not where to look first: CSS animations and a panel's text are
the mirror's, since a panel samples and draws them, and drawing the panels, the readout's included,
is the draw's.

The times are [`frameTimingOf`](/api/three/rendering#what-a-frame-costs)'s, and need a scene
`render()` made; outside one the timings stay `--`. The panel is faint, so the room can be read
through it, and dark enough that the reading is legible.

- **It lets rays through, but for its switch.** It is projected through a portal with
  `{ opaqueToRays: false }`, the option this widget is the reason for, and the switch is a control
  on it, so it alone takes a ray.
- **It draws over the scene rather than in it.** Anything nearer in the same direction would hide
  it, which is the honest answer for a thing in the room and the wrong one for an instrument, so the
  panel is in the [HUD layer](/api/three/panels#layers): it draws after the rest of the scene, every
  world panel and every overlay, such as a game's menu, over a cleared depth buffer. Only another
  HUD panel nearer than it can hide it, as HUD panels hide one another the way panels do.
- **It counts frames whether or not it is being drawn, and times them only while it is.** Counting
  frames is a few sums in a callback the renderer was making anyway. Timing them reads the clock at
  each end of a frame, of each of its phases and of each piece of charged work, and the GPU one
  query a frame, so the switch turns that off with the drawing: a hidden readout costs what a scene
  without one does, but for the count. Shown means `visible`, whichever view is up and, on the page,
  whether or not the chip's card is open. A panel switched back on has the frame rate's whole
  minute; its timings keep what they had and miss the hidden stretch, so after a hide the CPU and
  GPU rows on AVG cover fewer frames than the caption's seconds.

### In an emulator

A session the emulator draws into a browser tab shows the readout on the page instead, where the
card in the scene would be a few pixels across, sit wherever the camera's corner lands and ignore a
pinch. `justdom-xr`'s emulators offer a place for it (`pageHud` from `justdom-three`): the touch
layer's top row, between **Exit** and **Tilt**, and the top left corner of the window with IWER's
panels. `?emulator=bare` offers none, so a script's photograph stays as it was. While a session runs
and a place is offered, `useDiagnostics` mounts the readout there as ordinary DOM, and in the scene
otherwise, the page's own scene before a session included.

On the page the readout is a chip, dressed as the emulator's buttons are, with the frame rate in its
band's colour and the chart's newest twelve bars. A tap on it opens the card under it, and another
closes it. The card is the one the HUD projects, built by the same function and reading the same
controls, so its views, its switch and its colours are the HUD's. `visible` and `toggle()` show and
hide the chip and the card together, as they do the HUD. Whether the card is open is the page's
alone: the page keeps it in `localStorage` under `justdom-diagnostics-open`, and it starts closed.
The page blurs and darkens what is behind the card, which is as see-through as in the room, and
draws it at the scale the place asks for (`PAGE_HUD_SCALE`): four fifths in the touch layer on a
screen shorter than 500 px. A press on the chip leaves the keyboard's focus where it was, since in
the desktop emulator Space and Enter are the app's. In a top row too narrow for the whole chip, its
bars give way first. With no portal there is no panel's work for the caption to count, only the
meter's own.

Anything comparing photographs of a scene should put the panel down first, through
`visible.set(false)`: the reading is a live number, and freezing the clock is not enough, since the
timestamps it counts come from the session's frame callbacks rather than from the page's.

### Keeping it out of its own numbers

The panel measures the scene it is drawn in, so it keeps its own cost small and counts it apart:

- **It changes little.** Its tree is built once per view and never changes shape. The frame rate
  bars are full height and squashed with a `transform`, and coloured with an inline
  `backgroundColor`: a matrix write and a uniform. The CPU/GPU bars are stacked by height instead,
  in whole px: a panel reads the place of every transformed box again whenever its text changes, and
  when the readings changed twice a second the hundred and twenty transformed bars and ticks of the
  two charts cost the readout 0.9 ms a frame on the emulated headset, against 0.3 ms stacked by
  height and about 0.1 ms for the FPS view.
- **It changes at most once every two seconds.** The readings, the bars and the averages are all
  re-read every `SAMPLE_MS`, in the same frame, so each view commits once per two seconds and
  re-rasterizes its text once, in fixed widths so that a two-digit number and a three-digit one put
  the unit in the same place.
- **It waits its turn.** Its portal has the lowest `priority` in the scene's shared budget, so it
  gets frame time only after every other panel has had its share.
- **It does not count itself.** Its portal is an `instrument`, so its work goes to the frame
  timing's `instrumentMs` rather than its `mirrorMs`, and so does the meter's own frame callback.
  The CPU/GPU caption shows that figure. What three.js spends drawing the panel is inside
  `renderer.render()`, which no account can split, so it is in the draw part, and its draw calls are
  in the draw's count. The GPU time is the whole frame's, the panel's draws included.

`createFrameMeter(options)` is the arithmetic on its own, with no three.js, no DOM and no signals.
It counts against the timestamps the frame callbacks carry rather than a wall clock, so a session
that stops being drawn reports the frames it got. `frame(time, costs?)` takes the frame's timestamp
and, where the scene measures them, the frame timing's record. Every `sampleMs` it hands out a
`Reading`, the `Sample` history with a new bar and the `Averages` over `averageMs`, all in the same
frame, and it allocates nothing per frame. `chartCeiling(peak)` snaps a reading to the rate the
display is evidently running at (60, 72, 80, 90, 120, 144). `SAMPLE_MS` (2000), `SAMPLE_COUNT` (30)
and `AVERAGE_MS` (60000) are the meter's period, the chart's length in bars and the averages'
window. `READOUT_MS` is `SAMPLE_MS` under the name it had when the reading had a period of its own.

## Real examples

[`apps/todo`](https://github.com/apendua/justdom/tree/develop/apps/todo) scrolls its list with
`scrollable` on the page and in the headset alike, and dresses the keyboard the portal offers its
text field; [`apps/castle`](https://github.com/apendua/justdom/tree/develop/apps/castle) picks an
audio output with the dropdown and carries the diagnostics button in its own panel;
[`apps/euclid`](https://github.com/apendua/justdom/tree/develop/apps/euclid)'s toolbar uses the
dropdown too.
