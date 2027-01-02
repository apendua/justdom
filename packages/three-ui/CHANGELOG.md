# Change Log - justdom-three-ui

This log was last generated on Sat, 02 Jan 2027 11:21:45 GMT and should not be manually modified.

## 0.10.9
Sat, 02 Jan 2027 11:21:45 GMT

_Version update only_

## 0.10.8
Fri, 01 Jan 2027 00:12:32 GMT

_Version update only_

## 0.10.7
Thu, 31 Dec 2026 15:23:25 GMT

_Version update only_

## 0.10.6
Thu, 31 Dec 2026 09:24:03 GMT

_Version update only_

## 0.10.5
Tue, 29 Dec 2026 21:24:44 GMT

_Version update only_

## 0.10.4
Tue, 29 Dec 2026 18:49:37 GMT

_Version update only_

## 0.10.3
Sun, 27 Dec 2026 13:24:54 GMT

_Version update only_

## 0.10.2
Thu, 24 Dec 2026 10:05:00 GMT

_Version update only_

## 0.10.1
Sat, 19 Dec 2026 20:44:30 GMT

_Version update only_

## 0.10.0
Mon, 14 Dec 2026 21:51:51 GMT

### Minor changes

- The diagnostics readout takes a place in a headset: createDiagnostics({ place: "above" }) hangs it above the eye line, for a scene whose business is below it

### Patches

- The scrollable widget's arrows and track scroll with scrollElementByHand, so the panel still settles a press's scroll in the frame the press is in.

## 0.9.0
Sun, 13 Dec 2026 22:46:19 GMT

### Minor changes

- Diagnostics: the CPU's time in four parts (mirror, draw, callbacks, other) with draw counts, taller timings charts scaled to 1.25 frame budgets, and frame timing measured only while something holds it (FrameTiming.panelsMs is now mirrorMs; charge takes an account name)
- The diagnostics readout in a headset is half as big again and hangs below the eye line, down and to the left, so its rows read without rolling the eyes up and it no longer covers a page's heading.
- The diagnostics readout updates its readings and averages once every two seconds, with the bars, instead of twice a second
- An emulated session shows the diagnostics readout on the page, next to the emulator's buttons, instead of in the scene
- The diagnostics panel has a fourth view, TEXT: what the panels' prepare pumps spend drawing and uploading text each frame, and the longest single draw and upload of the last minute, read from justdom-three's textWork(ctx)

### Patches

- The diagnostics readout takes the display's rate from the XR session, and measures it again when a session starts or ends
- The diagnostics panel shows its two text readings on a line each, at a size that can be read in a headset.
- Line up the diagnostics readout's averages columns on every row

## 0.8.0
Tue, 08 Dec 2026 22:07:01 GMT

### Minor changes

- The diagnostics readout gains a switch that steps through the frame rate, the CPU and GPU time of a frame with the panels' part of the CPU's, and the mean, spread and worst frame over the last minute; controls.fps is replaced by controls.reading and history holds Sample bars

## 0.7.8
Thu, 03 Dec 2026 21:54:43 GMT

_Version update only_

## 0.7.7
Tue, 01 Dec 2026 23:48:04 GMT

_Version update only_

## 0.7.6
Fri, 27 Nov 2026 17:43:14 GMT

_Version update only_

## 0.7.5
Sat, 21 Nov 2026 12:50:12 GMT

_Version update only_

## 0.7.4
Sat, 21 Nov 2026 08:02:16 GMT

### Patches

- Draw the frame rate readout in the HUD layer, so a game's menu drawn as an overlay no longer hides it

## 0.7.3
Fri, 20 Nov 2026 23:50:03 GMT

_Version update only_

## 0.7.2
Fri, 20 Nov 2026 20:16:14 GMT

_Version update only_

## 0.7.1
Thu, 19 Nov 2026 21:16:06 GMT

### Patches

- The diagnostics panel draws as an overlay panel, so a nearer panel no longer draws over it, and it no longer walks its subtree every frame

## 0.7.0
Wed, 18 Nov 2026 18:47:41 GMT

### Minor changes

- a finger on a touch screen presses a key (KEY_ATTRIBUTE) as it lands and holds it until it lifts, in pointer mode and under ?touch; keyboard keys carry the attribute

## 0.6.0
Sun, 15 Nov 2026 10:04:51 GMT

### Minor changes

- keyboard types a key at its pointerdown and repeats it while held; adds keyRepeat, the repeat prop and KeyboardKey.repeat

### Patches

- The scrollbar's thumb stays inside its track while a phone's elastic overscroll takes scrollTop past either end

## 0.5.1
Thu, 12 Nov 2026 13:53:02 GMT

_Version update only_

## 0.5.0
Wed, 11 Nov 2026 23:41:15 GMT

### Minor changes

- The three peer range is now >=0.185.0 <0.188.0: CI tests both ends, and three before 0.185 fails the SVG plugin's fill rule

### Patches

- The dropdown's menu and the scrollable's bar are mounted with justdom-core's when(), with no change in behaviour

## 0.4.3
Tue, 10 Nov 2026 21:23:39 GMT

### Patches

- Other justdom packages are now required with a caret range (^x.y.z) rather than an exact version, in dependencies and peerDependencies alike.

## 0.4.2
Tue, 10 Nov 2026 20:13:58 GMT

_Version update only_

## 0.4.1
Mon, 09 Nov 2026 22:53:55 GMT

