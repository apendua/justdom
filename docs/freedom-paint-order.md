# `justdom-three`: paint order

A panel is drawn the way a page paints a `preserve-3d` context. This file holds the rules that code
follows. The experiment that chose this model, with its counts and its measurements, is recorded in
[`docs/freedom-paint-order-plan.md`](https://github.com/apendua/apendua.dev/blob/develop/docs/freedom-paint-order-plan.md)
in the apendua.dev repository, where the package was written. Where the two differ, this file and
the code are right.

## The rules

1. Within a layer, paint order alone decides what covers what.
2. Between layers, geometry alone decides. Where two layers overlap on screen, the one nearer the
   viewer is drawn over the farther, whatever either paints. Coplanar layers are drawn in paint
   order.
3. The hit test agrees with the drawing. A press lands on the nearest thing the ray meets, and among
   things level with it, on the one drawn last. Between panels the nearest panel's hit wins, and an
   object registered outside the panels takes the press by distance.
4. A layer that crosses another layer's plane is split at that plane, and each piece is drawn on its
   own side of it.
5. Every clip that cuts a drawing cuts its ray target the same way.

Nothing inside the panel writes depth. Paint order does the work inside a layer, the order of the
layers' planes does it between layers, and depth does it against the scene: everything the panel
draws is depth-tested, so an opaque hand drawn before the panel hides it.

## Layers

`getLayer(element)` in `paintLayers.js` is the element itself when it is the portal's root, an
overlay (`isOverlay`) or transformed out of its parent's plane (`hasDepthTransform`), a `translateZ`
as much as a `rotateY`, and its parent's layer otherwise. A box that clears a sibling is not a
layer; it is painted in order after that sibling. An SVG element is never a layer: what is inside an
`<svg>` is drawn within the `<svg>`'s content level. An element's `::before` or `::after` is drawn
in its element's layer and ordered as its first or last child would be, unless it is positioned with
a positive `z-index`. Then it is an overlay and a layer of its own.

Inside a layer, `getDrawLevel` counts from the layer's root, which is level 0. A box is one level
past its parent, its content one past the box, and an element that clears siblings
(`getClearedSiblings`) is one level past everything they draw. Only a positioned or transformed
element clears, and it clears each sibling it overlaps that a page paints under it: the earlier
siblings in its own painting layer (`getPaintLayer`), every sibling in a lower one, and every
sibling in the flow, earlier or later. A box with a negative `z-index` clears nothing, and no flow
sibling clears it. A cleared sibling in another layer and a child that is a layer are left out of
the count. Where one of two things whose painted bounds overlap clears the other, they do not share
a level, and the one painted later has the higher level. Two flow siblings are not ordered against
each other, and a box with a negative `z-index` is level with the flow siblings it covers. Both are
among the limits the `paintLayers.js` header lists. Within one level, any order is correct. There is
no exception for an opaque box: an opaque card climbs past what it covers as a translucent one does.

Every element is placed flat on its layer's plane. An overlay stands `OVERLAY_LIFT` in front of its
parent's content and every other element level with it (`placement` in `div.js`), and the layer's
own transform puts the layer where the page does. The box's quad sits in its element's plane, and
its content in the same plane.

A painted bound is the border box, grown by the element's own text's shadow (`getPaintedBounds`).
With a transform of the element's own it is the axis-aligned box around the four transformed
corners. A pseudo-element's is what its quad covers. The 2 px a run's glyphs can come out wider than
their box is not in it, which is one of the limits the `paintLayers.js` header lists.

## Bases and the band

Each layer draws from a base, `getLayerBase`, and every order in the layer is its base plus its
level (`getRenderBand`). A base is a `PIECE_BAND` (4,096 levels) a place in the walk, so a layer's
draws never reach the next layer's.

The walk (below) writes a base only when it moves, a first base included. The mirror's effects then
write each mesh's order from the base, at the top of a later frame. The batch, the cut and three's
sort read the orders in the frame the base moves, so the walk also moves the meshes itself in that
frame (`#rebase` in `layerOrder.js`): every mesh under the layer's object and no nested layer's that
draws colour and is in the old band goes to the same level in the new band. A layer placed for the
first time has no old band, so each of its meshes in another band than its new base's goes to it, at
its level. A blank mesh, the blocker or the depth quad, keeps an order of its own. Then the batch
lays its draws again.

Before any walk, a layer's base is the count of layers it is nested in (`getElevation`) times
`PIECE_BAND`.

In a panel another panel passes through, a layer's base is in the first slot it is drawn in (_Panels
and their slots_): the slot it falls in whole, or the first one the walk reaches that it is not
skipped in. A layer of any other panel has its place's base in the panel's one slot.

