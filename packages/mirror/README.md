# justdom-mirror

A page's DOM as [`justdom-signal`](../signal) reads: a node's computed style, its box, where it sits
and the lines its text broke into, each a read that runs again when the page changes what it
answered.

This is the half of [`justdom-three`](../three) that follows the page. It draws nothing and imports
nothing of three.js. `justdom-three` depends on it, so an app that installs `justdom-three` already
has it, and has no reason to install it by name.

## Status

The package is internal to `justdom-three` for now. What it exports is what that package's modules
import. The exports are not documented one by one, and they can change in any release while the
version is below 1.0.

## What is in it

- **The mirror.** `DomMirror` is told of every change to the page (a `MutationObserver`'s records, a
  style sheet that changed, an animation's sample) and works out which nodes the change reaches.
- **Reads.** What a node holds, as signals: `getComputedStyleCached`, `getBorderBoxSize`,
  `getBoxOffset`, `getTextLayout` and the rest. A computation that calls one runs again when the
  mirror says that node's answer may have moved, and not otherwise.
- **Rules.** What a mutation or a style rule can reach: which attributes restyle, which selectors
  reach a sibling or an ancestor's descendants, and which changes move only the node's own box.
- **Sources with no mutation.** The clock that samples running animations and transitions, the
  watchers for attributes and animations above a panel, and a stand-in for the browser's rendering
  step, which a page loses while an immersive session runs.

The browser gives a page no way to hear that a computed style changed. Most of the rules and the
sources above exist to work that out from what the page can hear. If browsers ship a way to observe
computed styles, that part can go. Layout and text lines would still be read here.

## Entry points

| Entry                    | Holds                                                                           |
| ------------------------ | ------------------------------------------------------------------------------- |
| `justdom-mirror`         | The mirror, the reads, the rules and the sources.                               |
| `justdom-mirror/page`    | What a page with no scene uses, which `justdom-three/page` exports from here.   |
| `justdom-mirror/testing` | What a test reaches and no page does: resets, a fake clock, frames and a stage. |

The package keeps its records in module-level maps, so a page must load one copy of it. A node
adopted through one copy is unknown to another.

## Where things are

The modules are under [`src/elements`](src/elements), in the layout they had inside `justdom-three`.

| Files                                                          | What they hold                                                                                          |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `mirror.js`                                                    | `DomMirror`: what a batch of changes reaches, and which reads it tells to run again.                    |
| `mirror/records.js`, `mirror/nodeCaches.js`                    | A node's record and signals, and the per-node caches, so that a node can be forgotten.                  |
| `mirror/styleReads.js`                                         | Computed style, and the values read off it.                                                             |
| `mirror/geometryReads.js`, `mirror/placementReads.js`          | A box's size and scroll, where it sits in its parent, and what clips it.                                |
| `mirror/textLayout.js`, `mirror/measurementClones.js`          | The lines a text broke into, measured on a detached copy when a transform is above it.                  |
| `textLines.js`, `panelFrame.js`, `clipBox.js`                  | Line boxes from a `Range`, every client rect and the frame it is read in, and the arithmetic of a clip. |
| `mirror/mutationRules.js`                                      | What an observer watches, and what each kind of mutation restyles or measures again.                    |
| `css/documentStyles.js`, `css/styleRules.js`                   | The page's style sheets, followed, and what their selectors can reach.                                  |
| `siblingReach.js`, `structuralReach.js`                        | How far one selector carries a change: to a sibling, or below a child whose position moved.             |
| `css/userActionRules.js`                                       | The page's `:hover`, `:active` and `:focus` rules, made to answer the attributes a ray writes.          |
| `portal/animationClock.js`                                     | The clock that samples running animations and transitions inside a panel.                               |
| `portal/ancestorAnimations.js`, `portal/ancestorAttributes.js` | The same for animations and attributes above a panel's root, where a page themes from.                  |
| `renderingUpdates.js`, `shadowAccessor.js`                     | A stand-in for the rendering step a session takes away, and how an assigned `value` is heard.           |
| `portal/portalRoot.js`, and `flags.js` beside `elements`       | The attributes a panel and a ray write on the page.                                                     |
| `svgNodes.js`                                                  | Which nodes are SVG, and an SVG element's bounding box.                                                 |
| `dev/outlineProbe.js`                                          | What outlines mode counts.                                                                              |

The comments were written when this was part of `justdom-three`, and many explain a choice by what
draws with it. A file a comment names that is not in this package, `portal.js` or `text.js` say, is
one of [`justdom-three`'s](../three/src/elements).

## Working on it

`npm test` here runs the package's own tests under jsdom. Two checks of this code go further:

- The model test compares the mirror with the browser's own `getComputedStyle` after random changes
  to a page. It runs under jsdom with the rest, and in Chromium from
  [`bench/mirrorModel.browser.mjs`](bench/mirrorModel.browser.mjs).
  [CONTRIBUTING.md](../../CONTRIBUTING.md#the-mirrors-model-test) says how to run it and read a
  failure.
- What a panel costs, in reads and writes, is counted in `justdom-three`, by
  [`mirrorCounts.test.js`](../three/src/elements/mirrorCounts.test.js), because the count covers
  both packages. A change here that makes a read run more often fails there.

## License

MIT — see [LICENSE](../../LICENSE).
