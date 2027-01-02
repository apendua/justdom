# Change Log - justdom-book

This log was last generated on Sat, 02 Jan 2027 11:21:45 GMT and should not be manually modified.

## 0.2.0
Sat, 02 Jan 2027 11:21:45 GMT

### Minor changes

- The leaves and the covers are bound along one seam: the lower side of an open book hangs from the top of the higher one, instead of lying in a pile of its own. Open pages arch out of the gutter, by the preset's new `arch`

## 0.1.0
Fri, 01 Jan 2027 00:12:32 GMT

### Minor changes

- `book()` draws the children of an element as the pages of a book in the scene, and turns its leaves when `opening` is written
- Pages can be added, removed and moved while a book is mounted, and can load later: `data-book-pages` says how many there are, `data-book-page` which one a page is, and `bookpageneeded` asks for a missing one. A book can be given as a string of HTML, and images with `loading="lazy"` load on the pages that are drawn
- A README, which says what the package is for and shows a first book
- A book is turned by hand, by pressing or pulling the outer edge of a side, and by a click on a link to an id in one of its pages. `BookPreset` has a new `edgeShare`, the width of that edge
- The start of a book whose pages are ordinary HTML: reading its markup, the turn of a leaf, and the rules by which its pages turn. It draws nothing yet
- The strip that turns a page is twice as wide in `hardcover`: 24% of the page, along its outer edge

