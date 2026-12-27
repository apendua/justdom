# Change Log - justdom-core

This log was last generated on Sun, 27 Dec 2026 13:24:54 GMT and should not be manually modified.

## 0.9.4
Sun, 27 Dec 2026 13:24:54 GMT

_Version update only_

## 0.9.3
Sat, 19 Dec 2026 20:44:30 GMT

_Version update only_

## 0.9.2
Sun, 13 Dec 2026 22:46:19 GMT

_Version update only_

## 0.9.1
Tue, 08 Dec 2026 22:07:01 GMT

_Version update only_

## 0.9.0
Tue, 01 Dec 2026 23:48:04 GMT

### Minor changes

- className, stylesheet and fontFace keep their <style> in the head once added, so a panel no longer restyles in full each time an element swaps one class for another

## 0.8.0
Sun, 15 Nov 2026 10:04:51 GMT

### Minor changes

- children() mounts its children straight into an empty element, with no DocumentFragment and no comments around them; a Mountable may offer insert(parent, before) beside replace. Server markup changes: HTML rendered by 0.7 is rebuilt by this client, with a mismatch warning, rather than adopted, so render and hydrate with the same version.
- children() and the lists mount a child made by $() or $$() without subscribing to it: they make the element, mount its effects on it and insert it. What $() and $$() answer with offers createNode() and mountNode() beside subscribe, typed as NodeSource. The element, its effects and where a failure goes are unchanged.

### Patches

- An element that was empty when its children mounted no longer keeps the sources that described them, and keeps less for the children it mounted: an object, a function and two arrays of the children's length, in place of two arrays with room for seventeen, four closures and a segment per child. A row of eight elements holds about 3 kB less.
- Unmounting a subtree removes its root and nothing below it. A list item or a child that leaves used to take one removeChild per node, from the leaves up. The nodes under a removed root now stay attached to each other, so a node of your own that was mounted in a subtree keeps its children and its parent after the subtree is unmounted.
- A list item of several nodes, such as a nested list, leaves without throwing "Invalid segment" and keeps the order of its nodes when it moves. A list whose item fails after it was mounted is taken down without throwing, and so is an element with two children() on it.

## 0.7.0
Wed, 11 Nov 2026 23:41:15 GMT

### Minor changes

- Add when(condition, render), branch(select, render) and Nothing(), for mounting one thing or another

## 0.6.1
Tue, 10 Nov 2026 21:23:39 GMT

### Patches

- Other justdom packages are now required with a caret range (^x.y.z) rather than an exact version, in dependencies and peerDependencies alike.

## 0.6.0
Mon, 09 Nov 2026 22:53:55 GMT

### Minor changes

- A keyed list now moves only the items outside the longest run that kept their order, and takes the items that left out of the document before it moves anything: swapping two of 1,000 rows moves two instead of 997, and removing a row moves none of the others.
- Cut what each rendered element holds in memory: lazy node collections and teardown lists, no Derived per element in $, inert mounting effects released, getter writes without a Derived, and a thinner children()

## 0.5.0
Thu, 05 Nov 2026 23:28:58 GMT

### Minor changes

- Reference justdom-signal/dom from the entry points, so an app gets the element's events for on() without declaring __EVENT_MAP__ itself

## 0.4.1
Wed, 04 Nov 2026 20:25:47 GMT

_Version update only_

## 0.4.0
Tue, 03 Nov 2026 22:19:23 GMT

### Minor changes

- data() takes an object of plain values, data({ id: "1" }), as set(), attr() and style() do, and its key form is typed to take a getter

## 0.3.8
Mon, 02 Nov 2026 22:24:26 GMT

### Patches

- The README is a short overview that links to the guide and the API reference on justdom.dev, which now hold what it used to say; its stale claims about peer dependencies and old package names are fixed

## 0.3.7
Sun, 18 Oct 2026 19:57:45 GMT

_Version update only_

## 0.3.6
Sun, 04 Oct 2026 19:35:47 GMT

_Version update only_

## 0.3.5
Sat, 26 Sep 2026 15:05:41 GMT

_Version update only_

## 0.3.4
Thu, 24 Sep 2026 14:56:56 GMT

_Version update only_

## 0.3.3
Sat, 19 Sep 2026 16:40:06 GMT

_Version update only_

## 0.3.2
Sun, 06 Sep 2026 21:40:37 GMT

_Version update only_

## 0.3.1
Thu, 03 Sep 2026 07:23:24 GMT

_Version update only_