## The tree

`layerTree.js` builds a binary space partition over the layers' planes, in the panel's frame, as
Chromium's compositor does for a `preserve-3d` context. Its rules:

- **When it is built.** When a layer appears or goes, or when a layer's plane moves: its object's
  matrix in the panel's frame, or its border box's size, changes. The matrix is composed from the
  local matrices between the layer's object and the container, so a panel that moves in the world
  builds nothing. A layer's content changing builds nothing either.
- **Splitters.** Parent first: of the polygons left, the ones nested in the fewest layers, then of
  those the one that splits the fewest others, and of equal ones the first in tree order.
- **Coplanar.** Two layers are coplanar when every corner of one is within `COPLANAR` (0.01 px) of
  the other's plane. They share a node. A plane is never split by a plane it is coplanar with.
- **Paint order within a node.** The pieces of one node draw in the order a page paints their
  layers' roots (`comparePaintOrder`). Two roots are compared where their paths from the panel's
  root part: the two children of their nearest common ancestor that hold them are ordered by
  `getPaintLayer`, a negative `z-index` first, then the rest, then a positive one, and tree order
  within each. A root paints before the layers inside it. Only the sign of a `z-index` is read.
- **Half-planes.** A piece carries at most `MAX_HALF_PLANES` (8) half-planes. A piece that would
  need more is drawn with its first 8.

## The walk

Every frame, in `onLateFrame` before the batches flush, the panel walks its tree back to front from
one viewpoint, taken into the panel's frame: in a session the XR camera's position, the midpoint of
the eyes, and outside one the scene camera's. Both eyes draw that one order. The walk gives each
piece a place in order, and the first piece of a layer it visits gives the layer its base.

A layer with no plane to give, one with no area or past a perspective's eye, is drawn whole after
the rest. A layer the page has taken out stays in the panel's set until the mirror's flush reports
its removal, which the flush's budget can leave for a later frame. It keeps the base it had, so a
closing menu does not draw over the panel meanwhile. The layer after it can take that base, and the
two then share a band for a frame or two.

## The cut

A layer cut in pieces draws its first piece with its own meshes and each further piece with a proxy
of each mesh: the same geometry and instances, a material of its own made from the mesh's, hung
under the mesh, and out of the raycast. Each draws only on the kept side of its piece's half-planes
(`halfPlanes.js`). The two pieces of one split test the same plane with opposite signs, so the seam
has no gap and no pixel is drawn twice. The planes are in world space, written each frame the layer
stays cut, so they follow the panel when it moves.

The cut runs after the batches flush (`LayerOrder.cut`), so the draws it copies are the ones this
frame draws.

A proxy the cut no longer needs goes to a spare list by the material it was copied from, holding no
geometry, texture or instances, and the next piece of a mesh of its kind drawn with that material
takes it back. A material's spares go when it is disposed, and the rest with the panel. Nothing is
made a frame once the pools hold what the panel needs.

## The batch

A panel in paint order draws its boxes and its runs of text with one shader, in one stream of
instances sorted by order (`paintBatch.js`). The box and text batches still take their members in
and keep what they know of them, and hand them to the paint batch, which draws them.

