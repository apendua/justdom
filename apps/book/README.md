# Book

An illustrated story, _The Bell of Carrow_, about a new knight, an old dragon and a stolen bell. In
a headset it is a book, held as if in the lap: press the outer edge of a page to turn it, or hold
the edge and pull the leaf across. On the page the same sixteen pages are laid out one after
another, because that is all the book is made of: the children of one element, which
[`justdom-book`](../../packages/book) shows as they are, text, links and moving pictures.

## Running it

```
npm run dev        # http://localhost:5173/demos/book/?emulator
npm run build      # what `rush build` runs
```

`?emulator` installs a headset in the browser (IWER, with its dev panels), and `?touch` one with
`justdom-xr`'s touch layer, for a phone. The button at the bottom of the page starts the session. In
one, the left and right arrow keys turn the book too.

## The text

The text is in `index.html` in English and in Polish, in one `<div lang="en">` and one
`<div lang="pl">` on each page. `src/language.ts` keeps the one that is shown in the document, since
a page is drawn sooner without the other. It puts a button on every page that has text, in the scene
as on the page, which switches the whole book. The button is on the spine's side, since a press near
a page's outer edge turns the page.

On a screen narrower than a page, such as a phone's, the pages shrink to its width
(`src/fitPages.ts`). In a session they have their full size again, since the book draws them from
there.

## The pictures

Each picture is a file in `src/pictures`, and `data-picture` in `index.html` names it. The ones
there now are placeholders for painted artwork to come. To swap one, replace its file: the page
needs no change. `src/pictures.ts` puts the file's markup in the page, so the classes on its groups
are animated by the end of `src/story.css`, and a file may use any of them.

- A full page is drawn on `viewBox="0 0 480 680"`, and a picture over text is 384 wide. The three
  there now are 220 to 300 tall. The height is free, as long as the text under it still ends above
  the button in both languages, which the check below looks at.
- A painted layer is an `<image>` inside the SVG, with its file in `public/` and the whole path in
  its `href`, such as `/demos/book/art/mountain.webp`. Put it in a `<g>` with a class to move it.
- The files are all in one document, so an `id` in one of them must not be in another.

In a session only the open pages' pictures move, and none while a leaf turns. The book keeps the
pages on either side ready, and everything that moves on them would be read again every frame with
nobody to see it. `src/pictures.ts` marks the open pages on `bookturnend` and clears the marks on
`bookturnstart`, and the stylesheet pauses the rest. Nothing moves for a reader whose system asks
for reduced motion.

## The test pages

- `tests/atlas.html` is an atlas of forty pages, at
  http://localhost:5173/demos/book/tests/atlas.html?emulator. Its last 34 pages are written only
  when the book asks for them, 300 ms later. A line at the top says where the book is open and how
  many turns started and ended. `&sides=single` prints one side of each leaf.
- `node tests/xr-check.mjs` plays both books on the emulated headset. In the atlas it presses an
  edge, pulls a leaf and lets it fall back, presses a link and a button, and turns to a page that
  does not exist yet. In the story it checks which pictures move, that the text fits its pages in
  both languages and the pages a phone, and that the button switches to Polish. `SHOTS=<dir>` also
  photographs the sessions, and `CHROMIUM=<path>` points it at a Chromium other than the one it
  looks for. A pull request that changes this app or a package it imports runs it, from
  `.github/workflows/driven.yml`.
- `node tests/shoot.mjs` photographs the atlas with its leaves held at any fraction of a turn, for a
  person to look at. `BOOK=story` does the same with the story, and `PINS=0,1.5,2` picks the
  positions.