## 0.3.0
Tue, 01 Sep 2026 20:21:51 GMT

### Minor changes

- Review the effectMap call sites: a reactive getter now goes straight to a Derived and an Effect, the way set already did, instead of being wrapped in an observable and fed through effectMap. effectMap itself is unchanged, and documents why use() is not a substitute.
- Hold children and the observable branch of write() with `use` instead of effectMap: the release-before-claim a DOM slot needs comes from onEachValue inside the source, not from the operator holding it.
- Move `rxjs` to devDependencies. No source file in the package names it; the tests that feed RxJS observables in on purpose still do.
- Remove the RxJS dependency from justdom and freedom: streams, subjects and operators are now the core's own. Adds mountEach, and exports filtered and the operator types, from @apendua/signal.
- Mount entity effects instead of piping operators. just(valueOrFactory, effects), store(data, effects) and useEffects(value, effects) take arrays of EntityEffect — (entity) => void functions run as Effects while the entity stays mounted — in place of MonoTypeOperatorFunction arrays. just is cold now: a subscription is a mounting, built on subscribe and torn down on unsubscribe, and a factory first argument is run per subscription, at mount time — the share/ReplaySubject idempotence guard is gone, and sharing a mounting among subscribers is memoize's job (stylesheet keeps its sharing explicitly, through a Derived). set/on/attr/data/style/effectMap/children/copy/makeInteractive/layoutEffects become effect factories; effects(fn) is the identity; a plain lambda is a valid entry; justdom's $ loses its defer, since a cold just gives every subscriber its own element by construction. Errors: a mounting failing on the way in fails synchronously to whoever is subscribing (hydration mismatches are caught before subscribe returns); later failures end the mounting through the error channel. Constructing a store with one operator gets ~50% faster; piping these factories onto an RxJS observable no longer works — mount them instead.
- Decouple public types from RxJS: inputs are typed Subscribable, outputs Source; new @apendua/signal/rxjs subpath exports rx() as the explicit crossing into RxJS pipelines. No runtime change.

### Patches

- stylesheet's shared() routes style-element errors through the evaluation context's fail instead of failing the node from a closure: a synchronous failure during the evaluation now fails the evaluation itself (retryable, reader told synchronously) rather than killing the node mid-evaluation and stranding its cleanup.

## 0.2.0
Tue, 25 Aug 2026 07:15:20 GMT

### Minor changes

- Breaking: Mountable, Segment and Container are no longer generic -- write Mountable rather than Mountable<Node>. The node type parameter and its INode constraint move to an internal module, where they go on holding the list renderer, the node walking and the suspense helpers away from the DOM; they are no longer part of the public API. ListRenderer is no longer exported either -- it was the last export carrying the constraint in its signature, and nothing consumed it -- and suspend, waitFor and withFallback are no longer generic, since they pass a mountable along without ever touching a node.

## 0.1.8
Mon, 24 Aug 2026 21:52:07 GMT

_Version update only_

## 0.1.7
Thu, 20 Aug 2026 20:52:32 GMT

_Version update only_

## 0.1.6
Tue, 18 Aug 2026 21:22:37 GMT

_Version update only_

## 0.1.5
Thu, 13 Aug 2026 21:23:25 GMT

_Version update only_

## 0.1.4
Mon, 10 Aug 2026 22:34:42 GMT

_Version update only_

## 0.1.3
Mon, 10 Aug 2026 07:14:43 GMT

### Patches

- A list emission that changes nothing no longer touches the DOM. The last item has no successor to be compared against, and was re-appended on every emission — and a node re-inserted where it already stands is still a removal plus an insertion to every mutation observer watching. The renderer now remembers which key ended the previous emission and leaves a last item that stayed last alone; downstream, anything that treats childList mutations as structural change — a portal re-measuring its layout, most of all — stops being told the tree changed when it did not.

## 0.1.2
Thu, 06 Aug 2026 07:34:16 GMT

### Patches

- Built with TypeScript 7, with each @overload in operators.js moved into its own JSDoc block. Also fixes suspend(): called without a fallback it built an empty options object, and render() invokes options.fallback() unconditionally, so it threw a TypeError. It now defaults to the same '() => NEVER' the Context manager uses, which renders nothing while suspended.

## 0.1.1
Tue, 04 Aug 2026 21:29:33 GMT

### Patches

- Point the jsdom-env devDependency at the published @apendua/jsdom-env instead of the private @apendua.dev/jsdom-env, which resolved to no registry