- **A draw is a stretch of the panel's order.** It runs on across layers and nodes, since nothing
  writes depth to undo the order. It breaks before an instance that a mesh drawing itself comes
  before (a picture, a shape, a caret, a run the text batch declines), at the edge of a cut layer's
  band, at the band of each of its further pieces, and at a run whose array would be the sixteenth.
  A further piece is a proxy the batch does not walk, so a draw that ran on across its band would
  take the order of its first instance and draw a layer in front of the piece under it.
- **A cut layer draws apart.** The walk finds the cut layers before the flush and writes them in the
  cut plan the batch reads (`CutPlan.isCut`, `paintPlan.js`), and their content goes in draws of
  their own, which the cut copies for the further pieces. When the set of cut layers or the bands of
  their pieces change, the walk answers that the batch must lay its draws again, and `flushBatches`
  tells the batch so. A layer a crossing panel leaves whole is not cut, and shares draws with its
  neighbours.
- **A draw ends where the slot changes.** Another panel's slot can come between two of a crossed
  panel's, so a draw that ran on from one slot into the next would draw the second slot's layers at
  the first's order, under the other panel.
- **Ink.** While another panel crosses the panel, the walk answers that the batch keeps ink, and
  `flushBatches` tells it so (`keepInk`). Then each rebuild keeps, for each band, the box its
  instances draw in the container's frame: a box's unit quad through its matrix, a run's size, and a
  decoration's quad grown by its reach, as the vertex shader draws them (`Ink.inkOf`). Clips are not
  read. A patch grows the box and never shrinks it, so the box can be larger than the ink but not
  smaller. A band a mesh drawing itself is in has no ink, since such a mesh can change with no
  flush. A flush marks the bands whose box is new, came out different from the last rebuild, or
  grew, and the panel's order tests their layers again (`Ink.marks`). A panel nothing crosses keeps
  no ink, and its rebuilds and patches pay nothing for it. Ink starts afresh, every band marked,
  with the rebuild that follows the first crossing, so the walk that starts a crossing reads none.
- **Attributes.** A run is packed into the box batch's nine instance attributes, so the count stays
  at sixteen. `aSize.z` is a box's gradient header, from 0 up, or `-1 - array` for a run, where
  `array` is the run's slot among the arrays its draw samples. Fifteen arrays and the gradient ramp
  are WebGL2's sixteen guaranteed texture units.
- **What draws around a box.** An outline's ring and a box's shadows are instances in the same
  stream, told from a box by a negative `aSize.w`. A shadow draws at its rung of the box's level
  (below). A ring draws at `RING_PLACE`, a quarter level short of the end of its layer's band, so a
  layer's rings draw over all of the layer and under the layers after it.

## The depth quad

The root has one depth quad (`createDepthQuad` in `blocker.js`) stretched over its border box, in
the root's plane. It writes depth and no colour, and is drawn last in the panel's last slot (below),
so the panel hides what is drawn after it, other panels included. It is drawn last and not first so
that a piece behind the root's plane under a translucent root is not cut by the root's own depth.
Each panel's quad has a material of its own, which the panel disposes, so code that changes a
material it finds under one panel does not reach another's.

Every other material on the panel tests depth and writes none.

## Panels and their slots

Each frame, the first panel to walk orders its renderer's panels by a tree of their own
(`sortPanels` in `panelOrder.js`): one `LayerTree` over the ordinary panels' roots, in world space,
walked back to front from the same viewpoint as the panels' own walks. A slot is `PANEL_PIECES`
(256) places of a `PIECE_BAND` each, 2^20 orders, and the last place is the depth quad's. Each piece
of a panel the walk visits takes the next slot, from 0, and the panel draws its whole walk once in
each of its slots. These are the rules:

- **The tree is built** when a panel joins or leaves the renderer's, or an ordinary panel moves in
  the world, changes size, or is shown or hidden (`movedInScene`), and walked every frame. The
  viewer moving builds nothing. The tree, its polygons and their half-planes are kept between
  builds, and the walk hands the slots out again each frame.
