# Why justdom

The slides of a short talk on why justdom exists and the hard problem it solves, as a page that also
runs in a headset. The site serves it at
[justdom.dev/demos/slides/](https://justdom.dev/demos/slides/), beside the demos, but the demos page
does not list it: its `package.json` says `"justdom-site": { "listed": false }` (see
`site/README.md`).

## Running it

```
npm run dev        # http://localhost:5173/demos/slides/
npm run build      # what `rush build` runs
node tests/xr-check.mjs   # a session on the emulated headset, driven by a script
```

`tests/xr-check.mjs` enters by the cover, checks the projector screen, which boxes stand off the
slide and a change of slide, steps through the deck with the controller's ray and leaves by the
cover again, then enters and leaves by the counter's headset button on slide 2 and switches the
frame rate panel on and off, in headless Chromium. `.github/workflows/driven.yml` runs it on pull
requests.

On a page, the arrow keys, Page Up and Page Down (what a presentation clicker sends), Space, Home
and End step through the slides, and so do the buttons in a slide's bottom right corner. A click on
a slide's left half goes back, and on its right half moves on. The address follows the slide on
show, as `#1` to `#11`, so a reload comes back to it.

On a platform that can open an immersive session, the cover offers one: **Step inside the slides**.
There is no Enter VR button in the corner of the page, as in the demos. The cover's control presses
justdom-three's XR button, which `xr.ts` builds and keeps off the page. In the session the deck
hangs in front of the viewer as one panel, the page's own element mirrored by justdom-three, so a
controller's click on a slide steps it the same way and the cover's control, now **Back to the
page**, ends the session.

Every slide's counter also has a headset button beside its steps, which opens a session from the
slide on show and, in a session, ends it; where no session can be opened it links to the slide on
show under the emulator. In a session the counter adds an **FPS** button, which puts up
justdom-three-ui's frame rate panel in the corner of the view (or, under the emulator, the chip on
the page) and takes it down again. Frames are only counted while the panel is up, so each showing
starts a new chart.

The session sets the deck in a dim room, on a pull-down projector screen, with a projector on the
ceiling behind the viewer whose beam is drawn before the slide, so the slide covers it and is never
tinted. On the slide, the few boxes it is built round stand off it: its cards, rows and code, its
pictures and the cover's control, three at most on a slide. Their depths are written as `--z` in
`src/index.css` under `body[data-session]`, which the entrance animation turns into a `translateZ`,
so they shift against the slide as the head moves and cast a shadow on it. The headings and the text
stay on the screen, and the page itself stays flat. The counter is drawn 8 mm in front of the slide
on every slide, as an overlay, since it has to stay over a slide that is leaving to take its clicks.

A change of slide keeps the slide on the screen, as a projector would, and moves its layers instead.
The slide that was on show stays over the next one for 400 ms (`LEAVE_MS` in `src/main.ts`) and
fades, its raised boxes sinking back onto the screen, while the next slide's raised boxes rise out
of the screen to their depths one after another. A slide stepped past before its boxes have come up
is taken down at once instead, so clicking through at speed changes slides outright. On the page the
same change is a crossfade, under the counter.

Where no session can be opened, the cover links to the same page under `?emulator`, with an emulated
headset; `?emulator=bare` leaves out the emulator's panels.

## How it is put together

| File                 | What it is                                                                                                                                                                     |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `index.html`         | The slides, one `<section>` each on a 1920 by 1080 canvas, with the speaker's notes in an `<aside>` that is not shown.                                                         |
| `src/index.css`      | The deck's look, then the page around it, the counter, the cover's control, and the depths the slide's parts stand at in a session.                                            |
| `src/main.ts`        | Shows one slide at a time (two while one leaves), scales the deck to the window, wires the keys and the counter, and offers the headset through `justdom-xr`'s `offerHeadset`. |
| `src/deck.ts`        | The arithmetic of stepping: the address, the keys and the scale, tested in `deck.test.ts`.                                                                                     |
| `src/HeadsetDoor.ts` | The cover's control, which follows whether a session is running.                                                                                                               |
| `src/NavTools.ts`    | The counter's headset and FPS buttons, and the switch the frame rate panel follows.                                                                                            |
| `src/xr.ts`          | The renderer and the XR button, loaded only where a session can be opened.                                                                                                     |
| `src/Scene.ts`       | The deck as one panel, 1.54 m wide and 1.6 m in front of the viewer, while a session presents.                                                                                 |
| `src/screen.ts`      | The room round the panel: the projector screen it hangs on, the projector and its beam, and a dim light.                                                                       |

The deck's text and look come from the talk's slides. The three demo stills in `src/assets/` are
copies of the site's, from `site/public/screenshots/demos/`, taken in December 2026. Rush does not
let a project's build depend on another project's files, so a new recording of a demo does not reach
the slides until it is copied here again. The fonts are Space Grotesk, Inter and JetBrains Mono,
from Google Fonts.
