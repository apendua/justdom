# Change Log - justdom-mirror

This log was last generated on Thu, 31 Dec 2026 15:23:25 GMT and should not be manually modified.

## 0.3.2
Thu, 31 Dec 2026 15:23:25 GMT

### Patches

- Text that wraps a word or two before a line break in its HTML source is drawn on the lines the browser broke it into. Those words were drawn at the end of the line above, which was moved down half a line.

## 0.3.1
Thu, 31 Dec 2026 09:24:03 GMT

### Patches

- A paused animation is no longer sampled every frame in an immersive session, where the page is not rendered and its pause stays pending.

## 0.3.0
Tue, 29 Dec 2026 18:49:37 GMT

### Minor changes

- isRayOnKey is gone: a page asks isHandOnKey of justdom-three/page, which says which hand

## 0.2.0
Sun, 27 Dec 2026 13:24:54 GMT

### Minor changes

- untransformedOffset is exported, for the loading frame's place before the panel is drawn

## 0.1.0
Thu, 24 Dec 2026 10:05:00 GMT

### Minor changes

- The half of justdom-three that follows the page, as a package of its own: the mirror, its reads of style, layout and text lines, and the rules for what a change reaches