- **A panel that is not shown**, hidden by its own `visible` or an ancestor's or out of the scene,
  gives the tree no plane. It takes a slot after the tree's, as a panel of no size does.
- **A panel that passes through another** is cut along the other's plane, as a layer is cut inside a
  panel. The tree is made `onlyWhereMet`: a panel that crosses a splitter's plane only outside the
  splitter's rectangle is not cut, but goes whole to the side its middle is on, unless it passes
  through another panel of the set that is not wholly on that side, in the plane, across it or
  beyond it (`#meetsAcross`). Then it is cut, so that the part of it across the plane is ordered
  against that panel. So only panels whose rectangles meet are cut, and two panels that straddle
  each other's planes apart, like a tilted keyboard between two flat panels, are ordered by their
  middles.
- **A cut panel's pieces** take a slot each, and the other panel's slot falls between them. Each
  layer of the panel is drawn in the slots its ink reaches, and cut only by the half-planes that
  pass through it. The ink is the box the batch keeps for the layer's band (`Ink.inkOf`), and each
  slot's piece of the panel does one of three things to it, by the shader's sides with no tolerance
  (`inkOutcome`): every corner dropped by one of its half-planes skips the layer in that slot, every
  corner kept by all of them draws it whole there, and anything else cuts it there. A layer whole in
  one slot is drawn once, by its own meshes at that slot's base, with no proxy and no half-plane.
  Every other layer is cut in each slot it is not skipped in, by its own half-planes first and then
  by the slot's, which are written in world space as they are (`writeHalfPlanes`). The first of
  those slots is drawn by the layer's meshes and the rest by proxies, as a layer's further pieces
  are. A layer with no ink yet, one with a mesh that draws itself in its band, one at a place past
  the slot's, which shares its band, and one skipped in every slot are cut in every slot. The root's
  meshes are the ones in its own band that are not the batch's draws, since the depth quad, the
  blocker, the loading frame and the other layers' draws hang under the root's object too. A layer
  the panel's own tree cuts is tested by its whole ink, for each of its pieces.
- **Outcomes** are kept for each layer by the piece of the renderer's tree, not by the slot, since
  the walk hands the slots out again every frame. They are made again when first read after the tree
  of the panel's own layer (world, overlay or HUD) in the renderer's builds, and for a layer whose
  ink a flush changed (`Ink.marks`). A build of the panel's own tree changes nothing they are made
  from: a layer whose plane moved moved its ink, which the flush marks, and a new layer has no ink
  yet. A stale outcome is made again where it is kept, so nothing is emptied or made a frame. The
  walk reads the ink the last flush left, so a layer whose ink has just grown across another panel's
  plane draws one frame on its old side. The viewer moving tests nothing.
- **A panel no other panel passes through** is one piece and one slot, drawn whole, and a
  translucent root blends over what is behind it.
- **The depth quad** draws last in the panel's last slot, uncut. Everything the tree puts after a
  piece of the panel is in front of that piece, so only what comes after the whole panel can be
  behind it, and that is what the quad hides.
- **Coplanar panels**, within `PANELS_COPLANAR` (10 µm) of each other's plane, share a node and draw
  in the order they joined the renderer. The tree is kept between builds, so a tie that followed the
  viewer would follow where the viewer stood at the last build instead.
- **Layers** (`PortalOptions.layer`): the world's panels, the overlays and the HUD panels are each
  in a tree of their own, built and walked the same way, a layer at a time in that order. The
  world's pieces take the slots from 0, the overlays' those from `OVERLAY_SLOT` and the HUD's those
  from `HUD_SLOT`, or from the slot after the layer below's last when that layer takes more. A panel
  outside its layer's tree, hidden or of no size, comes after the rest of its layer, far to near. A
  layer's middles alone do not order it: a frame rate readout hung off to the side of the eye, in
  front of a menu card straight ahead, has the farther middle. Drawn first, its depth quad hid the
  card behind it, and the sky showed through its translucent background. Each layer but the world
  starts with a depth clear (`createDepthClear`), which only the first of its panels drawn in a
  render runs for each camera.

