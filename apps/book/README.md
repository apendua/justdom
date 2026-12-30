# Book

The prototype of `justdom-book`: a small atlas whose pages are the children of one element in
`index.html`. The page shows them as a plain grid; in a session they are the pages of a book.

```
rush install && rush build --to book
npm run dev        # http://localhost:5173/demos/book/?emulator
```

With `?emulator`, press the button at the bottom of the page. Press the outer edge of a page to turn
it, or hold the edge and pull the leaf across. The links and the button on the pages work. Pages 7
to 40 are written only when the book asks for them. `&sides=single` prints one side of each leaf.

`node tests/shoot.mjs` runs the checks in the emulator and takes screenshots into `SHOTS`
(`/tmp/shots`). `ONLY` picks from `pin`, `look`, `act`, `cost` and `film`.

`story.html` is the same app with a real book in it, _The Bell of Carrow_:
http://localhost:5173/demos/book/story.html?emulator. Its pictures are inline SVGs moved by CSS
animations, and stand in for artwork to come.
`PAGE=story.html ONLY=pin PINS=0,1,2.5 node tests/shoot.mjs` photographs it at the openings listed.
