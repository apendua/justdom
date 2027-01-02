# The justdom.dev site

[VitePress](https://vitepress.dev) builds the site from the Markdown here, and the Pages workflow
(`.github/workflows/pages.yml`) deploys it from `develop` to GitHub Pages.

A pull request that changes the site, the demos, the packages or the Rush configuration gets a
preview: `.github/workflows/ci.yml` deploys the build to the `justdom` Cloudflare Pages project and
comments its URL on the pull request. CI skips a draft, so the preview first appears when the pull
request is marked ready. The run reads `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` from the
repository's `staging` environment. A pull request from a fork gets no preview.

The guide (`guide/`) and the API reference (`api/`) are written by hand and committed. The guide
introduces one idea per page; the reference has a page per package, and six for `justdom-three`, and
is where every option, default and rule is stated. A package's README is a short overview that links
to both, so a claim about how something behaves lives on one reference page and nowhere else. The
sidebar for each is in `.vitepress/config.mjs`.

The landing page, `index.md`, is VitePress's home layout with one addition. `.vitepress/theme/`
extends the default theme and puts `HomeMirror.vue` between the hero and the feature cards: the Desk
demo's two clips side by side, on a page and in the emulated headset, and the few paragraphs on the
problem they show. Its clips are the demos page's files, marked up the same way, so a new recording
of Desk changes both pages.

Two folders are generated and ignored by Git. `scripts/pages.mjs` writes them, and `build` and `dev`
run it first:

- `packages/` holds a page for each published package, made from its README, and the list of
  packages, made from `rush.json`. A README link to another package becomes a link to that package's
  page. Any other relative link goes to the file on GitHub, and the script lists the links to files
  that are not in the repository.
- `demos/` holds the list of demos, Desk first and then by title, with each one's title and first
  paragraph from its README. A demo that depends on `justdom-xr` also gets a link that opens it in a
  new tab under `?emulator`, with an emulated headset to play it with.

The demos are this package's `workspace:*` dependencies under `apps/`, so Rush builds them before
the site, and `scripts/copy-demos.mjs` copies each app's `dist` into `dist/demos/<app>/` after
VitePress has built. Each app builds for that path with `base: "/demos/<app>/"` in its
`vite.config.mts`. To serve another demo, add the app here as a dependency and set its `base` to
match. A demo whose `package.json` says `"justdom-site": { "listed": false }` is served at its
address but left off the demos page and out of `npm run screenshots`, as `apps/slides` is. Further
pages of a demo get a line with links of their own under its links: list each as a `path` and a
`title` in `"justdom-site": { "pages": [] }`, as `apps/book` does.

`build` sends VitePress's output to stdout with `2>&1`. VitePress draws its progress on stderr, and
Rush counts anything on stderr as a warning, which fails `rush build`.

The clips and screenshots are under `public/screenshots/`, the screenshots in Git and the clips
outside it ([CONTRIBUTING.md](../CONTRIBUTING.md#large-files)), which VitePress serves at
`/screenshots/`. `demos/` shows up to two looping clips of a demo above its links: the demo as a
page, `public/screenshots/demos/<app>.mp4`, and the demo in a session in the emulated headset,
`<app>.headset.mp4`, which opens it under `?emulator`. Each clip shows when it and the still beside
it, `<app>.webp` or `<app>.headset.webp`, exist; a reader whose system asks for reduced motion gets
the still, which is the clip's last frame. The guide shows the two pictures in
`public/screenshots/guide/`.

`npm run screenshots` makes them again from the last build: it serves `dist` and records each demo
in headless Chromium doing what it is for, on a page and then in the emulated headset (Euclid
writing out a pentagon, a todo added and ticked off, the showcase stepped through five of its
panels, the desk running on its own, the book's pages scrolled past and then turned in the headset,
a game of pinball played by its keys, and the periodic table's tiles pointed at, the table heated to
the surface of the sun and turned back to Mendeleev's year). Castle has the headset clip alone, of
the castle knocked about with the slingshot, since its page is the same scene with nothing to do in
it. Minesweeper and Knights, a few moves in, have the page clip alone, since the headset does not
draw their boards right yet; `setups` in `scripts/screenshots.mjs` says what it gets wrong. In the
headset the script presses an app's controls through their DOM, which the panels mirror, so no
controller ray shows in a clip. The head sways slowly from side to side while it records, except in
Castle, where it aims the slingshot, and eases back to where it started before the clip ends, so
that the loop does not jump. While it sways, a wait for the panels to redraw is cut short in the
clip. In both showcase clips, the wait for each panel to load and build up is cut out altogether, so
the clip goes from one whole panel to the next. It also takes the todo app on a page and in an
emulated headset for the guide. Run it by hand when a demo changes how it looks or behaves, after
`rush build --to justdom-site`. With app folder names after `--` it records only those, and `guide`
names the guide's two. Upload new clips with `node ../common/scripts/media.mjs push`.

The clips are H.264 MP4, 960 pixels wide, encoded by `ffmpeg`, which has to be on the `PATH` and
built with libx264 (the Debian and Ubuntu packages are). Each plays muted and loops in a `<video>`
with its still as the poster, and a style in `.vitepress/config.mjs` shows the still in its place
under reduced motion. That swaps the picture, not the download: the hidden video is still fetched.
The seventeen clips come to about 3.5 MB, the periodic table's two 1.3 MB of it. The first eleven
came to 1.5 MB, and to 7.5 MB as animated WebP, since the headset's view moves in every frame.
Playwright looks for the Chromium build it was released with; where that is not installed, name
another in `PLAYWRIGHT_CHROMIUM_EXECUTABLE`.

To work on the site:

```
node common/scripts/install-run-rush.js build --to justdom-site
cd site
npm run dev
```

`npm run dev` serves the pages but not the demos. `npm run preview` serves the last build, demos
included.

Before the first deploy, the repository's Pages source is set to GitHub Actions (Settings → Pages),
and justdom.dev is set up as the migration plan's "Before the site can go live" says. The demos are
built for the domain's root, so they do not load from `apendua.github.io/justdom/`.

## Checking the code blocks

`build` type-checks the code blocks in the docs before VitePress runs, so a snippet that calls an
API the way its types refuse fails the build. `scripts/snippets.mjs` takes every `js`, `ts`, `jsx`
and `tsx` block from the guide, the API reference, the repository's README and each package's
README, writes each to `.snippets/` (ignored by Git) as a module of its own, and runs `tsc` over
them against the packages. The packages are this package's other `workspace:*` dependencies, so Rush
builds their types first. A package whose README is checked has to be one of them, and the check
fails on one that is not. A block is checked, not run.

Most blocks are fragments that use a `ctx` or a `board` the page explains in prose. A name a block
never declares is taken for such a placeholder and not reported, unless a package exports it as a
value, or as a type in a `ts` block, or it is `THREE`: then the block has to import it, as a reader
copying it would have to, and what it calls is checked against the real types. `tsc` itself says
which names the packages export. The rule only knows names the packages export, so a misspelt one,
such as `childen` for `children`, is a placeholder as well, and a green check does not prove that
every name in a block is real. A placeholder that shares its name with an export, or with a browser
global such as `top`, is therefore checked as that thing, so give it another name. An import of a
relative path, such as `./xr`, is the reader's own module and is a placeholder too. Null checks are
off, so a block may mount on `document.querySelector(…)` without one.

A block that is not meant to compile, such as a sketch with gaps in it, is skipped with
`<!-- snippet: skip -->` on the line above its fence, a comment that neither GitHub nor VitePress
shows. A marker with no code block under it fails the check.

A block that does not parse hides every type error in every other block: `tsc` reports types only
once nothing fails to parse. So after fixing a syntax error, run the check again before taking its
silence about the rest for a pass.

To run the check alone, after `node common/scripts/install-run-rush.js build --to justdom-site`, run
`npm run snippets` here.