When the renderer's last panel leaves, every tree lets go of the roots its pooled polygons hold
(`LayerTree.release`).

The pieces past a slot's last place but one share that place, and a layer with a piece there is
drawn whole, not cut.

About 95 slots fit under the strips at `HANDLE_RENDER_ORDER` (10^8). A slot is a piece of a panel,
so a panel cut in two takes two. A scene with more pieces draws its nearest pieces' slots past the
strips. The cursor and the drag ghost at `OVERLAY_RENDER_ORDER` stay above every slot.

## The hit test

`onTop` in `interactions.js` sorts the hits by distance. The nearest wins unless hits within `LEVEL`
(a micrometre) of it are drawn after it, and then the last drawn of those wins. Of those drawn at
one order, the one painted later in tree order wins, as on a page (`isLaterInTree` in
`drawOrder.js`, which reads each hit's element from `objectNodes`, the map every portal keeps of the
node each of its objects mirrors). A `::before` or `::after` is read from `generatedObjects` and
placed where a page paints it: a `::before` after its element's own box and before its children, an
`::after` after everything inside its element, so an in-flow `::after` over a child takes the hit.
Each mesh a ray can meet on a panel registers how far past its `renderOrder` it draws
(`registerDrawOrder` in `drawOrder.js`), and `getObjectDrawOrder` reads the sum. A batched box
registers `BOX_BUCKET_BIAS`, since its ray target is its element's mesh and the panel's one batch
lays it at `renderOrder + BOX_BUCKET_BIAS` (`#walk` in `paintBatch.js`), half a level later. The
box, the picture, a pseudo-element's box, the run, the caret, the checkbox's tick and the SVG shape
register. A mesh that did not register reads as `-Infinity`, so where a hit is on no panel the
nearest wins as it was found.

A blocker, the panel's or an overlay's, sits a little behind the box it covers, so that what the box
draws is met first. A ray meets it wherever the ray crosses the box's own plane inside the box, and
nowhere else (`meetAtBox` in `blocker.js`). Its own quad behind would answer wrongly for a slanting
ray at either edge: a ray past the box's edge can land on the quad, and a ray inside the opposite
edge can leave the quad's footprint before it reaches the quad's plane.

A split needs nothing on the ray side: a ray meets a plane at one point, and that point is on one
side of every other plane. A piece behind the root's plane is farther along the ray than the root's
box, so the root takes the press there.

A layer of a crossed panel whose own meshes draw in a later slot than the panel's first, whole or
cut, draws past every order of the first slot. The cast and the scan compare a hit at the base the
layer would have in the panel's first slot instead (`toHitOrder` in `drawOrder.js`), which each walk
writes for the bands it moved (`setHitShift`), so a tie between two level hits goes the way it would
if every layer were cut in every slot.

### Two hit tests, one order

A panel finds the element under a ray in two ways. The cast above meets ray targets only: the
elements `isInRayTarget` admits (a clickable element, a drag source or a field's label, and what
sits inside one), the lists, and the panel's blocker plane, which registers no draw order and so
loses to anything level with it. It serves presses and hover. The scan, `hitElement` in
`input/dragAndDrop.js`, visits every element, and serves what the cast does not: a drag's target
each frame, the thumbstick's wheel on a list's gaps or the panel's background, and the missed-press
note in development. Rule 3 holds for both, so the scan follows the cast's order.

The scan's rules:

- **What it is given.** A ray in world space, not a point. Each element's object is its own border
  box, top-left origin and y down, in its own plane, so the ray meets each element at one point and
  one distance along it. A plane the ray is parallel to, or meets behind its origin, gives no
  candidate, as three's raycast keeps no hit behind the ray. A plane seen from behind is met as from
  the front, as the cast meets the double-sided box and blocker, until `backface-visibility` is read
  (see Open cases).
