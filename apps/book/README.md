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

A hand can pick the book up (`src/holdInHand.ts`): squeeze the grip of a controller, or close a bare
hand, on the book or pointing at it. It goes where the hand goes until that lets go, and the other
hand can turn its pages meanwhile. In the emulator, the squeeze is on the panel of each controller.
A phone's touch layer has no way to hold it.

## The text

The text is in `index.html` in English and in Polish, in one `<div lang="en">` and one
`<div lang="pl">` on each page. `src/language.ts` keeps the one that is shown in the document, since
a page is drawn sooner without the other. Its button switches the whole book, in the scene as on the
page.

The buttons are at the foot of every page that has text (`src/buttons.ts`). They are on the spine's
side, since a press near a page's outer edge turns the page.

On a screen narrower than a page, such as a phone's, the pages shrink to its width
(`src/fitPages.ts`). In a session they have their full size again, since the book draws them from
there.

## The voice

The button beside the language's reads its page aloud, in the language that is shown. A second press
stops it, and so does switching the language, turning the book to other pages, and starting or
ending a session. A leaf that is pulled and falls back does not.

The recordings are in `src/voice`, named by the language and the number of the page: `pl-5.mp3` is
page 5 in Polish. They are not in Git ([CONTRIBUTING.md](../../CONTRIBUTING.md#large-files)), and
none is fetched before its button is pressed. **A change to the text in `index.html` needs the
recording of its page made again**, which nothing checks. They were made with ElevenLabs'
`eleven_v4`, in English by the voice "Melanie - Soothing Bedtime Storyteller"
(`D0obDczYiGCSgZpNN4XU`) and in Polish by "Agnieszka - Soft and Lyrical" (`73Iw2lbVd27GNnvvfXaU`),
from the text as it is printed, with `[pause]` after "Chapter one." and `[long pause]` after the
chapter's name. Then each was brought to about -18.5 LUFS, and to 64 kbit/s in mono.

## The pictures

Each picture is named by `data-picture` in `index.html`, and `src/pictures.ts` puts the file of that
name in `src/pictures` there. The story's seven are painted clips that loop, and the two on the
covers are drawings.

- A clip is a silent `.mp4` whose end runs into its start, with its first frame beside it as a
  `.webp`, which the page shows until the clip has loaded or where a browser will not play it. To
  swap one, replace both files:
  `ffmpeg -i carrow.mp4 -frames:v 1 -c:v libwebp -quality 78 carrow.webp`.
- A full page shows a clip at 480 by 680, and the ones there now are 720 by 1008. A picture over
  text is 384 wide and 219 tall, or 288 with the class `tall`, from clips of 1008 by 576 and 960
  by 720. `src/story.css` sets the sizes, and what does not fit is cropped. The text under a picture
  has to end above the buttons in both languages, which the check below looks at.
- A drawing is an `.svg`, on `viewBox="0 0 480 680"` for a full page. Its markup goes in the page,
  so `src/story.css` can move a group by its class, as it does the flame on the back cover. All of
  them are in one document, so an `id` in one must not be in another.

In a session only the open pages' pictures move, and none while a leaf turns. The book keeps the
pages on either side ready, and everything that moves on them would be read again every frame with
nobody to see it. `src/pictures.ts` marks the open pages on `bookturnend` and clears the marks on
`bookturnstart`. By those marks it pauses the clips, and the stylesheet the drawings. Nothing moves
for a reader whose system asks for reduced motion.

## A long book

http://localhost:5173/demos/book/genesis/?emulator is the book of Genesis, in some 230 pages. It is
there to see how a long book performs. All of its pages are in the document, and only the open ones
and those beside them are drawn.

Nobody set its pages by hand. The text is one `<article>` in `genesis/index.html`, and
`src/cutIntoPages.ts` cuts it between two lines wherever a page is full, in the reader's own browser
once the type has loaded. It takes any text whose blocks each have one line height. Its leaves are
half as thick as the story's.

The text is the World English Bible, which is in the public domain, from
[open-bibles](https://github.com/seven1m/open-bibles) (`eng-web.usfx.xml`), without the translators'
notes. Nothing else in it may be changed under that name.

## The test pages

- `tests/atlas.html` is an atlas of forty pages, at
  http://localhost:5173/demos/book/tests/atlas.html?emulator. Its last 34 pages are written only
  when the book asks for them, 300 ms later. A line at the top says where the book is open and how
  many turns started and ended. `&sides=single` prints one side of each leaf.
- `node tests/xr-check.mjs` plays all three books on the emulated headset. In the atlas it presses
  an edge, pulls a leaf and lets it fall back, presses a link and a button, and turns to a page that
  does not exist yet. In the story it checks which pictures move, that the text fits its pages in
  both languages and the pages a phone, that one button switches to Polish, and that the other plays
  the recording of its page and stops when it should. In Genesis it checks that no word is lost
  between the pages, and turns to a chapter far in. It carries both of them by a controller and by a
  bare hand. `SHOTS=<dir>` also photographs the sessions, and `CHROMIUM=<path>` points it at a
  Chromium other than the one it looks for. A pull request that changes this app or a package it
  imports runs it, from `.github/workflows/driven.yml`.
- `node tests/shoot.mjs` photographs the atlas with its leaves held at any fraction of a turn, for a
  person to look at. `BOOK=story` does the same with the story, and `PINS=0,1.5,2` picks the
  positions.
