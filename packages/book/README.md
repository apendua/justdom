# justdom-book

A book in a Three.js or WebXR scene whose pages are ordinary HTML. The children of one element are
its pages, each mirrored into the scene as live DOM by a [`justdom-three`](../three) panel, and a
turning leaf is two of those panels, back to back and bent. A reader turns the leaves by hand, with
a controller, a tracked hand or the mouse.

The [Book demo](https://justdom.dev/demos/book/?emulator) is a story to read, in a headset or in an
emulated one.

## Installation

```
npm install justdom-book justdom-three justdom-signal three
```

`justdom-three`, `justdom-signal` and `three` are peer dependencies.

## Usage

Write the pages. The covers are pages too:

```html
<div id="atlas">
  <section data-book="cover"><h1>A Small Atlas of Rivers</h1></section>
  <section><a href="#nile">Nile</a></section>
  <section id="nile"><p>The Nile flows north for about 6,650 km.</p></section>
  <section data-book="back-cover"></section>
</div>
```

And draw the element as a book, in a scene that `justdom-three` renders:

```js
import { book } from "justdom-book";
import { effects, effectsOnly, useEffects } from "justdom-signal";
import { children, getScene, render } from "justdom-three";

const inFront = effects((group) => {
  // In front of a camera at the origin. In a session the origin is on the
  // floor, so raise the book to about 1.3.
  group.position.set(0, 0, -0.5);
  group.rotation.x = -0.3;
});

const Scene = effectsOnly((ctx) => {
  useEffects(getScene(ctx), [children(book(ctx, document.querySelector("#atlas"), [inFront]))]);
});

render(Scene).subscribe((renderer) => {
  // Over the pages, which stay in the document behind it.
  renderer.domElement.style.cssText = "position: fixed; inset: 0";
  document.body.append(renderer.domElement);
});
```

This page draws the book for the mouse. For a headset, add the button that `createXRButton()` of
`justdom-three` makes.

A press on the outer edge of a page turns it, and a pull takes the leaf along. The link turns the
book to the Nile. `opening`, a signal in the options, says where the book is open and turns it when
it is written. Pages can be added at any time, and the book says which missing one it needs next.

## Learn more

- The [API reference](https://justdom.dev/api/book) has the markup, every option and event, and the
  rules a page follows.
- [DOM panels](https://justdom.dev/guide/dom-panels) in the guide says what a panel does with the
  HTML inside it.

## License

MIT — see [LICENSE](../../LICENSE).