- **What it visits.** Every element under the portal's root, last child first, a child before its
  parent. An element's `::after` is visited before its children and its `::before` after them, as a
  page orders them among its paint children. An object the mirror has culled (`visible` false) is
  passed over with all it holds. What is inside an `<svg>` is not visited: the `<svg>` is the
  target, as it is for a click.
- **What makes a candidate.** The point where the ray meets the element's plane lies inside its
  border box and inside its clip box (`getLocalClipBox`), the clip box's rounded corners included.
  An element that `visibility` hides or that says `pointer-events: none` is not a candidate, and its
  children still are. A `::before` or `::after` that a panel draws makes its element a candidate
  where the ray meets its quad, in the element's plane or, as an overlay, in its layer's, inside
  what clips the element's content (`getInteriorClipBox`), unless its own `visibility` or
  `pointer-events` says otherwise. It is drawn at its quad's rung, read as an element's box is.
- **Which candidate wins.** The cast's rule, read per element. The nearest wins, unless candidates
  within `LEVEL` of it are drawn after it, and then the last drawn of those wins. An element is
  drawn at its box's rung, the number the cast compares for the box's mesh: its `renderOrder`,
  `getRenderBand` (the layer's base) plus `getDrawLevel`, and then `BOX_BUCKET_BIAS` (R + 1/2) for a
  batched box, or `UNBATCHED_BOX_BIAS` (R + 1/4) for one that draws itself, a picture's. An element
  with no box mesh mounted, whose box has never drawn anything or been a ray target, reads as a
  batched box would. One that has been and is no longer keeps its mesh, hidden, and reads its rung
  from it. Of two at one rung, the later in tree order wins, as on a page.
- **Clips.** One predicate, `clipBoxContains` in `justdom-mirror`'s `clipBox.js`, says whether a
  point in a clip box's frame is inside it, corners included. `clipRaycast` trims the cast's hits
  with it and the scan tests its candidates with it, so rule 5 holds at a rounded corner on both
  sides. An element's own `border-radius` cuts neither: a page does not hit an element outside its
  rounded border, and neither path follows it yet (see Open cases).
- **A cut layer** needs nothing here, for the reason given above: a ray meets a plane at one point.
- **What the scan cannot name.** It names elements, never meshes. A plugin's object stays the
  cast's: a press or a wheel on one goes to the scene, and a drag over one is over the element the
  scan finds beneath it. An SVG shape is its `<svg>`, and a field's caret is its field, and a
  `::before` or `::after` is its element.
- **What it costs.** The scan visits every element of the panel, since a child can overflow its
  parent. That is affordable for a drag's frames, a wheel on a gap and one note per missed press. It
  is not for hover, which runs every frame for every ray. Presses and hover move to the scan only
  once it reads a per-layer list of boxes in reverse paint order, kept with the batch, which sorts
  that order already. That list is not built.

Where the two disagree, and which is right. On 2026-11-11 the maintainer decided that the two are to
agree on this list wherever the fix is simple and needs no change of architecture, by fixing the
side that is wrong, and that a fix that does need one comes back to the maintainer first. Two of the
fixes below do. The box over a button needs the scan on every press and hover frame, which the
per-layer list under _What it costs_ is for, and content over a sibling's box needs the scan to read
what an element draws. The other two need neither: the cast breaking a level tie by tree order,
which needs only the hits' elements, and the scan visiting pseudo-elements. The maintainer chose the
same day to build those two and not the first two, which stay known differences, with the side that
is right named. Both are built: the cast names the later of two level siblings, as the scan does,
and the scan visits each element's `::before` and `::after`.

- **Content over a sibling's box.** A run of text, or a picture an element holds, draws at its
  element's content order, R + 1, over a level sibling's box at R + 1/2, and the cast, meeting it,
  picks its element. The scan orders each element by its box, and picks the sibling. The cast is
  right, and the scan is to read what an element draws under the point.
- **A box that is not a ray target, over one that is.** A translucent cover or a badge without
  `cursor: pointer` over a button: the cast meets only the button and gives it the press, the scan
  gives it to the cover, and a page gives the click to the cover. Likewise, a card's background is
  the blocker to the cast and the card to the scan. The page is right: the cover gets the `click`,
  which bubbles through its parents, and the button hears nothing of it. Today the button gets the
  press. A press on a card's background goes to the panel's blocker, which clicks the panel's
  container element and lets the scene see the press too (`portal.js`), or to an overlay's blocker,
  which clicks the overlay and stops there (`div.js`); no element between hears it. The differential
  test compares the two only where the scan's element is a ray target or inside one
  (`isInRayTarget`), and compares nothing elsewhere.

`input/hitTest.test.js` is that differential test. It casts and scans a grid of rays, straight on
and slanting, over every scene in `test/paintOrderScenes.js` and a few of its own where draw order,
the clip, a rounded clip corner or culling decides the hit, with every element made a ray target.
Each difference it finds must be content over a sibling's box, and the count of them, per scene, is
held there, beside the count of rays compared. A difference of any other kind fails it, a level tie
included, since both now break one to the later element. Layers in different planes agree. Sibling
layers on one plane tie, since in jsdom no frame walks the layers and each keeps the base its
nesting gives it, so the walk's order between layers is not exercised by this test.

## Within a level: the rungs

Some things share one integer level R and still have to draw in a set order. The table is the
`BOX_BUCKET_BIAS` doc in `boxBatch.js`, and `boxBatch.test.js` holds the constants to it:

| Order        | What draws there                                                                   |
| ------------ | ---------------------------------------------------------------------------------- |
| R            | the level's text, and a run that draws itself                                      |
| [R, R + 1/2) | an `<svg>`'s content, shared out by `paintSlot`                                    |
| R + 1/8      | a field's caret, over the glyphs (`CARET_ORDER_BIAS`)                              |
| R + 1/4      | a picture's box, which draws itself (`UNBATCHED_BOX_BIAS`)                         |
| R + 3/8      | a batched box's outer shadows (`OUTER_SHADOW_BIAS`)                                |
| R + 1/2      | a batched box (`BOX_BUCKET_BIAS`)                                                  |
| R + 5/8      | its inset shadows, over its background and under its content (`INSET_SHADOW_BIAS`) |
| R + 1        | the next level's text                                                              |

The `<svg>` range spans the caret's and the picture's rungs, which is safe because none of the three
shares an element. It spans the outer shadows' rung too, and there the elements differ: a box a
level past an `<svg>` whose shadow reaches over it draws the shadow under some of the `<svg>`'s
shapes.

## Open cases

- **A mesh made since its effect last ran**, in a layer whose base moved, can draw one frame from
  the order it was made with. The walk's write is a step ahead of the effects, and that mesh is left
  to its effect. The follow-up is a single writer of a mesh's order: the walk for every mesh it
  places, or the effects run in the walk's frame.
- **Depth writes for overlays and swung layers.** Only the root writes depth. Something drawn after
  the panel and behind a swung card, inside the root's box, is not hidden by the card. If that
  shows, the pieces write depth in a last depth-only pass.
- **A layer seen from behind.** `justdom-three` reads `backface-visibility` nowhere, so a card
  flipped past 90° shows its content mirrored. When it comes, it is the walk's: a piece whose layer
  says `hidden` and whose plane faces away is left out of the order.
- **The drag ghost** (`takeSnapshot` in `ghostSnapshot.js`) renders the panel in the order of its
  last walk, from the headset's viewpoint, and not from the ghost camera's.
- **An element's own rounded border.** A page does not hit an element outside its `border-radius`.
  Neither hit test reads it: the cast meets the box's whole quad, and the scan its whole border box.
  When it comes, it goes in `clipBoxContains` with the element's radii, for both at once.
- **A plugin's own object.** A portal plugin may return any object, and the tree assumes every layer
  is flat. No plugin today returns anything but planar shapes, pictures and text. One that adds a 3D
  object makes it a scene object, drawn by distance with depth, and not a layer.
