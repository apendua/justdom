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

## License

MIT — see [LICENSE](../../LICENSE).
