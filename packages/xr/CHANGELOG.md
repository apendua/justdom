# Change Log - justdom-xr

This log was last generated on Sat, 02 Jan 2027 11:21:45 GMT and should not be manually modified.

## 0.12.1
Sat, 02 Jan 2027 11:21:45 GMT

_Version update only_

## 0.12.0
Fri, 01 Jan 2027 22:15:52 GMT

### Minor changes

- An app can show controls of its own with the touch layer's magnifying glass through the loupeShown signal, and make a still hold a drag with carryHold

## 0.11.1
Fri, 01 Jan 2027 00:12:32 GMT

_Version update only_

## 0.11.0
Thu, 31 Dec 2026 15:23:25 GMT

### Minor changes

- The touch layer's magnifying glass can show for a hold that starts on something drag() would pick up with the trigger, and for no other, with configureLoupe({ auto: "draggable" })

### Patches

- On an iPhone, the strips behind Safari's bars show the backdrop's colour during a phone session instead of the page

## 0.10.0
Thu, 31 Dec 2026 09:24:03 GMT

### Minor changes

- On iOS, the touch layer ticks the phone through a near-invisible native switch, adapted from ios-haptics' hapticDrag, at the first move of a finger after it becomes a hold.
- The touch layer's hold shows a magnifying glass beside the finger, in place of the ring under it
- The touch layer puts a ring under a finger as it becomes a hold, filled and following the finger once the hold drags, so a phone without navigator.vibrate (Safari on iOS) shows when a squeeze or a drag can start.
- An app can set how the touch layer's magnifying glass looks and whether it shows only while the app carries something, with configureLoupe
- Cursors are drawn only in a session, and the ?touch emulator hides the beams and cursors through the new showPointing signal

## 0.9.1
Tue, 29 Dec 2026 21:24:44 GMT

_Version update only_

## 0.9.0
Tue, 29 Dec 2026 18:49:37 GMT

### Minor changes

- On the touch layer a second finger holds a second key (KEY_ATTRIBUTE) with the left controller, so two buttons can be held at once in a session on a phone. A pinch starts 2 frames after the second finger lands, once it is known to be on no key

### Patches

- The touch layer presses sooner and keeps up with quick taps: a key goes down 2 frames after the finger lands, where it took 8, and a tap holds the controller for 6 frames, where it took 12, so taps no longer queue behind each other

## 0.8.4
Sun, 27 Dec 2026 13:24:54 GMT

_Version update only_

## 0.8.3
Thu, 24 Dec 2026 10:05:00 GMT

_Version update only_

## 0.8.2
Sat, 19 Dec 2026 20:44:30 GMT

_Version update only_

## 0.8.1
Mon, 14 Dec 2026 21:51:51 GMT

_Version update only_

## 0.8.0
Sun, 13 Dec 2026 22:46:19 GMT

### Minor changes

- An emulated session shows the diagnostics readout on the page, next to the emulator's buttons, instead of in the scene

### Patches

- The emulated session no longer reports a frame rate its frames do not run at
- Backdrop clears the view to its colour, in a session once for both eyes, instead of drawing a sphere round the viewer, which shaded the whole view once more every frame; like scene.background, it is no longer fogged or tone-mapped

## 0.7.9
Tue, 08 Dec 2026 22:07:01 GMT

_Version update only_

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

_Version update only_

## 0.7.3
Fri, 20 Nov 2026 23:50:03 GMT

_Version update only_

## 0.7.2
Fri, 20 Nov 2026 20:16:14 GMT

_Version update only_

## 0.7.1
Thu, 19 Nov 2026 21:16:06 GMT

_Version update only_

## 0.7.0
Wed, 18 Nov 2026 18:47:41 GMT

### Minor changes

- a finger on a touch screen presses a key (KEY_ATTRIBUTE) as it lands and holds it until it lifts, in pointer mode and under ?touch; keyboard keys carry the attribute

## 0.6.2
Sun, 15 Nov 2026 10:04:51 GMT

_Version update only_

## 0.6.1
Thu, 12 Nov 2026 13:53:02 GMT

_Version update only_

## 0.6.0
Wed, 11 Nov 2026 23:41:15 GMT

### Minor changes

- The three peer range is now >=0.185.0 <0.188.0: CI tests both ends, and three before 0.185 fails the SVG plugin's fill rule
- Add sessionCanvas(renderer) and whilePresenting(ctx, render) to justdom-xr/scene, the session setup every headset demo repeated

## 0.5.0
Tue, 10 Nov 2026 21:23:39 GMT

### Minor changes

- justdom-three and justdom-signal are now peer dependencies rather than dependencies, so an app and justdom-xr share one copy of each. Apps must install both, as the README already said.

### Patches

- Other justdom packages are now required with a caret range (^x.y.z) rather than an exact version, in dependencies and peerDependencies alike.

## 0.4.1
Tue, 10 Nov 2026 20:13:58 GMT

_Version update only_

## 0.4.0
Mon, 09 Nov 2026 22:53:55 GMT

### Minor changes

- The touch layer has an Exit button, since it covers the page's own, and buzzes the phone when a finger becomes a hold.
- justdom-xr/touch: two fingers pinch the view in and out, by narrowing the emulated headset's field of view between 20 degrees (MIN_FOVY) and its own; the session's end zooms back out.
- Touch layer: a long press no longer selects the page or opens a context menu; the layer cancels the browser's own long press.
- `?emulator` installs the touch layer on a phone for an app that passes `touch` (`?emulator=devui` keeps IWER's panels), and `installEmulator` and `emulatorFor` from `justdom-xr/offer` install the emulator for a page that offers its session another way
- The touch layer's pinch zooms as the page's pointer does (twice the spread draws the view twice as large), and it takes `HOLD_MS`, `SLOP_PX`, `PITCH_LIMIT` and `MIN_FOVY` from `justdom-three/limits` instead of keeping its own copies, and re-exports them
- A finger held still on the touch layer and then moved drags with the trigger from where it landed, so panel rows, cards and `drag()` things can be dragged on a phone; held and lifted without moving it presses the grip, as the hold did before
- Add justdom-xr/touch: a phone's touch layer over the emulated headset (look, tap, and a 400 ms still press that holds the grip), installed by offerHeadset behind ?touch for an app that passes { touch }. The touch chunk imports three.js, which splits out a three.core chunk; a precaching service worker should ignore touch-*.js and three.core-*.js.

## 0.3.0
Thu, 05 Nov 2026 23:28:58 GMT

### Minor changes

- `launch({ args })` in `justdom-xr/driver` passes extra flags to Chromium, such as a Blink feature a check needs

## 0.2.0
Wed, 04 Nov 2026 20:25:47 GMT

### Minor changes

- inputModels() takes an optional path to the app's own copy of the WebXR input profiles, so a headset can draw controllers and hands without the CDN

## 0.1.2
Tue, 03 Nov 2026 22:19:23 GMT

### Patches

- The driver imports playwright-core as an optional peer dependency, so it runs outside the justdom repository

## 0.1.1
Mon, 02 Nov 2026 22:24:26 GMT

### Patches

- The README is a short overview that links to the guide and the API reference on justdom.dev, which now hold what it used to say; its stale claims about peer dependencies and old package names are fixed

