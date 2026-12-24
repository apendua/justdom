# What a panel draws

A panel is drawn from its elements' computed style, and this page says which of it: lists and their
markers, transforms, the document's stylesheets, hover and press, animation, text revealed to a
cursor, the paint order, images, gradients, background pictures, `::before` and `::after`, clipping
and scrolling, and inline SVG. Each section ends with what is followed and what is not.
[Writing CSS for a panel](/guide/panel-css) in the guide is the short version.

## Lists

An element laid out as a list item is drawn with its marker: every `<li>` a page has not restyled, a
`<summary>` with its disclosure triangle, and anything a stylesheet gives `display: list-item`.

```css
ol.steps {
  padding-left: 1.75rem;
}

ol.steps li::marker {
  color: #007bff;
  font-weight: 600;
}
```

Followed:

- `list-style-type`: `disc`, `circle`, `square`, `disclosure-open` and `disclosure-closed` as
  glyphs; `decimal`, `decimal-leading-zero`, `lower-alpha`, `upper-alpha`, `lower-latin`,
  `upper-latin`, `lower-roman`, `upper-roman` and `lower-greek` as numbers with a full stop after
  them; a string, `list-style-type: "→ "`, as written; `none` draws nothing.
- `list-style-position`: `outside`, the default, hangs the marker in the list's padding; `inside`
  puts it at the start of the line. Either way it sits on the item's first line of text, which is
  below the top of the item when the item opens with a block that has a margin of its own.
- `direction: rtl`: the marker on the right, a number's full stop on the side of the text (`.3`) and
  a closed disclosure triangle pointing left.
- A `::marker` rule's colour and font.
- `start` and `reversed` on the `<ol>` and `value` on the item. Each item's number counts on from
  the items before it, so appending a row numbers that row alone; inserting or removing a row
  renumbers the rows after it, and a `reversed` list with no `start` renumbers every row on every
  append.
- An item that clips its overflow cuts its outside marker off. An item that is not laid out — under
  `display: none`, in a closed `<details>` — has no marker.

Not followed:

- Any other `list-style-type`, a page's own `@counter-style` included, is drawn in decimal.
- A `list-style-image` is drawn as the `list-style-type` under it.
- A `content` in a `::marker` rule.
- A string marker in right-to-left text is drawn as written, where a browser would reorder it.

Every box the portal draws keeps a small computation that asks whether it has a marker, a plain
`<div>` as much as a row; an item with no marker builds no run.

## Transforms

A CSS `transform` (with its `transform-origin`) is mirrored onto the element's object as a matrix,
not baked into its geometry, so a `transform` written by a `[data-xr-hover]` rule is a matrix write
with no re-layout and no re-rasterized text. Prefer it for motion, as on the flat web.

