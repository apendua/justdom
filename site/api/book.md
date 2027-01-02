# justdom-book

A book in a scene whose pages are ordinary HTML. The children of one element are its pages. Each is
mirrored where it stands by a [`justdom-three`](./three/) panel of its own, so a page stays live
DOM: its links and buttons take presses, and what an app changes in it shows. A turning leaf is two
panels, back to back and bent.

```
npm install justdom-book justdom-three justdom-signal three
```

`justdom-three`, `justdom-signal` and `three` are peer dependencies. The package exports the
`book()` function and `hardcover`, the preset it uses by default.

## The markup

```html
<div id="atlas">
  <section data-book="cover">…</section>
  <section>page 1</section>
  <section>page 2</section>
  <section data-book="back-cover">…</section>
</div>
```

| Attribute                | Where       | What it says                                                                           |
| ------------------------ | ----------- | -------------------------------------------------------------------------------------- |
| `data-book="cover"`      | A child     | It is the outside of the front cover.                                                  |
| `data-book="back-cover"` | A child     | It is the outside of the back cover.                                                   |
| `data-book-page`         | A child     | The page's number, from 1. Without it a page follows on from the one before it.        |
| `data-book-pages`        | The element | How many pages the book has, for one whose pages [load later](#pages-that-load-later). |

Every other child is a page. The covers are not counted, and a book may leave either out: the board
is then plain, as the insides of the covers always are.

- A number that is not a whole one is ignored, with a warning in development. Of two pages with one
  number the later in the document is shown, also with a warning.
- Pages may be added, removed and moved while the book is up, and it follows. A page whose number
  changes keeps its panel if it stays on the same side of a leaf.

## `book(ctx, source, placement, options)`

```js
import { book } from "justdom-book";
import { effects, Signal } from "justdom-signal";

const opening = Signal.of(0);

const atlas = book(
  ctx,
  document.querySelector("#atlas"),
  [
    effects((group) => {
      // For a session, where the origin is on the floor.
      group.position.set(0, 1.3, -0.5);
      group.rotation.x = -0.5;
    }),
  ],
  { opening },
);
```

It returns a component for `children(…)`, like `dom()` does.

- `source` is the element whose children are the pages. It has to be in the document and laid out,
  as [any mirrored element](./three/panels) has. It may instead be a string with the HTML of the
  covers and the pages, with no element around them, for a book that never changes: the book puts it
  in the document, out of sight, while it is mounted.
- `placement` is an array of effects on the book's group. Its origin is under the middle of the
  spine. The open pages face up its z axis, and the right-hand one lies along +x.

| Option    | Default         | What it does                                                                       |
| --------- | --------------- | ---------------------------------------------------------------------------------- |
| `opening` | a new signal, 0 | Where the book is open. See below.                                                 |
| `sides`   | `"double"`      | `"single"` prints a page on the front of each leaf only and leaves its back blank. |
| `preset`  | `hardcover`     | What the book looks like and how its leaves move. See [Presets](#presets).         |

### `opening`

An opening is the number of leaves that lie on the left. 0 is the closed book, front cover up, and 1
is the first page beside the inside of the cover. The largest is the count of leaves, covers
included, which is the closed book with its back cover up. With both sides printed, page `n` is seen
at opening `Math.floor(n / 2) + 1`, and with one side at opening `n`.

Write the signal to turn the book there. The book writes it too: it holds the opening that the book
is at, or is turning to. While the book is mounted, a value past either end, or not whole, is
corrected.

A turn over several leaves takes `turnTime` times the square root of their number, and at most three
times `turnTime`. Only the pages it goes to are mounted for it, so a long jump passes blank leaves.

### Events

The book sends these to `source`. None of them bubbles. An app that listens passes an element, not a
string.

| Event            | `detail`      | When                                                                                |
| ---------------- | ------------- | ----------------------------------------------------------------------------------- |
| `bookturnstart`  | `{ opening }` | The book leaves rest, with the opening it leaves.                                   |
| `bookturnend`    | `{ opening }` | It comes to rest, with the opening it is at. A leaf that falls back sends both too. |
| `bookpageneeded` | `{ page }`    | A page that is not in the document is wanted. See [below](#pages-that-load-later).  |

The types `BookTurnEvent` and `BookPageNeededEvent` are exported.

## Turning by hand and by link

- **A strip along the outer edge of each side turns its leaf.** A press there turns it, and presses
  in quick succession add up. A pull takes the leaf along with the hand, and once let go it goes on
  to the nearer side.
- **Keep the strip clear.** It is 24% of the page's width in `hardcover`, 116px of its 480, and lies
  over the page. A link, a button or a field under it cannot be pressed in the scene. A side with no
  leaf left to turn has no strip.
- **A link to an id in the book turns to its page**, such as `<a href="#nile">`, and the browser
  does not scroll. It works for a page that is in the document. For one that is not there yet, use a
  button that writes `opening`.
- A link to anything else is left alone, and so is one with a `target` or `download` that sends it
  elsewhere, and a click whose default was prevented before it reached `source`.
- **While a leaf turns, the pages take no presses**, and a field that has the focus loses it. To put
  away a keyboard that is up for a field, the book sends the page's element a `click` that does not
  bubble, which a listener on that element hears.

## The pages

- **The book sets a page's size.** While a page is drawn, or kept ready beside the open ones, its
  width and height are the preset's, 480 by 680px in `hardcover`, and its own come back after.
- **A page's own background is the page.** Without one, it is the preset's paper.
- **Content that is too long is drawn past the page's edge**, whatever the page's `overflow` says,
  since a panel does not clip by its root. In development the console names the page. For a page
  that clips, put its content in one child with the page's size and `overflow: clip`.
- **At most the open pages and those one turn away are mounted at rest**, six panels in all, and ten
  during a turn. The open ones come first.
- Images with `loading="lazy"` are loaded while their page is mounted, wherever it stands in the
  document.
- The pages are unlit. An inline `<svg>` needs [`svgElements()`](./three/css#svg), as in any panel.

What moves in a picture is read every frame, as in [any panel](./three/css#animation), and that goes
for the pages kept ready too, where nobody sees it. The
[Book demo](https://github.com/apendua/justdom/blob/develop/apps/book/src/pictures.ts) pauses its
videos and CSS animations on `bookturnstart` and runs those of the open pages from `bookturnend`.

## Pages that load later

`data-book-pages` says how many pages the book has, so that it is as thick as it should be, and
`bookpageneeded` says which missing one is wanted: when the book turns to it, and for the pages one
turn away once the book rests. A missing page is a blank one, and is shown as soon as it is added.

```ts
import type { BookPageNeededEvent } from "justdom-book";

const atlas = document.querySelector("#atlas");
const loading = new Set<number>();

atlas.addEventListener("bookpageneeded", async (event) => {
  const { page } = (event as BookPageNeededEvent).detail;
  if (loading.has(page)) return;
  loading.add(page);
  try {
    const section = document.createElement("section");
    section.dataset.bookPage = String(page);
    section.innerHTML = await (await fetch(`/pages/${page}.html`)).text();
    atlas.append(section);
  } finally {
    loading.delete(page);
  }
});
```

- Listen before the book is mounted, since mounting already asks for pages.
- A page is asked for once, and again only after it was no longer wanted, or was there and was
  removed. So a reader who turns away and back has the book ask while the first fetch is still under
  way, which is what the `Set` is for.
- A page with a number past `data-book-pages` makes the book that long.

## Presets

A preset is plain data, and `{ ...hardcover, turnTime: 1.4 }` is another. Lengths are in metres but
for `page`.

| Field            | In `hardcover`                | What it is                                                                          |
| ---------------- | ----------------------------- | ----------------------------------------------------------------------------------- |
| `page`           | `{ width: 480, height: 680 }` | The size a page is laid out at, in CSS px.                                          |
| `width`          | 0.2                           | How wide a page is in the scene. Its height follows from `page`.                    |
| `paperThickness` | 0.0004                        | Of one leaf.                                                                        |
| `paper`          | `"#f6f0e2"`                   | The paper's colour.                                                                 |
| `boardThickness` | 0.003                         | Of a cover.                                                                         |
| `overhang`       | 0.004                         | How far a cover reaches past the pages.                                             |
| `board`          | `"#6b2f2a"`                   | The covers' colour, seen inside them and round their pages.                         |
| `softness`       | 0.7                           | How far the free edge of a turning leaf leads its spine, from 0, stiff, to about 1. |
| `arch`           | 0.16                          | How far an open page bends between spine and free edge, in radians. 0 is flat.      |
| `edgeShare`      | 0.24                          | How much of a page's width is the strip that turns it, from 0 to 1.                 |
| `turnTime`       | 0.9                           | How long one leaf takes to turn, in seconds.                                        |

The leaves and both covers are bound along one seam, which is as high as the thicker side of the
open book. The cover of the thinner side hangs from it and slopes down to where it lies at its free
edge, with the leaves of that side on it. The open pages come up out of the gutter and arch over to
their free edges, by `arch`. The covers stay flat.
