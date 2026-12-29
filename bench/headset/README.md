# Headset measurements

What the DOM mirror's performance changes did on a Meta Quest 3, December 2026. A row compares two
builds of a demo running on the headset, so a review can read whether a change helped without
looking for the pull request's description. Changes that did not help are here too.

## How to read the tables

Each figure is the median over the runs of one build, and the range in brackets is its lowest and
highest run. The commit pair is the build before the change and the build with it. Some pairs are
scratch branches that add a counter to both builds.

- **Runs.** Four runs a side unless the row says otherwise, in the order before, after, after,
  before, so that the headset warming up favours neither build. The night of 17 December alternated
  before and after instead. A run starts a fresh page and session and, on the Desk and the periodic
  table's idle runs, warms up for 90 seconds or more.
- **Pass.** The change's median has to be better than every run of the build before it. A tie is no
  pass. After most passes the pair ran again, and the row then gives the second set, marked
  "confirmed".
- **No pass** means that these runs showed no gain. It does not prove that there is none. Runs of
  one build differ by up to about 10% on the log row task, so a small gain can stay hidden.
- **Compare within a row.** The headset, the demo and the base commit change between days, so two
  rows' milliseconds are not on one scale.

The cases:

- **Log row.** The Desk's log is full at 40 rows, so each new row also removes the oldest. The
  figure is the length of the timer task that adds the row, which includes the mirror's
  `MutationObserver` callback. The head is still.
- **Desk idle.** The Desk with its clocks and charts running, and nobody touching it.
- **Note typing.** A simulated controller types "hello desk" and Enter on the Desk's keyboard.
- **Desk hover** and **ray sweep.** A simulated ray moves over three disks and the note field.
- **Tile hover, view switch, Play.** The periodic table: a ray rests on 18 tiles in turn, a press
  picks another view, and the Discovery view plays through the years. The table now shows an update
  indicator, which these runs did not have; `?indicator=off` leaves it out.

"Callback" is the time the page spends in one XR frame, before the browser takes over. At 120 Hz a
frame has 8.3 ms, at 72 Hz 13.9 ms.

## The Desk's log row over the month

