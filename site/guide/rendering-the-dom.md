# Rendering the DOM

[`justdom-core`](/api/core) renders the DOM with no virtual tree and no diffing pass. An element is
built once, and every reactive value in it is wired to the one DOM write it stands for: a property,
an attribute, a style, a listener, a span of child nodes. The reactive machinery is
[`justdom-signal`](./reactivity)'s; this package adds the element builders and the operators that
write to elements.

```js
import { Signal } from "justdom-signal";
import { $, children, set, on, text, style } from "justdom-core";

const count = Signal.of(0);

const Counter = $("button", [
  set({ className: "counter" }),
  style("fontWeight", () => (count.get() > 9 ? "bold" : "normal")),
  on("click", () => count.set(count.get() + 1)),
  children(text`Clicked ${() => count.get()} times`),
]);
```

## Elements and operators

`$(tag, effects)` builds an element and mounts a list of entity effects on it. The element is
created when the tree is mounted, not when `$()` is called, so the same source can be mounted in two
places and each gets a node of its own. `$$(tag, effects)` is the same for SVG elements.

The operators are factories of entity effects. Given a key, each takes its value as a getter, re-run
when anything it read moves, or as a subscribable, written on every emission. A plain value, written
once, goes in the object form instead: `set({ className: "counter" })`.

| Operator               | Writes                                                                                                                                                         |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `set(key, value)`      | A property. `set({ type: "checkbox", get checked() { return props.completed; } })` assigns an object of properties, and runs again when a getter's reads move. |
| `attr(name, value)`    | An attribute; `undefined` removes it. `attr({ "data-id": id })` writes several.                                                                                |
| `data(key, value)`     | A `dataset` entry; `undefined` deletes it. `data({ id })` writes several.                                                                                      |
| `style(name, value)`   | A style property, custom properties included; `style({ ... })` writes several.                                                                                 |
| `on(event, handler)`   | A listener, removed with the element. The handler runs inside a computation, so a throw fails the mounting rather than vanishing.                              |
| `children(...sources)` | The element's children: each source emits a mountable, and a new emission replaces the nodes the last one placed.                                              |

The operators are plain functions, so a component is a function that returns an element source, and
its props are whatever it was given:

```js
import { component, store, emit } from "justdom-signal";
import { $, attr, children, on, set, text } from "justdom-core";

const TodoItem = component((ctx, id, operators) => {
  const props = store({ text: "", completed: false }, operators);
  return $("li", [
    attr({ "data-id": id }),
    children(
      $("input", [
        set({
          type: "checkbox",
          get checked() {
            return props.completed;
          },
        }),
        on("change", () => emit(props, "change", !props.completed)),
      ]),
      $("span", [children(text`${() => props.text}`)]),
    ),
  ]);
});
```

The parent hands the child its props as a list of operators on the child's `store`,
`set({ get text() { ... } })` for a value that follows the parent's state, and `on("change", …)` for
an event the child emits with `emit`. The
[todo demo's source](https://github.com/apendua/justdom/tree/develop/apps/todo) is written this way
throughout.

## Text

`` text`Clicked ${() => count.get()} times` `` renders a text node whose content is the template
re-rendered whenever one of its values moves. A value may be a primitive, a getter or a
subscribable; a getter or a source that yields `null` or `undefined` renders as nothing.
`renderText` is the same template as a source of strings, for an attribute or a stylesheet.

## Lists

`list(items, renderItem)` renders an iterable, with `items` a getter or a subscribable, and calls
`renderItem(item, getIndex)` once per item. Items are keyed by identity, so a list of `store`
records that is re-ordered moves its rows rather than rebuilding them, and `getIndex()` is reactive:

```js
import { children, list, set } from "justdom-core";

children(
  list(
    () => todos.get(),
    (todo, index) =>
      TodoItem(ctx, todo.id, [
        set({
          get text() {
            return `${index() + 1}. ${todo.text}`;
          },
        }),
      ]),
  ),
);
```

`keyedList(entries, renderItem)` is the same over `[key, item]` pairs, for items whose identity is
not their key.

## Showing one thing or another

`when(condition, render)` mounts what `render` makes while `condition` holds, and takes it down when
it stops holding. `branch(select, render)` mounts one of several alternatives: `render(key)` runs
when `select` gives a key it did not give last time. Both read their first argument reactively, and
both leave what is mounted alone while the answer stays the same.

When `branch` replaces an alternative, the old one's nodes leave the document first, then
`render(key)` runs and the new one is mounted, and only after that are the old one's effects
disposed. An alternative that holds something only one may hold, such as a listener on `window`, has
to allow for the next one taking it before it lets go.

```js
import { $, branch, children, text, when } from "justdom-core";

children(
  when(
    () => session.get() !== null,
    () => $("button", [children(text`Leave`)]),
  ),
  branch(
    () => (state.isWaiting ? "waiting" : "ready"),
    (key) => (key === "waiting" ? $("progress") : $("span", [children(text`Ready`)])),
  ),
);
```

`Nothing()` is the alternative that shows nothing.

These mount and unmount. An element that is taken down loses its state, such as what was typed in a
field, and `render` builds a new one the next time. To keep the element and only stop showing it,
write its `hidden` property or a class: `set("hidden", () => !open.get())`. Mounting is the one to
reach for when the thing is costly to keep, when it should start afresh each time, or when it is
mirrored into a panel that measures its children: a panel measures again when a child is mounted or
taken down, and not when one is hidden.

## Stylesheets

A component brings its styles with it. `` className`...` `` takes a block of declarations and
returns a class name as a source, injecting a `<style>` with the rule the first time it is mounted
and removing it when the last element wearing it goes. `` stylesheet`...` `` takes whole rules and
interpolates its own generated name wherever `CLASS_NAME` appears, for a sheet with more than one
selector:

```js
import { $, children, className, set, stylesheet, CLASS_NAME } from "justdom-core";

const label = className`
  flex-grow: 1;
  cursor: pointer;
`;

const row = stylesheet`
  .${CLASS_NAME} { display: flex; padding: 0.5rem; }
  .${CLASS_NAME}:hover { background: #eef; }
`;

$("li", [set("className", row), children($("span", [set("className", label)]))]);
```

The names are derived from the template's text, so they are the same on a server and in the browser,
which is what lets a server-rendered sheet be found again while hydrating. `fontFace(url, options)`
is an `@font-face` rule on the same terms.

## Waiting for data

`suspend(ctx, fallback)` returns a context in which `waitFor(ctx, promise)` registers something to
wait for, and `withFallback(ctx, content)` renders the fallback until every registered promise has
settled, then the content:

<!-- snippet: skip -->

```js
ctx = suspend(ctx, () => ProgressBar(1000));
waitFor(ctx, loadTodos());
return withFallback(ctx, $("div", [...]));
```

## Mounting

There is no mount API. A source of mountables is mounted by subscribing to it, and
`just(root, [children(App(ctx))])` is the usual root: the element the page already has, with the app
as its children.

```js
import { just } from "justdom-signal";
import { children } from "justdom-core";

const subscription = just(document.querySelector("#app"), [children(App({}))]).subscribe();
// later
subscription.unsubscribe();
```

The render tree _is_ a subscription tree. Unsubscribing tears it down in dependency order, running
every registered cleanup: listeners come off, stylesheets stop following their values, and the nodes
are removed. A stylesheet's `<style>` stays in the head (see [Stylesheets](/api/core#stylesheets)).