_Version update only_

## 0.4.0
Thu, 05 Nov 2026 23:28:58 GMT

### Minor changes

- Reference justdom-signal/dom from the entry point, so an app gets the element's events for on() without declaring __EVENT_MAP__ itself

## 0.3.8
Wed, 04 Nov 2026 20:25:47 GMT

_Version update only_

## 0.3.7
Tue, 03 Nov 2026 22:19:23 GMT

_Version update only_

## 0.3.6
Mon, 02 Nov 2026 22:24:26 GMT

### Patches

- The README is a short overview that links to the guide and the API reference on justdom.dev, which now hold what it used to say; its stale claims about peer dependencies and old package names are fixed
- The DOM peer dependency is justdom-core, the name the DOM package now publishes under

## 0.3.5
Fri, 30 Oct 2026 14:51:18 GMT

### Patches

- `drawOnTop` leaves a material that draws no colour alone, so a diagnostics panel no longer turns off the depth test of a panel's depth quad

## 0.3.4
Sun, 18 Oct 2026 19:57:45 GMT

_Version update only_

## 0.3.3
Tue, 06 Oct 2026 21:11:09 GMT

_Version update only_

## 0.3.2
Sun, 04 Oct 2026 19:35:47 GMT

### Patches

- The dropdown and the scrolling list take what they need of freedom from @apendua/freedom/page, and the package is marked free of side effects, so a page that bundles them no longer carries three.js

## 0.3.1
Sat, 03 Oct 2026 19:51:46 GMT

_Version update only_

## 0.3.0
Fri, 02 Oct 2026 14:14:43 GMT

### Minor changes

- keyboard() takes the field it types into and follows it: a number field (or inputmode numeric/decimal) gets the new NUMERIC_LAYOUT, overridable with numericLayout. isNumericField and NUMERIC_LAYOUT are exported.

### Patches

- dropdown and scrollable ask which panel they are in when a click or release arrives rather than once when they mount, so a widget whose element a portal takes or releases while it is open is scoped correctly.

## 0.2.8
Sat, 26 Sep 2026 15:05:41 GMT

_Version update only_

## 0.2.7
Thu, 24 Sep 2026 14:56:56 GMT

_Version update only_

## 0.2.6
Sat, 19 Sep 2026 16:40:06 GMT

### Patches

- Do not end an XR session over a ResizeObserver loop notice, and stop scrollable's observer causing one

## 0.2.5
Sat, 12 Sep 2026 17:18:36 GMT

_Version update only_

## 0.2.4
Fri, 11 Sep 2026 15:31:13 GMT

_Version update only_

## 0.2.3
Sun, 06 Sep 2026 21:40:37 GMT

_Version update only_

## 0.2.2
Fri, 04 Sep 2026 22:51:18 GMT

_Version update only_

## 0.2.1
Thu, 03 Sep 2026 07:23:24 GMT

_Version update only_

## 0.2.0
Tue, 01 Sep 2026 20:21:51 GMT

### Minor changes

- The frame rate readout is now the useDiagnostics(ctx, controls) effect rather than the Diagnostics(ctx, controls) component: call it from any effect instead of handing it to use(). The panel, the meter and the visible switch behave exactly as before.
- Remove the RxJS dependency. `withModifier` in `dropdown` and `keyboard` is `flatMap` over an `observable()`, with the `distinctUntilChanged` deleted rather than ported -- both were a boolean out of a node, whose equality cutoff already said it. The dead `@import {Observable} from "rxjs"` lines in `scrollable` and both `diagnostics` modules went with it.
- Mount entity effects instead of piping operators. just(valueOrFactory, effects), store(data, effects) and useEffects(value, effects) take arrays of EntityEffect — (entity) => void functions run as Effects while the entity stays mounted — in place of MonoTypeOperatorFunction arrays. just is cold now: a subscription is a mounting, built on subscribe and torn down on unsubscribe, and a factory first argument is run per subscription, at mount time — the share/ReplaySubject idempotence guard is gone, and sharing a mounting among subscribers is memoize's job (stylesheet keeps its sharing explicitly, through a Derived). set/on/attr/data/style/effectMap/children/copy/makeInteractive/layoutEffects become effect factories; effects(fn) is the identity; a plain lambda is a valid entry; justdom's $ loses its defer, since a cold just gives every subscriber its own element by construction. Errors: a mounting failing on the way in fails synchronously to whoever is subscribing (hydration mismatches are caught before subscribe returns); later failures end the mounting through the error channel. Constructing a store with one operator gets ~50% faster; piping these factories onto an RxJS observable no longer works — mount them instead.
- Decouple public types from RxJS: inputs are typed Subscribable, outputs Source; new @apendua/signal/rxjs subpath exports rx() as the explicit crossing into RxJS pipelines. No runtime change.

### Patches

- The diagnostics panel mounts itself on `just(getCamera(ctx), [...])` rather than piping the `camera(ctx)` observable that freedom no longer exports. No behaviour changes.
- The three peer range becomes a floor rather than a window: >=0.180.0 in place of ~0.180.0, so anyone already on 0.180 stays supported while this package is built and tested against 0.185.1. Nothing in its own API moves.
- The diagnostics panel's frame callbacks are registered with freedom's new `useFrame(ctx, fn)` rather than `use(animate(ctx, fn))`. No behaviour changes.

## 0.1.1
Tue, 25 Aug 2026 07:15:20 GMT

_Initial release_