| Build                                                                                        | Log row task, ms    |
| -------------------------------------------------------------------------------------------- | ------------------- |
| `7993467`, 17 December, before this work                                                     | 11.4 (10.6 to 11.9) |
| `20f26c1`, 19 December, after #342                                                           | 5.9 (5.64 to 6.05)  |
| `d452cd9`, 22 December, [#361](https://github.com/apendua/justdom/pull/361) before its merge | 4.0 (3.92 to 4.08)  |

These come from different days, so read them as the size of the change and not as an A/B.

## Merged changes

| Change                                                                                                                               | Commits              | Case and figure                                | Before                 | After                  | Result           |
| ------------------------------------------------------------------------------------------------------------------------------------ | -------------------- | ---------------------------------------------- | ---------------------- | ---------------------- | ---------------- |
| [#327](https://github.com/apendua/justdom/pull/327) the portal's container stays out of the out-of-flow signal                       | `7993467`, `3519ab7` | Log row, ms                                    | 11.30 (10.83 to 11.55) | 10.78 (10.31 to 11.16) | Pass, by 0.05 ms |
|                                                                                                                                      |                      | Log row in the Night Ops look, ms              | 12.30 (12.11 to 12.55) | 11.20 (10.68 to 11.24) | Pass             |
| [#329](https://github.com/apendua/justdom/pull/329) a moved row restyles alone, with #327 in it                                      | `7993467`, `529fbd8` | Log row, ms                                    | 11.28 (10.89 to 11.47) | 7.16 (6.90 to 7.27)    | Pass, confirmed  |
|                                                                                                                                      |                      | Frame gaps over 25 ms, a minute                | 51.7 (47.6 to 55.7)    | 25.8 (23.3 to 32.4)    | Pass, confirmed  |
| [#330](https://github.com/apendua/justdom/pull/330) flat box varyings                                                                | `7993467`, `4c83101` | Desk idle, GPU ms a frame                      | 7.31 (7.25 to 7.34)    | 6.81 (6.79 to 6.85)    | Pass             |
| [#332](https://github.com/apendua/justdom/pull/332) fewer allocations per signal node                                                | `7993467`, `d18dccb` | Desk idle, MB allocated a second               | 8.41 (8.31 to 8.47)    | 8.21 (8.12 to 8.29)    | Pass             |
|                                                                                                                                      |                      | Log row, ms                                    | 10.91 (10.72 to 11.02) | 10.43 (10.29 to 10.57) | Pass             |
| [#340](https://github.com/apendua/justdom/pull/340) a positioned box re-measures only when a box above it moved                      | `cc42cfb`, `3a4f574` | Log row, ms                                    | 6.91 (6.70 to 7.43)    | 6.81 (6.45 to 6.93)    | No pass          |
|                                                                                                                                      | `cc42cfb`, `3fd9fbd` | Note typing, callback ms                       | 13.9 (13.6 to 14.2)    | 13.8 (13.6 to 14.1)    | No pass          |
| [#341](https://github.com/apendua/justdom/pull/341) a text node's style as one node                                                  | `cc42cfb`, `019bd8a` | Log row, ms                                    | 6.95 (6.76 to 7.21)    | 7.04 (6.88 to 7.30)    | No pass          |
| [#342](https://github.com/apendua/justdom/pull/342) a text node reads its layout as a plain value                                    | `1f691fe`, `2354f07` | Log row, ms                                    | 6.76 (6.49 to 6.95)    | 5.84 (5.71 to 6.45)    | Pass, confirmed  |
| [#344](https://github.com/apendua/justdom/pull/344) instance buffers send only what changed                                          | `20f26c1`, `c741bd8` | Desk hover, buffer kB a frame                  | 4.63 (4.62 to 4.64)    | 1.30 (1.29 to 1.31)    | Pass, confirmed  |
|                                                                                                                                      |                      | Desk hover, callback ms                        | 14.25 (14.2 to 14.5)   | 14.2 (14.0 to 14.3)    | No pass          |
| [#345](https://github.com/apendua/justdom/pull/345) batched boxes on a ray-only layer                                                | `20f26c1`, `663733b` | Desk idle, callback ms                         | 9.25 (9.1 to 9.3)      | 8.65 (8.5 to 8.7)      | Pass, confirmed  |
| [#346](https://github.com/apendua/justdom/pull/346) one-byte text arrays                                                             | `20f26c1`, `6686f92` | Note typing, texture kB a frame                | 9.39 (9.33 to 9.63)    | 0.86 (0.74 to 0.87)    | Pass, confirmed  |
|                                                                                                                                      |                      | Desk idle, MB allocated a second               | 8.02 (7.99 to 8.08)    | 8.04 (8.03 to 8.06)    | No pass          |
| [#347](https://github.com/apendua/justdom/pull/347) one node for rare style features                                                 | `20f26c1`, `983172a` | Log row, ms                                    | 5.65 (5.53 to 5.82)    | 5.79 (5.67 to 5.97)    | No pass          |
| [#348](https://github.com/apendua/justdom/pull/348) and [#349](https://github.com/apendua/justdom/pull/349) rays cast at a hit index | `6f6f026`, `b0c6c85` | Desk idle, casting ms a frame                  | 0.788 (0.724 to 0.791) | 0.354 (0.349 to 0.368) | Pass             |
|                                                                                                                                      |                      | Ray sweep, casting ms a frame                  | 0.758 (0.742 to 0.774) | 0.397 (0.379 to 0.404) | Pass             |
|                                                                                                                                      |                      | Desk idle, callback ms                         | 8.45 (8.4 to 8.6)      | 8.2 (8.1 to 8.2)       | Pass             |
| [#358](https://github.com/apendua/justdom/pull/358) an animation of an element's own paint skips its layout reads                    | `3750b5a`, `ed1a775` | Desk idle, callback ms                         | 8.75 (8.7 to 8.9)      | 8.7 (8.5 to 8.7)       | No pass          |
| [#361](https://github.com/apendua/justdom/pull/361) a row moved under a stripe skips its layout reads, on top of #358                | `ed1a775`, `d452cd9` | Log row, ms                                    | 5.57 (5.45 to 5.97)    | 4.00 (3.92 to 4.08)    | Pass, confirmed  |
| [#363](https://github.com/apendua/justdom/pull/363) an appended row marks nothing under the others                                   | `23cf361`, `400ee5d` | Log row, ms                                    | 5.80 (5.76 to 5.86)    | 5.80 (5.72 to 6.11)    | No pass          |
|                                                                                                                                      | `d664c68`, `b7efaed` | A list that only grows, append task ms         | 2.40 (2.23 to 2.45)    | 1.43 (1.36 to 1.46)    | Pass, confirmed  |
| [#365](https://github.com/apendua/justdom/pull/365) no Bohr model in a session                                                       | `d664c68`, `33a21ed` | Tile hover, callback ms                        | 10.75 (10.05 to 11.5)  | 4.05 (3.9 to 4.1)      | Pass, confirmed  |
| [#366](https://github.com/apendua/justdom/pull/366) every view's setting and legend built once                                       | `0422ea6`, `210f133` | View switch, 95th percentile callback ms       | 12.1 (11.7 to 12.3)    | 7.2 (7.0 to 7.3)       | Pass, confirmed  |
|                                                                                                                                      |                      | View switch, press until the panel is done, ms | 1206 (1156 to 1245)    | 1178 (1152 to 1198)    | No pass          |

Notes on single rows:

- **#348 and #349** pass by this page's rule and narrowly missed the bar their own test had, which
  was half the casting time and a `renderer.render()` no slower. Idle met the first part and the
  sweep missed it, at 48%. `renderer.render()` reads about 0.15 ms longer in both, for a reason
  nobody found. The whole callback is still shorter.
- **#363** has no effect on the log row because a full log removes a row for each one it adds. The
  growing list is a page made for the measurement, one plain block list with a row every 500 ms.
  About 0.3 ms of its saving comes back in the frame that draws the row.
- **#366** shortens the frames and not the wait. A new view shows about 1.2 seconds after the press
  either way, because the panel waits for `MAX_COMMIT_WAIT` in
  [`portalPump.js`](../../packages/three/src/elements/portal/portalPump.js).

One pair measured several changes together, on the periodic table. `23cf361` is develop before them,
and `8a30424` adds #358, #359, #360, #361 and #363:

| Case, callback ms | Before               | After               | Result          |
| ----------------- | -------------------- | ------------------- | --------------- |
| View switch       | 7.85 (7.7 to 8.0)    | 6.58 (6.4 to 6.8)   | Pass, confirmed |
| Play              | 6.6 (6.5 to 7.0)     | 5.75 (5.7 to 5.9)   | Pass, confirmed |
| Tile hover        | 11.35 (11.0 to 11.6) | 11.2 (11.0 to 11.6) | No pass         |

## Changes that were not merged

| Change                                                                                                                   | Commits              | Case and figure                         | Before               | After                | Result                                        |
| ------------------------------------------------------------------------------------------------------------------------ | -------------------- | --------------------------------------- | -------------------- | -------------------- | --------------------------------------------- |
| [#334](https://github.com/apendua/justdom/pull/334) signal gates, on [#333](https://github.com/apendua/justdom/pull/333) | `a7913d1`, `7bab1b5` | Log row, ms                             | 7.01 (6.92 to 7.12)  | 5.57 (5.25 to 5.80)  | Pass, confirmed                               |
|                                                                                                                          |                      | Callback of the frame after the row, ms | 13.6 (13.5 to 13.8)  | 14.5 (14.3 to 14.7)  | Worse in this set, no difference in the first |
|                                                                                                                          |                      | Callback of all frames, ms              | 9.5 (9.4 to 9.6)     | 9.8 (9.5 to 9.8)     | Worse                                         |
| [#343](https://github.com/apendua/justdom/pull/343) a text run redrawn at its size keeps its place                       | `20f26c1`, `e559d0e` | Desk idle, callback ms                  | 9.4 (9.3 to 9.5)     | 9.45 (9.2 to 9.6)    | No pass                                       |
| [#359](https://github.com/apendua/justdom/pull/359) a text run with another raster is written in place                   | `eb32cd9`, `9f893d8` | Desk idle, batch rebuilds in 300 frames | 11.5 (11.5 to 11.8)  | 5.3 (4.9 to 5.5)     | Pass                                          |
|                                                                                                                          |                      | Desk idle, callback ms                  | 8.58 (8.5 to 8.7)    | 8.64 (8.25 to 8.8)   | No pass                                       |
| [#360](https://github.com/apendua/justdom/pull/360) the layer tree stops early, 8 runs a side                            | `3750b5a`, `1f488bc` | Callback of the frame after the row, ms | 13.05 (12.2 to 13.7) | 12.95 (12.5 to 13.4) | No pass                                       |
| [#354](https://github.com/apendua/justdom/pull/354) ray-only meshes hidden while drawing, a prototype                    | `c46a643`, `21021da` | Desk idle, `render()` ms                | 4.65 (4.65 to 4.7)   | 4.42 (4.32 to 4.5)   | Under its 0.3 ms bar                          |
|                                                                                                                          | `1becbdd`, `22f52ce` | Periodic table idle, `render()` ms      | 2.35 (2.32 to 2.37)  | 2.07 (2.05 to 2.11)  | Under its 0.3 ms bar                          |

[#362](https://github.com/apendua/justdom/pull/362) refined the gates of #334 and closed with them.
It never ran on the headset.

## The periodic table in November and December

The demo's own source is the same in both builds, so the difference is the libraries under it. No
run of one build overlaps a run of the other on any of these figures. Idle, head still.

| Figure                            | `cb012ee`, 24 November | `1becbdd`, 19 December |
| --------------------------------- | ---------------------- | ---------------------- |
| Frames a second                   | 91                     | 109.5                  |
| Callback, median ms               | 7.05                   | 5.15                   |
| Callback, 95th percentile ms      | 8.7                    | 6.4                    |
| `renderer.render()`, mean ms      | 2.88                   | 2.37                   |
| MB allocated a second             | 23.6                   | 4.0                    |
| Enter XR until the panel is up, s | 5.94                   | 6.18                   |

The panel comes up about 0.2 seconds later than it did, and nobody has looked into why.

## Curved panels

What a panel bent onto a cylinder costs, on the periodic table at `3356550`, 29 December. One build,
with `?curve=off` for the flat arm. The columns are how many strips a box is bent in,
`CURVE_COLUMNS` in [`curve.js`](../../packages/three/src/elements/curve.js), which the build read
from the address for these runs. Idle, two runs an arm of 60 seconds, at 120 Hz.

| Arm        | GPU ms a frame      | GPU clock | Triangles a frame | Frames a second | Callback, median ms |
| ---------- | ------------------- | --------- | ----------------- | --------------- | ------------------- |
| Flat       | 2.95 (2.94 to 2.95) | 456 MHz   | 98,464            | 115.2           | 3.9                 |
| 8 columns  | 3.94 (3.91 to 3.97) | 456 MHz   | 115,768           | 114.3           | 3.9                 |
| 16 columns | 4.54 (4.54 to 4.55) | 456 MHz   | 135,544           | 114.6           | 3.9                 |
| 32 columns | 4.92 (4.90 to 4.94) | 545 MHz   | 175,096           | 114.8           | 3.85                |

The draw calls are 62 in every arm. The headset raised its GPU clock for 32 columns, which would
take about 5.9 ms at the clock of the others.

A box as wide as the table is off the true curve by up to 2.9 px with 8 columns, 0.7 px with 16 and
0.2 px with 32, by arithmetic. So 8 columns save 0.6 ms for four times the error, and 32 spend about
1.3 ms to take off half a pixel. The library uses 16.

Pointing costs the same on both. A ray over 18 tiles, four runs an arm:

| Arm        | Callback, median ms | Callback, 95th percentile ms | Frames a second        |
| ---------- | ------------------- | ---------------------------- | ---------------------- |
| Flat       | 4.30 (4.1 to 4.5)   | 9.25 (9.1 to 9.4)            | 103.1 (102.4 to 104.5) |
| 16 columns | 4.25 (4.2 to 4.3)   | 8.90 (8.6 to 9.4)            | 104.0 (103.5 to 104.3) |

GPU time was not recorded while pointing.

## What the idle Desk allocates

A sampling heap profile of `3750b5a` on 22 December, two runs. The Desk allocates 89 kB a frame at
about 72 frames a second. The rows overlap, because a sample counts for every function on its stack.

| Where                                          | Share   |
| ---------------------------------------------- | ------- |
| three.js, `renderer.render()` and all under it | a third |
| The animation clock and the restyles it sends  | 11%     |
| three.js, the tracked hands' joint poses       | 9.5%    |
| The signal library's own code                  | 8.5%    |
| SVG shapes                                     | 7%      |

## Traps in measuring

- **Allocation has two levels.** The Desk allocates about 8 MB a second in some runs and about 6.3
  in others, with either build and for an unknown reason. Compare allocation only between runs at
  the same level.
- **The periodic table's idle has two levels too,** about 5.2 ms and 4.2 ms a callback. The cause is
  unknown. Hiding the headset's own tracked hands does not settle it: the runs of 22 and 23 December
  that hid them were all at the low level, and those of 19 December at the high one.
- **`data-xr-busy` comes on twice after a press.** The first time is for the press itself and lasts
  about three frames. The panel then draws a new view in one long frame, a few frames before the
  last busy frame that at least five clear ones follow. That last busy frame is the easier mark to
  read, and it is a few frames late.
- **Leave a pressed control time to be drawn.** A press sent before the new view is up lands on the
  old one.
- **A small gain in the emulator may not show here.** #340 took about 5% off the log row in the
  emulator and nothing measurable on the headset.

## Adding a row

Build both commits, run them on one headset in one sitting, and write the case, the figure and the
commit pair in the pull request. Add the row here in the same pull request, or in the next one when
the headset run comes after the merge. Add it whether or not it passed.

The runs were made with `quest-harness`, which is not part of this repository. Its results folder
has the per-run tables, the traces and the scripts, and this page summarises its notes from 17 to 29
December.