- 3D is real depth: `rotateY` swings half the element _behind_ its own surface, up to half its width
  deep, and the panel covers that half (see [Paint order](#paint-order)). Give anything 3D-rotated
  enough `translateZ` to keep the swing in front.
- A transformed element paints over the earlier siblings it overlaps, and over every sibling in the
  flow it overlaps, earlier or later, the way a positioned one does (see
  [Paint order](#paint-order)).
- A panel laid flat has its y axis along the surface it lies on, so a key pressed with the page's
  `translateY(3px)` slides sideways across the desk. An effect that should move toward the viewer is
  `translateZ`, whatever the page uses for the same press.
- A transformed element, and everything under it, is measured off the layout — whole-pixel offsets —
  rather than the subpixel client rects untransformed content gets, since client rects come back
  with the transform applied. Text under a transform is measured against a detached, untransformed
  copy of the box its lines are laid out in: its parent, or the nearest ancestor that does not split
  across lines (`splitsAcrossLines` in `justdom-mirror`'s `mirror/geometryReads.js`). One copy
  serves every text measured in it until something it was copied from changes, so its line boxes are
  exact under any transform, full 3D rotations included, without touching the live elements or the
  transitions playing on them.
- A transformed element's clip box turns with it (see
  [Clipping and scrolling](#clipping-and-scrolling)).

## Stylesheets

A panel follows its document's stylesheets, not only its own elements. Rewriting a `<style>`
element's text, adding or removing a `<style>` or a `<link rel="stylesheet">`, and a `<link>`
finishing its load each restyle the panels, which is how the `className` and `stylesheet` tags in
[`justdom-core`](../core) reach a panel.

How much a change costs depends on what its rules start from:

- When every rule in the `<style>` that changed starts from a class, as `.card { … }`,
  `.card:hover > .label { … }` or a rule inside `@media` does, only the panels those classes can
  reach restyle and re-measure: a panel with an element wearing one of them, or with one worn above
  its root, or before the root or one of its ancestors among their siblings. A panel they cannot
  reach pays nothing. That is every sheet a `className` writes whose body nests no rule, and a
  `stylesheet` written from `.${CLASS_NAME}`, so a component that brings its own styles when it
  mounts, such as a keyboard opening, restyles its own panel and leaves the other panels alone.
  `className` and `stylesheet` add a sheet the first time its class is worn and never take it out,
  so a panel pays this once per class, not each time an element swaps one state's class for
  another's.
- Any other rule (one starting from a tag, an attribute, `:root` or a descendant, a nested rule, an
  `@keyframes` or an `@font-face`) and a `<link>` restyle and re-measure every panel on the page. So
  does a rule that starts from a class but has an attribute value in its selector, as
  `.screen[data-phosphor=amber]`, since the browser hands its selector back with the value quoted,
  or a class name that needs an escape, as `.md\:flex`.

Either way, animate through an inline `style` instead of a rule, which restyles only the element it
is on.

A media condition that flips is followed the same way: `prefers-color-scheme` switched, or the
window resized across an `@media (min-width: …)` breakpoint. The flip restyles what the rules under
the condition reach, by the classes they start from as above, and a sheet's own `media` attribute
restyles every panel. So does a switch of the colour scheme, with or without a rule that names it,
since `light-dark()`, `color-scheme` and the system colours such as `Canvas` follow it too. The
flips one resize brings are one restyle. Inside an immersive session the browser reports no flip
until the page renders again, and `@container` conditions are not followed.

A panel also follows the attributes of the elements above its root: a class or a `data-theme` on
`<html>`, a custom property written to `document.documentElement.style`, a state class on `<body>`
or on a wrapper around a root the page handed over. A change to one restyles and re-measures the
whole panel, since a selector through an ancestor can reach any element in it, so a value a page
rewrites every frame belongs on an element inside the panel. Only a change a rule can see counts, by
the text of the document's rules: a class no selector names, a `data-` or `aria-` attribute no
`[name]` selector or `attr()` reads, and a custom property no `var()` reads, in a rule or in an
inline `style` inside the panel or above it, restyle nothing. Every other attribute counts, since
the browser reads them itself through its own rules, pseudo-classes such as `:disabled` and
`:read-write`, or presentational hints; so does a change to any inline property that is not a custom
one. Above a root inside a shadow tree, whose shadow root's sheets style it, every change counts.
While a sheet's rules cannot be read, which is a cross-origin `<link>` without a `crossorigin`
attribute, every change counts; Google Fonts and most font services answer such a request, so give
their `<link>` the attribute. The ancestors followed are the ones the root had when the panel was
set up, so a root the page moves afterwards goes on following its old ones, and a root inside a
shadow tree follows its ancestors up to the shadow root only. The siblings of those elements are not
followed: `.menu-open ~ main` restyles a panel when its sheet changes, not when the class does.

A transition or an animation that runs on one of those elements is followed while it moves something
that can reach a panel: a property the panel inherits, such as `color`, or one that can move layout,
such as `font-size`, a `margin` or a custom property. With `body { transition: color .3s }` under a
theme class on `<html>`, the panel fades with the page. Every frame on which something the panel
reads has moved restyles the whole panel, and re-measures it too for a layout property: the value
the panel inherits, the root element's `font-size` and `line-height` for `rem` and `rlh`, or the
size of the root or an element above it. So a transition declared on the elements inside the panel,
which restyles only those, is the cheaper way to write it. No sample is taken while the panel is
still re-measuring from an earlier frame, for up to 12 frames, so a large panel follows such an
animation about as fast as it can re-measure rather than once a frame. Once the panel has followed
animations above its root for 72 frames in a row, it takes a sample on every fourth frame at most.
One that moves only paint that stays on its element, a `background-color` on `<body>`, is not
followed, and neither is a `transform` above the root. Inside an immersive session the browser sends
no `transitionrun`, so one is found there only when an attribute above the root starts it.

Not followed: a change made through the CSSOM, which a mutation observer cannot see — `insertRule`,
writing to a rule's `style`, `adoptedStyleSheets`, and every rule edited, added or switched off in
the browser's developer tools. A panel keeps showing the rules it read before any of these, unless
theming mode is on.

[Theming mode](./tooling#theming-mode) follows those too, by reading the text of every rule on a
timer.

## Hover, press and focus

A ray cannot put an element under `:hover`, so the portal writes attributes instead: `data-xr-hover`
on the controls a ray is over, `data-xr-active` on the ones a hand is pressing, and `data-xr-focus`
on the field the keyboard types into. While a panel is up, the page's own rules answer them as they
are written. Every rule that names `:hover`, `:active`, `:focus` or `:focus-visible` is rewritten in
place to name the attribute too:

```css
.button:hover {
  background: #0056b3;
}
/* read while a panel is up as */
.button:is(:hover, [data-xr-hover]) {
  background: #0056b3;
}
```

The rule keeps its place in its sheet and its specificity, since `:is()` counts as its most specific
argument and a pseudo-class and an attribute count alike, so the cascade is the page's. A negation
stays one: `.tab:not(:hover)` still matches every tab no ray is on. The page gets its rules back as
it wrote them when the last panel goes. A rule the page edits while a panel is up, from a script or
the developer tools, is the page's again: its new text is rewritten when a rule added through
`insertRule` would be (below), and the edit is kept when the last panel goes. Until then the page's
sheets hold the rewritten selectors, which look the same on the page, where nothing writes the
attributes outside a session.

Rules written for both states, `.button:hover, .button[data-xr-hover]`, go on working.

`:checked` needs no rewrite. A ray's click is a click, so the browser ticks the box and `:checked`
matches it as it does on the page. The portal also writes `data-xr-checked` on a ticked checkbox,
and that attribute change is what makes the panel read the box's style again, and its siblings'. So
`.done:checked` and `input:checked + .label` work as written.

A page that sets the attributes itself with no panel up, as one whose elements the browser draws
into a texture does, turns the rewrite on with `followUserActions()` from `justdom-three/page`. It
counts as one more panel watching: the rules stay rewritten until it and every panel have stopped,
and the function it returns stops it.

Not followed:

- **An ancestor that is not a ray target.** A page's `:hover` holds for every ancestor of the
  hovered element, while `data-xr-hover` goes on ray targets (an element under `cursor: pointer`, a
  field, a checkbox) and the clickable controls around them. A `.card:hover` on a card that is none
  of those does nothing in a panel; give the card `cursor: pointer` to make it one.
- **`:focus-within`**, which is not rewritten.
- **`:checked` on a radio button.** A radio is drawn as a plain box and never flagged, and ticking
  one unticks another with no attribute change, so a radio's `:checked` style can stay as it was.
- **A pseudo-class after a pseudo-element**, such as `::-webkit-scrollbar-thumb:hover`, which
  `:is()` may not follow.
- **A rule no stylesheet watcher sees.** A sheet from another origin served without CORS cannot be
  read. A rule added through `insertRule` is rewritten only when its `<style>` element next changes
  in a way the watcher sees, or at theming mode's next read, and one in a sheet adopted through
  `adoptedStyleSheets` only at theming mode's next read.
- **Layout under the ray.** The attributes are presentational by contract, so a rule that changes a
  size under the ray is not mirrored, and one that styles a sibling is not followed
  ([Panels](./panels)).

## Animation

CSS transitions, keyframe animations and Web Animations play inside a portal: while anything is
animating, the affected elements are sampled once per frame, through the same invalidation path a
mutation takes, and the moment nothing is, the sampling stops. An idle panel costs nothing. Inline
style writes from a `useFrame` loop work too, each an ordinary mutation scoped to the element it
touched.

- A panel still loading is not sampled frame by frame: its mount reads each element's style as it
  builds it, and a sample every frame would undo that reading. An animation that ends during the
  load is settled once; the first frame after the load samples every element still animating.
- The cost per frame is the flat web's own hierarchy. `transform`, `opacity` and the colours are the
  cheap tier: a style read and a matrix or material write per animating element, text included,
  since glyphs are a mask coloured by the material. `opacity` on a container costs that write for
  every box and run of text inside. A layout property — `height`, `padding`, `font-size` —
  re-measures the panel every frame; it works, so save it for moments.
- **Inside an immersive session the browser's rendering step stops**, and with it the document
  timeline's advance, the `transitionrun`, `animationstart` and `transitionend` events and `scroll`.
  An animation started in a session would never move off its first value. The portal watches a frame
  request of its own, which runs in the rendering step and nowhere else: one unanswered for longer
  than any frame could take means the step has stopped. It then finds animations by looking, after
  each mutation in a panel and each stylesheet change that restyles one, advances each one by
  however much of the elapsed time the browser did not, and has every scroll it performs itself —
  the drag gesture and the `scrollable` widget's arrows alike — announce that scroll. Nothing here
  asks whether a session is presenting, which is why it behaves under an emulator, where the page is
  presenting and rendering both. `sampleRenderingUpdates(now)` and `isRenderingSuspended()` are that
  reading, exported for a scene that wants the same answer.

## Revealing text

A letter being typed out is usually a string rewritten one character per tick, each a mutation, a
measurement, a rasterization and an upload, with the layout forced into a monospace face so the
lines do not move. `makeReveal(cursor)` separates the two: the node holds the whole text from the
first frame, the browser wraps it once, and how many glyphs are drawn is answered in the fragment
shader.

```js
import { dom, makeReveal } from "justdom-three";
// The element builders are justdom-core's, as they are for any panel; `$`
// and `children` here are that package's, not the ones justdom-three hands
// out for Three objects.
import { $, children, set } from "justdom-core";

const reveal = makeReveal(() => letter.typed.get());

dom(
  ctx,
  $("div", [
    set("className", letterSheet),
    children(
      $("p", [children(reveal.text`${letter.body}`)]),
      $("p", [set("className", signature), children(reveal.text`— ${letter.from}`)]),
    ),
  ]),
);
```

- The cursor counts _rendered_ characters — the collapsed string the glyphs were drawn from, not the
  node's data — across every node the handle owns, in document order. Zero draws nothing, anything
  past the end draws everything, and a fractional value interpolates inside one glyph's advance, so
  the same primitive serves a discrete typewriter and a smooth wipe. How fast it moves, and what it
  sounds like, is the app's. A tick costs one uniform write of four floats.
- The layout never moves, so any face, any `white-space` and any alignment work, wrapped by the
  browser.
- **It is measured per character, once**: a revealed node is measured as every text node is, and
  then once more with a range read per character, when the text is laid out and not when the cursor
  moves, on the same budgeted mount every other measurement rides. That is why it is opt-in: the
  right price for a letter and the wrong one for a label.
- **A revealed run draws itself**, one extra draw per revealed node, since a run carrying a cut of
  its own cannot be batched.
- Clipping composes with it — a revealed run inside a scroller is clipped and cut in one shader pass
  — and so does a transform on the card around it. The footnote on the _Text_ panel in
  [`apps/showcase`](https://github.com/apendua/justdom/tree/develop/apps/showcase) types itself out
  this way.

Not followed:

- A line running both ways is revealed as a unit: the prefix of a line with both directions of text
  on it is not a rectangle, so the line stays hidden until the cursor is past it and is then drawn
  whole. A line running entirely right to left cuts from its right edge.
- Tight leading trims descenders until the next line catches up. Line boxes that overlap share a
  band in which the finished line's descenders and the next line's ascenders sit at the same y, and
  the cut keeps that band hidden until the next line is being typed.

## Paint order

A panel is drawn the way a page paints it.

An element that is positioned and stacked above — `position` other than `static` plus a positive
`z-index`, the same declaration the flat build needs anyway — is an overlay, a layer of its own:

```css
.menu {
  position: absolute;
  z-index: 1;
  top: 100%;
}
```

It stands `OVERLAY_LIFT` (10 px) in front of its parent's content, so that stereo reads it as
floating, and it is opaque to rays, through a blocker of its own, so the ray that lands between two
menu rows does not carry through to a panel button a few millimetres behind. Overlays stack by
nesting, not by how big the number is: a menu inside a modal is two overlays up, `z-index: 1000` is
still one.

Followed:

- A panel is a set of layers: its root, every overlay, and every element whose transform takes it
  out of its parent's plane (`getLayer` in `paintLayers.js`). A `::before` or `::after` with a
  positive `z-index` is an overlay too ([Before and after](#before-and-after)). A transformed layer
  sits where its transform puts it; nothing but an overlay is lifted.
- Within a layer, the draw order is the paint order. Every element that a page paints over a sibling
  draws after everything that sibling draws, opaque or not, so a pile of cards climbs a draw level a
  card, while a list of rows stays at one row's levels however long it is. A card that is not opaque
  shows what it covers through it, tinted, as on a page.
- The page's order: a negative `z-index` under the rest, a positive one over it, and tree order
  within each. To bring a card to the front, append it to the end of its parent again.
- Between layers, geometry decides. The panel orders its layers' planes in a tree (`layerTree.js`)
  and walks it from the viewer every frame (`layerOrder.js`): what is nearer draws over what is
  farther, and layers in one plane draw in paint order. A layer that crosses another's plane, a card
  swung about its centre, is cut there, and each piece draws on its own side.
- A panel's boxes and runs of text draw together, with one shader (`paintBatch.js`): a stretch of
  the paint order is one draw call, across layers, broken only where something draws itself (a
  picture, an `<svg>` shape, a caret, a run with its colours baked in), at a layer cut in pieces,
  and at a sixteenth size of run.
- Panels draw back to front among themselves, and a panel that passes through another is cut along
  the other's plane, so each piece draws on its own side.
- Nothing writes depth but one quad over the root, drawn after everything else in the panel, so the
  panel still hides what is drawn after it.
- A ray that meets two things at one distance lands on the one drawn later. Between layers, distance
  decides.

Not followed:

- **Flow siblings are not ordered against each other.** Only an element that is positioned or
  transformed clears its siblings, so a box pulled over a neighbour by a negative margin keeps its
  level in the tree.
- **A negative `z-index` is under its positioned siblings, not under the flow.** A box with one is
  level with the flow siblings it covers, where a page paints it under them. Ordering it under the
  flow would have every flow box watch its siblings for one, and rerun on every row added to a list.
- **A positioned box clears a flow sibling it covers whole, descendants included.** A page paints
  that sibling's positioned descendants in tree order with the box, so one later in the tree than
  the box draws under it here and over it on a page.
- Only the sign of `z-index` counts. Two overlays stack in tree order, whatever their numbers, and
  two layers in one plane are ordered by that sign, as siblings are. A `z-index` inside a box that
  forms no stacking context is read where the box is, not let out of it.
- A transformed element counts as covering the axis-aligned box around its corners, which can be
  more than it covers, and one whose perspective puts a corner behind the eye counts as covering
  everything. A child that overflows its parent's box does not count towards what the parent
  overlaps.
- A box anchored above a scroller that its siblings scroll in counts as covering all of them, at
  every scroll position, rather than only those passing under it now.
- A piece is cut by at most 8 planes, and one cut more often is drawn with its first 8.
- A panel draws at most 254 pieces in places of their own. The rest share one, in no order among
  them, and a layer with a piece among them is drawn whole, uncut.
- What an element covers takes in the shadow of its own text, a text child's or a field's value's,
  but not the 2 px a run's glyphs, drawn one by one, can come out wider than their box. Where they
  do, something the overhang overlaps can draw over or under it.
- Both eyes draw one order, from the midpoint between them, so a layer seen edge-on, mid-flip, can
  be in the wrong order for one eye. It is a sliver then.
- The depth quad covers the root's border box, so an overlay that hangs past the root's edge, a menu
  past the panel's, writes no depth, and what draws after the panel there, a draggable panel's
  strips included, draws over it.
- **A layer that hangs outside its panel's silhouette is drawn with that panel.** A panel placed in
  front of it hides it and takes its rays, however high the layer's `z-index`. Keep an overlay
  within the silhouette of the panel it belongs to where you can, and keep it out of the flow — a
  menu that grew the panel would re-centre it under the ray that opened it. Where an overlay has to
  overhang, the remedy is the app's placement: Euclid's toolbar sits 18 cm nearer the viewer than
  its drawing.
- A native `<select>` cannot work here: `<option>` has no CSS box, and the list the browser pops up
  is chrome. Nor can the system keyboard. Both are in [`justdom-three-ui`](../three-ui), built out
  of ordinary elements: `dropdown(props)`, whose `root` is the positioning context and `menu` the
  layer, and `keyboard(props)`.

The paint-order tooling counts what a panel draws. `bench/paintOrderCount.jsdom.mjs` counts what the
jsdom scenes in `src/test/paintOrderScenes.js` draw, and `bench/paintOrderCount.browser.mjs` counts
the same for the desk's looks, the showcase, Knights and Euclid under the emulator.
`bench/paintOrderDraws.browser.mjs` counts the draw calls a frame makes in those apps.

## Outlines

An `outline` is drawn as a ring around its box: `outline-width` wide, `outline-offset` out from the
border edge (in, for a negative offset), with the box's radii grown by the offset and the width, in
`outline-color` times the box's `opacity`. It takes no room in the layout, as on a page.

```css
.field:focus {
  outline: 2px solid rgb(0, 123, 255);
  outline-offset: 2px;
}
```

Followed:

- A page paints outlines last in their stacking context, over its descendants. A ring here draws
  after everything else in its box's layer and before the layers over it, in tree order among the
  layer's rings: an instance of its own in the panel's batch, placed at the end of the layer's band
  (`RING_PLACE` in `paintBatch.js`), so it costs no draw call.
- It is clipped as its box is, by the `overflow` of the boxes around it, and culled with it: once
  the box's border box is wholly outside its clip, the box and its ring are not drawn, though the
  ring's outer px could still be inside.
- An `outline-style` of `none` draws nothing, whatever the width, so a browser's computed `3px` for
  an outline that is not there draws nothing either. The browser's own focus ring, `auto`, is drawn,
  solid.

Not followed:

- `dashed`, `dotted`, `double`, `groove`, `ridge`, `inset` and `outset` outlines are drawn solid.
- A box drawn on its own rather than in the batch, an `<img>`, a box with a `url()` picture or a
  `data-xr-lit` box ([DOM panels](./panels#lit-by-the-scene)), has no outline, and nor has an SVG
  shape.
- A ring on the parent of an overlay draws under the overlay, which is a layer of its own in front.
  A page paints a stacking context's outline over its positive `z-index` children.
- A ring is not a ray target.

## Shadows

A `box-shadow` is drawn layer by layer, each an instance of its own in the panel's batch beside its
box. An outer shadow is the border box moved by the offsets, grown by the spread, with its radii
grown with it, and blurred by a Gaussian of half the blur as its sigma, the blur a browser draws. It
is cut out where its own box is, so a translucent card does not show its shadow through it. An inset
shadow is the padding box less that shape, moved and shrunk by the spread, so it shades the inside
of the box from its edges in.

```css
.card {
  border-radius: 10px;
  box-shadow:
    0 0 0 2px rgb(255, 255, 255),
    0 6px 12px -2px rgba(20, 30, 60, 0.35);
}
```

Followed:

- Every layer, the first in the list on top, up to four; its colour in any CSS colour space,
  `currentcolor` when it names none, times the box's `opacity`.
- A blur of 0 is as sharp as a border, so a spread-only ring (`0 0 0 2px`) draws as one.
- An outer shadow draws under every batched box at its own draw level and over everything the levels
  before it draw, its parent's box among them, so it falls on what it is over (`OUTER_SHADOW_BIAS`
  in `boxBatch.js`). An inset one draws over its box's background and border and under its content
  (`INSET_SHADOW_BIAS`).
- It is clipped as its box is, and adds no draw call and no draw level.

Not followed:

- **A shadow does not fall on a box at its own draw level.** A page paints a later flow sibling's
  shadow over an earlier sibling's background; here every shadow at a level draws before every box
  at it. Siblings a page orders against each other, a positioned one over a flow one say, are at
  different levels, and there the shadow falls as on a page.
- Layers past the fourth are dropped.
- A box drawn on its own rather than in the batch, an `<img>`, a box with a `url()` picture or a
  `data-xr-lit` box ([DOM panels](./panels#lit-by-the-scene)), has no shadow.
- A shadow is culled with its box: once the box's border box is wholly outside its clip, the shadow
  is not drawn either, though its blur could still reach inside.
- The corners of a blurred shadow are an approximation, exact across and sampled down at four rows,
  and a corner grown by a spread is grown by the spread alone, where CSS shrinks the growth for a
  radius smaller than the spread.
- A shadow is not a ray target.

## Images

An `<img>` in a panel is an ordinary CSS box that happens to have a picture in it: the picture is a
layer on the same quad that draws the background and the border ring, painted between them and the
element's descendants, where CSS paints replaced content.

```css
.avatar {
  width: 64px;
  height: 64px;
  border-radius: 50%;
  border: 4px solid rgb(221, 64, 104);
  object-fit: cover;
}
```

Followed:

- `border-radius` and the clip box, since it is the same distance field: that avatar is round, and a
  picture halfway out of a scroller is trimmed with the box around it.
- `object-fit` (`fill`, `contain`, `cover`, `none`, `scale-down`) and `object-position`, resolved on
  the CPU into two rectangles, so they cost a uniform write. A translucent PNG composites over the
  element's own background.
- Swapping `src`; the element's `load` event says so, so a `srcset` is followed as soon as the
  browser has resolved it. An image arriving re-measures the panel, since an `<img>` given no size
  takes the picture's; give images a size in the stylesheet to avoid that reflow.
- Textures are shared by URL and reference-counted: a hundred rows wearing one icon decode and
  upload it once. A picture whose last element lets go of it is kept idle, so one that comes back is
  drawn at once. The idle pictures are held to 16 MiB at four bytes a pixel, counting each picture's
  base level, the oldest disposed first; a picture bigger than the whole budget is disposed alone, a
  picture that failed to load is not kept, and `render` disposes the rest with its renderer. Loading
  goes through `THREE.TextureLoader` with `crossOrigin: "anonymous"`, so a cross-origin image needs
  the CORS headers any WebGL texture needs.
- An SVG picture — a URL path ending in `.svg` or `.svgz`, or an `image/svg+xml` data URL — is drawn
  on a canvas at its natural size and the canvas uploaded, since Chrome refuses to upload an SVG
  with no `width` or `height` of its own as a texture. The draw happens once per URL, never per
  frame: about 3 ms for a 256 by 208 picture and 34 ms at 1024 by 832 in Chromium on SwiftShader. An
  SVG with only a `viewBox` has the browser's default size, 150 px tall in Chrome, so give it a
  `width` and a `height` for a sharp picture; one that reports no size is drawn at 300 by 150.
- An animated GIF, WebP or APNG plays, in an `<img>`, a `url()` background and a `::before` or
  `::after` `content: url()` alike. It is decoded with `ImageDecoder` and each frame uploaded into
  the picture's shared texture, so every box naming the URL shows the same frame and the upload is
  paid once per frame change. Each frame shows for the duration the file gives it (100 ms for one
  that says 10 ms or less), and the loop count is followed: a file that plays once stops on its last
  frame. Only a URL whose path ends in `.gif`, `.webp`, `.png`, `.apng` or `.avif`, or a data URL of
  those types, is looked at, and a still one costs one more fetch of the URL, which the browser's
  cache answers, and the parse of its header.
- The animation runs on the renderer's frames, so it plays in a session as on the page. It plays
  while a box shows it: mounted, not `visibility: hidden` and not scrolled out of its clip. When the
  last such box stops showing it, it pauses on its frame and resumes from there. When the last
  element lets go of the URL, its decoder is closed and the texture joins the idle pictures.
- A frame bigger than 1024 by 1024 pixels is scaled down before it is uploaded, keeping its aspect.

Not followed:

- Without `ImageDecoder` (iOS Safari, and Safari before 27.3), an animated WebP or APNG shows one
  frame, and the console says so once for each `.webp` or `.apng` URL. A GIF still plays there: a
  small decoder in script, loaded the first time such a browser meets a `.gif` or a GIF data URL,
  takes `ImageDecoder`'s place. It decodes on the page's thread, one frame at a time and in order,
  so a large GIF costs more there, and one the page cannot keep up with plays slower rather than
  skipping frames. Shown again after every element let go of it, such a GIF starts from its first
  frame rather than the one it paused on.
- When a picture fails to decode, it shows one frame, and the console says so once for each `.gif`,
  `.webp` or `.apng` URL.
- An animated picture's clock stops while nobody sees it, where a page keeps a GIF's clock running
  off screen. Shown again, it goes on from the frame it paused on.
- A late frame is not shown late: when a frame takes longer than a picture's frame, the frames the
  clock passed are skipped. A GIF played by the script decoder is the exception, above.
- A picture that fails to load draws nothing at all. The element's box, border and background stay,
  but there is no `alt` text and no broken-image frame.
- An SVG behind a URL that names no such type, a blob URL or an endpoint with no extension, is
  uploaded as it came.

## Video

A `<video>` in a panel is drawn as an `<img>` is: its box, border and corners, with the frame the
element shows as the picture, fitted by `object-fit` (`contain` unless a rule says otherwise) and
`object-position`.

Followed:

- Play, pause, seek, `loop` and the rate are the page's. The panel has no controls of its own and
  draws the frame the element has, and a ray's click reaches the element like any other click.
- `autoplay`. A panel's elements are off screen, where Chrome pauses a muted `autoplay` video, so
  when a box shows a video that has `autoplay` and has never played, the panel calls `play()`. A
  page that pauses it after it played is not overruled, even by a box built for the element later. A
  page that pauses it before it ever played looks the same as a video waiting to start, and each new
  box starts it once.
- One upload per new frame, while a box shows the video: mounted, not `visibility: hidden` and not
  scrolled out of its clip. `requestVideoFrameCallback` says when a frame is new; where a browser
  has none, a frame uploads when `currentTime` has moved. A paused video uploads nothing. Shown
  again after it was hidden, the frame it has now is uploaded at once.
- The video's size arrives with its metadata, and an unsized `<video>` takes it, as an `<img>` takes
  its picture's.
- Each `<video>` has a texture of its own, without mipmaps, disposed when its box goes. A frame is
  uploaded at the video's own size: the 1024 by 1024 cap of animated pictures does not apply, and a
  1080p video uploads about 8 MB a frame.

Not followed:

- Sound is the page's, so it plays through the page and not from the panel. The browser's controls,
  captions and the `poster` are not drawn; until its first frame has loaded the box is empty.
- A cross-origin video without `crossorigin` and CORS headers plays on the page, but WebGL may not
  read its frames: its box stays empty and the video is named once on the console. A browser without
  `VideoFrame` draws no video either.

## Gradients

A `background-image` that is a gradient is drawn, laid out the way CSS lays it out, over the
element's `background-color`:

```css
.gauge-fill {
  background: linear-gradient(90deg, #3b82f6, #ef4444);
}
.hatched {
  background: #111
    repeating-linear-gradient(45deg, transparent 0 10px, rgb(255 255 255 / 0.1) 10px 20px);
}
.badge {
  background: radial-gradient(circle at 30% 30%, #fde68a, #d97706) right 8px center / 24px 24px
    no-repeat;
}
```

It costs no draw call: a box with a gradient stays one instance in its panel's batch. The stop list
is baked, once, into a row of a texture shared by the whole page, rows are shared by content and
given back when the last box wearing them goes, and swapping gradients on hover is a lookup.

Followed:

- `linear-`, `radial-` and `conic-gradient` and their `repeating-` forms, with stops in `%`, `px` or
  angles, hard stops, double-position stops and interpolation hints.
- Stop colours in every CSS colour space: hex and names, `rgb()`, `hsl()`, `hwb()`, `lab()`,
  `lch()`, `oklab()`, `oklch()`, and `color()` in `srgb`, `srgb-linear`, `display-p3`, `a98-rgb`,
  `prophoto-rgb`, `rec2020` and the `xyz` spaces. The same parser reads every other colour a panel
  draws: backgrounds, borders, text and SVG fills.
- Interpolation premultiplied, in the space the gradient names (`in oklch longer hue`), or with none
  named in sRGB when every stop is written in a legacy syntax (hex, a name, `rgb()`, `hsl()`,
  `hwb()`) and in Oklab otherwise, as CSS says. A polar space follows its hue method, and a grey
  stop takes the other stop's hue. The result composites over the background colour in sRGB, which
  is what CSS does, so a fade to `transparent` keeps its hue.
- `background-size`, `background-position`, `background-repeat` (`round` included) and
  `background-origin`.

Not followed:

- **One gradient.** A background that stacks several gradients is drawn as its topmost one over its
  background colour, with its topmost `url()` picture (below); the other layers are not drawn.
- **`background-clip`.** The background, colour and gradient alike, fills the padding box, so a
  `content-box` clip draws wider than the page does.
- **`space` repeats as `repeat`**: tiles are laid edge to edge rather than spaced out.
- **Colours outside sRGB are clipped per channel**, a stop before it is mixed and the mix after,
  where CSS maps them into gamut by reducing their chroma. Only a colour sRGB cannot hold, a
  saturated `display-p3` red say, draws differently.
- Tile edges are antialiased like every other edge in a panel, so a `no-repeat` tile's border is a
  pixel softer than the page's.

Prefer percentage stops on anything that resizes: a `px` stop is a different fraction of the
gradient at every size, so a box animating its width bakes a new row every frame it moves.

## Background pictures

A `background-image: url()` is drawn through the same texture cache as an `<img>`, laid out by the
same `background-size`, `-position`, `-repeat` and `-origin` a gradient follows, and cropped to the
padding box:

```css
.hero {
  background:
    linear-gradient(rgb(0 0 0 / 0), rgb(0 0 0 / 0.6)),
    url("hero.jpg") center / cover no-repeat;
}
```

A box draws one picture and one gradient, each its topmost of the kind, in the order the page lists
them, so a scrim over a photo and a picture over a gradient both come out as on the page. While it
has a picture, the box is drawn on its own, one draw call, as an `<img>` is; every other box stays
in its panel's batch. A class or a hover that adds a picture or takes it away moves the box out of
the batch or back.

Followed:

- `background-size`: `cover`, `contain`, `auto`, lengths and percentages, one of them `auto` keeping
  the picture's proportions.
- `background-position`, `background-origin`, and `background-repeat`: `repeat`, `repeat-x`,
  `repeat-y`, `no-repeat` and `round`.

Not followed:

- **One picture.** Of several `url()` layers the topmost is drawn and the others are not.
- **`space` repeats as `repeat`**, and `background-clip` and `background-attachment` are not
  followed, as for a gradient.
- **An SVG with no size of its own**, only a `viewBox`, is laid out at the size Chrome reports for
  it, 150 px tall or 300 px wide, where a page sizes it as `contain` under `background-size: auto`.
  Give it a `width` and a `height`, or give the background a size.
- `image-set()` and `cross-fade()` are not drawn, and a picture that fails to load draws nothing, as
  an `<img>`'s does.
- **An `<img>` with a `url()` background** draws its own picture and not the background, which a
  page paints under it: a box has one picture slot.
- A checkbox does not draw a `url()` background: it draws its own tick, which is what a page with
  `appearance: none` gives as one.

## Before and after

An element's `::before` and `::after` are drawn as boxes of their own inside it, with their
background, border and `background-image`, and the text or the `content: url()` picture they
generate:

```css
.tag::before {
  content: "★";
  display: inline-block;
  width: 1.5em;
  margin-right: 0.5em;
  background: #d00;
  color: #fff;
}

.tab {
  position: relative;
}

.tab:hover::after {
  content: "";
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 2px;
  background: #007bff;
}
```

A pseudo-element has no client rect, so the portal lays it out where the page does by measuring a
copy of its element that holds a real `<span>` in its place, dressed in its resolved style. For an
inline element, such as a link in a paragraph, the copy is of the box its line is in, so that the
line is laid out as on the page. The copy is measured again when the element's children, its size,
what restyles it from above, or the pseudo-element's own style change, and not on a hover that
leaves them as they were. Only an element that some rule of the document's styles gives a `::before`
or an `::after` reads the pseudo-element's style at all; the `:hover` in such a rule answers the ray
as every other `:hover` does ([Hover, press and focus](#hover-press-and-focus)).

It paints inside its element as a page paints it, ordered as the element's first child (a
`::before`) or its last (an `::after`) would be, by the same rules as every element in the
[paint order](#paint-order). In the flow, a `::before` is over its element's own box and level with
its children. Positioned, either one draws over the children it covers, and a later positioned child
draws over a positioned `::before` it covers. An element's positioned `::after` draws after its
descendants' own, and a sibling that covers the element draws over its `::after` too. Positioned
with a positive `z-index`, it is an overlay as an element would be: a layer of its own, lifted in
front of its element, ordered among the panel's layers, and opaque to rays, so a press on it is a
click on its element and reaches nothing behind it. Its box is drawn by the panel's batch, as an
element's is, unless it has a picture, and then it is one draw call of its own. A ray that meets it
meets its element, as a click on a page's `::before` icon is a click on the element.

Followed:

- `content`: strings, an `attr()`, which the browser resolves, and a single `url()`, drawn at the
  picture's own size where the page lays it out, inline on the baseline of its line. `""` draws the
  box alone, the usual way to draw a bar or a dot.
- Inline, block, inline-block, flex and grid items laid out among the element's children, and a box
  positioned `absolute` against its element: an element that is `position`ed or transformed.
- `display: none` and a `content` of `none` or `normal` draw nothing, and the pseudo-element's own
  `visibility` hides it, as it shows one whose element is hidden.
- A rule nested in another, such as `&::before` inside `.chip { }`.

Not followed:

- **A positioned pseudo-element against another box.** One that is `absolute` in an element that is
  not its containing block, and one that is `fixed`, is not drawn. Give its element
  `position: relative`.
- **An in-flow `::after` over its element's children.** Flow boxes are not ordered against each
  other, so one pulled over an earlier child by a negative margin draws level with it. Position it
  to draw it over what it covers.
- **A negative `z-index`** keeps a pseudo-element level with the flow it covers, as it keeps an
  element (see [Paint order](#paint-order)), rather than under it.
- `counter()`, `counters()` and the quotes, which the browser leaves for the page to count. The text
  of such a `content` is not drawn, its box is. Text and a `url()` in one `content` draw the text.
- A `content: url()` picture taller than its line, in a box with a background or a border: the
  picture is clipped to the box. In a box that paints nothing of its own, it is drawn whole.
- A transition or an animation on a pseudo-element: its end is drawn.
- `::first-letter`, `::first-line`, `::selection`, `::backdrop`, and a pseudo-element on a replaced
  element, such as an `<img>` or an `<input>`.
- A rule added through the CSSOM, as for every rule (see [Stylesheets](#stylesheets)).

## Clipping and scrolling

An element that hides its overflow clips what is inside it, in the scene as on the page:

```css
.list {
  height: 168px;
  overflow: hidden;
  border-radius: 16px;
}
```

Everything below such an element is confined to its padding box, corners included: a box is already
drawn as a rounded-rectangle distance field, so the window is one more call to the same function and
its edge is antialiased at any scale and under any transform. The clipping ancestors of an element
are intersected into a single box, so nesting a scroller inside a clipped panel costs nothing. The
same box trims ray hits, so the half of a button that has scrolled out of sight cannot be pressed,
and an element with nothing left showing leaves the raycast set and the render traversal entirely.

Followed:

- Who clips whom follows the page rather than the parent chain: an absolutely positioned element is
  clipped by its containing block's ancestors, not by scrollers below that block, and a
  `position: fixed` element escapes every scroller.
- A transformed element is clipped where its layout puts it, before the transform, in the frame its
  quad is drawn in, so the box turns with the element: a rotating element in a round window centred
  on it comes out as it does on the page.
- Scrolling is the ordinary DOM write, `element.scrollTop += 48`, and it costs no re-layout:
  everything inside a scroller is mirrored in coordinates a scroll cannot change, and the offset is
  one translation of the group carrying the scrolled content, so a frame of scrolling re-measures
  nothing however long the list is.

Not followed:

- Where two clip boxes cross, the corner they leave is square.
- A rotated card lying across a window's straight edge has that edge drawn turned with the card.
- An `<svg>` root has no layout offsets to read, so on a transformed chain it is still placed from
  its client rect, the transformed bounds, and its clip slides as a rotation turns.
- Layout offsets ignore scrollers between an element and its clip holder, so a turned element in a
  scrolled list under an outer clip is clipped as if the list were not scrolled. Box and clip agree,
  so nothing tears.

**To scroll by hand, take hold of the list and pull.** Holding the trigger anywhere over an element
that clips its overflow and has more inside than fits drags the content with the hand. The ray is
sampled against the list's own plane each frame rather than following hit events, so an angled,
scaled or hand-held panel needs no special case and the list keeps up with a hand that has slid off
it; let go while moving and it glides to a stop. A drag that travels more than a few px is a scroll
rather than a press, so pulling a list made of buttons does not also press the one you grabbed;
below that threshold the press is delivered as an ordinary click. A press that becomes a scroll
sends the page `pointercancel` and no `pointerup`. There is nothing to opt into: a list becomes
draggable the moment it overflows. A press on a `draggable="true"` row is the exception: it becomes
a drag and drop, as it does under a mouse, so a list made only of draggable rows is scrolled by its
gaps and its padding.

For a scrollbar's kind of control — visible, precise, resting — there is `scrollable(props)` in
[`justdom-three-ui`](../three-ui): arrows, a track and a thumb, over a viewport that hides its
overflow. It scrolls through `scrollElementByHand(element, dx, dy)`, exported from
`justdom-three/page`, which is the write above plus the `scroll` event the browser will not dispatch
while the session has the display. The panel settles a hand's scroll in the frame that carries it,
so the content and its clipping move together under the ray. A script's scroll, such as a log
keeping its newest row in view, goes through `scrollElementBy(element, dx, dy)` instead: the same
write and event, which the panel takes in at its next commit with the rest of what it has waiting,
so that a timer writing one row does not draw every other change the panel holds inside its own
task. A `scroll` event the browser dispatches does not say what moved the list, and is settled at
once, as a hand's; one a page dispatches itself is a script's. A scroll the browser makes by itself
needs neither function: when rows leave a list scrolled to its end, collapse by a transition, or the
list is given more room, the offset comes down to fit, and the panel reads the offset of every
scrolled list again after each layout change it hears of.

## SVG

Inline `<svg>` is drawn through a plugin, and only through one. Drawing a shape means triangulating
it — three's `ShapePath`, the earcut triangulator and the stroker from `SVGLoader`, none of which a
panel of boxes and text has any use for — so the support lives behind a second entry point that the
main one never imports:

```js
import { render } from "justdom-three";
import { svgElements } from "justdom-three/svg";

render(Scene, { portalPlugins: [svgElements()] });
```

A single panel can carry it instead, through `dom(ctx, tree, [], { plugins: [svgElements()] })`.
Without the plugin an `<svg>` is the CSS box it also is — background, border, radius, its place in
the flow — and nothing inside it is drawn or measured. With it, the `<svg>` stays the box it was,
its shapes clipped by its own `overflow` and by every scroller above it, and what is read is the
elements' _computed_ style, not their attributes, which is what makes a class on a `<path>`, a
`[data-xr-hover]` rule on the button around an icon, `fill: currentColor` and a CSS keyframe on
`stroke-dashoffset` work:

```css
.diagram .edge {
  fill: none;
  stroke: rgb(40, 44, 58);
  stroke-width: 2;
  stroke-dasharray: 6 4; /* dashes are cut in the shader */
  stroke-linecap: round; /* and `0 6` under round caps is a dotted line */
}

.toolbar button[data-xr-hover] svg path {
  fill: white; /* restyles through the same path a hover on the button does */
}

.selection {
  stroke-dasharray: 6 4;
  animation: march 0.8s linear infinite; /* marching ants */
}
```

**Shapes.** `<path>`, `<rect>`, `<circle>`, `<ellipse>`, `<line>`, `<polyline>` and `<polygon>` are
drawn; `<g>`, `<switch>` and an `<a>` outside a `<text>` group them. Followed:

- `fill`, `fill-opacity` and `fill-rule`; `stroke`, `stroke-opacity`, `stroke-width`,
  `stroke-linecap`, `stroke-linejoin`, `stroke-miterlimit`, `stroke-dasharray` and
  `stroke-dashoffset`; `opacity`, the group's included; `display`; `visibility`, on the shape's own
  meshes as on a box's quad, so a shape that says `visible` is drawn under a hidden `<g>`.
- `transform` and `transform-origin` on every element in the chain, the `transform` _attribute_
  included, and `transform-box: fill-box`. Chromium computes the attribute as the same property.
  WebKit leaves it out of the computed value and draws an element with only the attribute by the
  attribute as it is, about user space's origin, whatever `transform-origin` says, so there the
  attribute is parsed and applied the same way. Transforms are matrices: a shape's vertices stay in
  its own user space and each `<g>`, nested `<svg>` and shape carries its own `transform` on its
  object, so a `transform` animated on a `<g>` is a matrix write per frame.
- `viewBox` and `preserveAspectRatio`, with the viewport at the `<svg>`'s content box; a nested
  `<svg>` as a viewport, clipping what spills out of it unless its `overflow` is `visible` or
  `auto`. A `<symbol>`, an `<svg>` drawn by a `<use>` and a `<marker>` clip their content to their
  viewports the same way. A `border-radius` on an `<svg>` root that hides its overflow rounds the
  corners of that clip, as it rounds a box's. Its shapes and pictures are cut round; its text is
  still cut square.
- Geometry from the computed style where the browser exposes it as CSS (`cx`, `r`, `x`, `width`,
  `d`) and from the attribute otherwise, so a shape whose `d`, `points` or `fill` attribute is bound
  to data is redrawn when the data changes. A percentage in a shape's geometry is a share of the
  nearest viewport: `x`, `cx`, `x1`, `x2`, `width` and `rx` of its width, their `y` counterparts of
  its height, and a circle's `r`, the `stroke-width`, the dashes and the dash offset of its diagonal
  over √2, so `<rect width="100%" height="100%">` covers the viewport and follows it when it
  resizes.
- `revert-layer`, beside the other keywords that set nothing.
- A scale change, animated or the `<svg>` resizing, re-samples curves only when it crosses a
  half-octave, so a zoomed shape never shows its polygons and a slow zoom does not re-triangulate
  each frame.

**Images.** An `<image>` is a textured quad in its user space, under the same matrices as a shape.
The texture comes from the cache an `<img>` uses, shared by URL; `href` is read, and the legacy
`xlink:href` when there is no `href`. The box is `x`, `y`, `width` and `height`, a percentage of the
nearest viewport, a size left `auto` the picture's; the picture is fitted by `preserveAspectRatio`
(`meet`, `slice`, `none`). An `<image>` takes its place in the paint order, fades with `opacity`,
and is a ray target like a shape with a fill. Its load re-measures nothing. A picture that is itself
an SVG file is a bitmap of that file, as it is in an `<img>`.

**Markers.** `marker-start`, `marker-mid` and `marker-end` on a `<path>`, `<line>`, `<polyline>` or
`<polygon>` name a `<marker>`, and a copy of its content is drawn at each vertex, following the
marker's `viewBox`, `preserveAspectRatio`, `markerWidth`, `markerHeight`, `refX`, `refY` (with SVG
2's keywords), `markerUnits` and `orient` (`auto`, `auto-start-reverse` or an angle). Each copy is
one object carrying one matrix, drawn over the path's stroke and under whatever comes after the
path, styled by its own rules. A path hidden by `visibility` hides its markers. A marker whose
content names the same marker is drawn once.

```html
<defs>
  <marker id="arrow" viewBox="0 0 10 10" refX="10" refY="5" orient="auto">
    <path d="M0 0 L10 5 L0 10 z" />
  </marker>
</defs>
<line x1="0" y1="10" x2="40" y2="10" marker-end="url(#arrow)" />
```

**`<use>`.** A `<use>` draws a copy of the element its `href` (or `xlink:href`) names, at its `x`
and `y`. A `<symbol>` is a viewport: its `viewBox` is fitted into the `<use>`'s `width` and
`height`, or the symbol's own, or else the whole of the nearest viewport. An `<svg>` is one in the
same way, an inline icon elsewhere on the page included, though its own `x`, `y` and `transform` are
not followed. Anything else, a `<g>` or a shape drawn once already where it stands, is drawn again
whole, its own `transform` included. The copy inherits the `<use>`'s styles, as a browser's clone
does: a sprite whose paths set no `fill` takes the `<use>`'s, `fill="currentColor"` takes the
`<use>`'s `color`, and a hidden `<use>` hides its copy. A property counts as inherited when nothing
between the copied element and the top of the copy sets it, by its attribute, its `style` or a
different computed value; `inherit`, `unset` and `revert` set nothing, and a stylesheet rule that
sets a property to exactly the value it would have inherited reads as not setting it. A new `href`
draws the target it names, and the `<use>` looks its target up again when it is restyled. A `<use>`
whose copy would draw it again stops there.

**Text.** A `<text>` is drawn, with the `<tspan>`s and `<a>`s in it. The browser lays it out: `x`,
`y`, `dx`, `dy`, `text-anchor`, the font and its spacing, a percentage being of the nearest
viewport. It is measured as HTML text under a transform is, in a detached copy with the `<text>`'s
own transform switched off, and each text node is drawn as one textured quad in its user space,
under the same matrices as a shape. Text in a font under 64 units is enlarged by a power of two for
both steps and scaled back down, since a browser snaps a small font's ascent and descent to device
pixels; the factor is at most 1024 and the measuring `<svg>` at most 2^20 px a side, so a font under
1/16 of a unit, or under 1/16384 of the viewport a percentage places it in, stays a little snapped.
The colour is `fill`, with `fill-opacity` and `opacity`, and a colour change is a uniform write. The
texture is redrawn only when the scale the matrices give it crosses a half-octave. Each run is a ray
target by its own fill, its `<tspan>`'s `pointer-events` deciding as for a shape. Text in a
`<symbol>` or a `<marker>` is drawn in each copy, taking the `<use>`'s font and fill where it sets
none.

```html
<text x="52" y="60" text-anchor="middle" fill="white">input</text>
```

**Rays.** A shape with `cursor: pointer` is a ray target of its own, by the rule a box follows, and
forwards the ray to its element exactly as a box does, with the point on the page and
`data-xr-hover` and `data-xr-active` on the element. `pointer-events` decides which of the fill and
the stroke a ray can hit, with SVG's values: `visiblePainted`, the default, hits whatever is painted
and visible, `none` lets the ray through, `fill` and `stroke` pick one region, and `all` hits a
region with no paint. The `<svg>`'s clip trims the hits as it trims the drawing. `cursor` is
inherited, so the shapes of an icon inside a `cursor: pointer` button are clickable too, and a press
on the icon is a press on the `<path>`, which bubbles to the button in the DOM and holds the button
as well; where the button should be the target itself, put `pointer-events: none` on the icon's
`<svg>`. A `<g>` under `cursor: pointer` is a ray target too, hovered and pressed with whichever of
its shapes the ray is on, so a diagram can style a node by its group:

```css
.diagram .node {
  cursor: pointer;
}

.diagram .node[data-xr-hover] rect {
  fill: #ffe9a3; /* the ray may be on the rect or on the label beside it */
}
```

**Gradients.** A shape's `fill` or `stroke` that names a `<linearGradient>` or a `<radialGradient>`
draws it, evaluated per pixel over the shape:

```html
<defs>
  <linearGradient id="sky" x2="0" y2="1">
    <stop offset="0" stop-color="#4a90d9" />
    <stop offset="1" stop-color="#4a90d9" stop-opacity="0" />
  </linearGradient>
</defs>
<rect width="120" height="40" fill="url(#sky)" />
```

The gradient is read as SVG defines it. Its coordinates are fractions of the shape's fill bounding
box under `gradientUnits="objectBoundingBox"`, the default, and user units under `userSpaceOnUse`,
where a percentage is of the viewport. `gradientTransform` applies after them, and `spreadMethod`
pads, reflects or repeats past the ends. A radial gradient takes `fx`, `fy` and `fr`, and a focal
circle outside the end circle draws the cone between the two, leaving the rest unpainted, as
Chromium does. Whatever a gradient leaves unset, its stops included, comes from the gradient its
`href` names, down the chain, the coordinates only from a gradient of the same kind: a radial
gradient whose `href` names a linear one takes its units, transform, spread and stops, but not its
centre. A stop's colour and opacity are its computed `stop-color` and `stop-opacity`, so a
stylesheet can restyle them, and the colours between two stops are interpolated without
premultiplying, as a browser draws an SVG gradient, so a fade to a transparent stop passes through
the transparent stop's colour. The fill bounding box is exact for every shape but a `<path>`, whose
curves are sampled, so a gradient over an arc can sit a hair inside the exact box. A stroke is laid
over the fill bounding box too, so an `objectBoundingBox` gradient on a horizontal or vertical line
draws nothing, as in a browser. A gradient with no length or no radius paints its last stop's
colour, one with no stops paints nothing, and a reference to anything else draws the fallback
colour, if there is one. The stops are baked into the same ramp texture the CSS gradients use, 256
texels long. A paint that changes between a flat colour and a gradient or a pattern, on a hover say,
rebuilds the region's mesh and its geometry, and a degenerate gradient counts as a colour for this.
A change from one colour to another, or one gradient or pattern to another, writes the new paint and
rebuilds nothing.

**Patterns.** A `fill` or `stroke` that names a `<pattern>` draws its tile, repeated over the shape:

```html
<defs>
  <pattern id="dots" width="8" height="8" patternUnits="userSpaceOnUse">
    <circle cx="4" cy="4" r="2" fill="#4a90d9" />
  </pattern>
</defs>
<rect width="120" height="40" fill="url(#dots) #4a90d9" />
```

The tile is `x`, `y`, `width` and `height` in `patternUnits`, fractions of the shape's fill bounding
box by default, and its content is in `patternContentUnits`, user units by default, or fitted into
the tile by a `viewBox` and `preserveAspectRatio`. `patternTransform` applies after them, and `href`
lends what a pattern leaves unset, its content included. A tile with no width or no height, or no
content, paints nothing.

The tile is a picture: its content is written out as an SVG image, each element carrying its
computed fill, stroke, opacity, font, transform, clip, mask and markers, and decoded through the
same cache an `<img>` uses, at twice the size the shape is drawn at and at most 1024 pixels a side.
Shapes that ask for the same tile at the same size share it. Until the picture is ready, the shape
draws the tile it drew before, or else the fallback colour after the reference, or else nothing. An
edit inside the pattern draws a new picture. Being a picture, a tile draws text in the fonts the
image decoder has rather than the page's web fonts, an `<image>` in it only from a `data:` URL, and
an animation in it as it stood when the tile was drawn.

**`clip-path`.** A `clip-path` is drawn when it names a `<clipPath>` that holds one `<rect>`, the
one shape the clip box a nested `<svg>` uses can hold:

```html
<defs>
  <clipPath id="frame">
    <rect width="32" height="32" />
  </clipPath>
</defs>
<image href="sheet.png" x="-64" width="256" height="128" clip-path="url(#frame)" />
```

The rect is in the user space of the element that names it, so the element's own `transform` moves
the clip with it, and a `clip-path` on a `<g>` or a `<use>` clips everything drawn under it. On a
nested `<svg>` it is in the space the `<svg>`'s `x` and `y` are in. A `<symbol>`, a `<marker>` or an
`<svg>` a `<use>` draws, with a `clip-path` of its own, clips every copy of itself. A percentage is
of the viewport around the `<clipPath>`; one defined inside a `<symbol>` or a `<marker>` resolves
against the viewport above the template. Under `clipPathUnits="objectBoundingBox"` the rect is a
share of the element's box: for a copy, the box it is drawn in; for a nested `<svg>`, its
`getBBox()` moved out past its `x`, `y` and `viewBox`; for anything else, its `getBBox()`, read
again only when the chain that reads it is read again, which for a `<g>` is when one of its children
has an attribute changed. A `transform` on the `<clipPath>` or the `<rect>` moves the rect. The clip
intersects the viewports around the element, and trims a ray as it trims the drawing. An `<image>`
under a clip is cut down to the part the clip leaves, and a pixel around it, before it is drawn, so
a sprite sheet shifted under a clip the size of one frame costs the pixels of one frame and not of
the whole sheet. A `<clipPath>` that is not in the document when the element is first drawn is found
the next time the element's chain is read. A `<title>`, `<desc>` or `<metadata>` beside the rect is
skipped.

Not followed:

- A gradient or a pattern on text: a `url(#…)` paint on a `<text>` reads as `none`, though it still
  counts as painted for a ray, and one given a fallback colour, `url(#hatch) black`, is drawn in
  that colour. `mask`, filters, `<foreignObject>` and `vector-effect`.
- A gradient or a pattern that is not in the document when the shape is first drawn is found the
  next time the shape's `fill` or `stroke` changes.
- A `clip-path` of any shape but the rect above — a circle, a path, two shapes, a basic shape such
  as `inset()` — clips nothing, and so does a `clip-path` on an `<svg>` root as it stands on the
  page. The corners are square whatever the rect's `rx` and `ry`, and a rect turned or skewed
  anywhere on its chain clips to its bounding box, as a viewport under a rotation does.
- A `<switch>` choosing: every child is drawn where a browser draws the first that applies.
- `paint-order`: a shape is its fill and then its stroke.
- `stroke` on text, `text-shadow` on text (a run is a mask coloured by its `fill`), `<textPath>`,
  vertical writing modes, and a text node placed one character at a time (`x` or `rotate` with a
  list of values), which is drawn as one run from where its characters start. As with HTML text, a
  stylesheet rule that reaches above the `<text>` to style a `<tspan>` does not apply to the
  measured copy.
- A `<use>` target that appears only after the `<use>` mounted, such as a sprite fetched and
  injected later.
- An edit inside a `<marker>`, a `<symbol>`, a `<clipPath>`, a gradient or a pattern reaches every
  copy when the template is inside the panel, wherever its `<defs>` sits there; one elsewhere on the
  page is drawn as it was first read, since the portal observes only its own panel.
- Markers and the copies a `<use>` draws are not ray targets: a press on an arrowhead goes to what
  is behind it.
- A `getBBox()` read for a `clip-path` under `objectBoundingBox` forces a layout, once for each
  shape under the `<g>` it clips, and a restyle the mirror keeps to one element reads the box again
  for that child alone, so two shapes under one `clip-path` can be clipped to two boxes until the
  next attribute change on one of the `<g>`'s own children.

Three things to know. Dashes are cut in the shader, so a `stroke-dashoffset` animation writes a
uniform and builds nothing, but a pattern keeps only its first 64 entries after an odd list is
doubled. SVG text runs draw themselves, one draw each, and are not batched with the panel's HTML
text. And a shape's curves are sampled for the scale inside the `<svg>`, not for how sharply the
panel is drawn, so an icon on a panel held close can show its polygons where the label beside it
does not.
