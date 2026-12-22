# Round-two prototypes (not for merge)

Switch-guarded diffs, bench scripts and one profile log from the second review of the DOM mirror.
They are evidence for the report, not code to ship. Nothing here has run on a headset.

Base commits: `3750b5ad` (develop) for the mirror and paint diffs, `2e00f1f7` (the head of #333) for
the gates diffs, `c9f949d9` (#334) for the bench diff. Apply with `git apply` on that commit.

| File                                                    | What it is                                                                              | Switch                            |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------- | --------------------------------- |
| `gates-1-hold.diff`                                     | resolve gates under the atomic lane's hold, with tests                                  | none                              |
| `gates-1+2-hold-and-owner.diff`                         | the above, and defer a gate whose owner is queued                                       | none                              |
| `gates-1+2+3-slim.diff`                                 | the above, and gate state without an object or closure                                  | none                              |
| `gates-4-fastpath-no-gain.diff`                         | a fast path that gave no gain, kept as a record                                         | none                              |
| `gates-5-bench-frames.diff`                             | frames in `benchCases.js` so gates exist; a gates column                                | `BENCH_FRAMES=1`                  |
| `mirror-restyle-paint-ledger.diff`                      | `record.paint` for structural restyles; a ledger on top                                 | `PAINT_SPLIT=1`, `STYLE_LEDGER=1` |
| `mirror-settle-size.diff`                               | a `room` signal so an append marks no existing row                                      | `ROOM=1`                          |
| `mirror-idle-clock.diff`                                | a ledger in `animatedStyles` and `transformed`                                          | `CLOCK_LEDGER=1`                  |
| `_instrument.diff`                                      | a mirror handle `idle.bench.js` needs                                                   | none                              |
| `paint-1-layertree.diff`                                | early exit in the layer tree's splitter search                                          | none                              |
| `paint-2-ordergate.diff`                                | a gate on the per-frame layer-order walk (withdrawn)                                    | none                              |
| `paint-3-hitindex.diff`                                 | hit index reject and inverse keep (reject withdrawn)                                    | none                              |
| `paint-4-reraster.diff`                                 | a text re-raster as a patch                                                             | none                              |
| `paint-all.diff`                                        | the four paint diffs together                                                           | none                              |
| `_steady.bench.js`, `idle.bench.js`, `paint-*.bench.js` | the benches behind the numbers; copy into `packages/three/src/elements/` to run         |                                   |
| `alloc.browser.mjs`                                     | allocation sampling of the idle Desk in the emulator; copy into `packages/three/bench/` | `SECONDS`, `LOOK`, `CHROMIUM`     |
| `desk-alloc.log`                                        | that script's output for the Beige Box look                                             |                                   |

Known failures with a switch on: the bench-count ceilings (`PAINT_SPLIT`, `ROOM`), three list-marker
tests (`STYLE_LEDGER`), and two prepared-step tests whose helper reads sampler 0 (`paint-4`).
