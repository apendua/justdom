import { it } from "node:test";
import assert from "node:assert/strict";

import { createRecursiveCache } from "./cache.js";

it("store and retive element from cache", () => {
  const cache = createRecursiveCache();

  const key = {};
  const value = {};

  cache.set([key], value);
  const gotValue = cache.get([key]);
  assert.strictEqual(gotValue, value);
});

it("stores nested values", () => {
  const cache = createRecursiveCache();

  const key1 = {};
  const key2 = {};
  const value = {};

  cache.set([key1, key2], value);
  const gotValue = cache.get([key1, key2]);
  assert.strictEqual(gotValue, value);
});

it("stores value at nil key", () => {
  const cache = createRecursiveCache();

  const value = {};

  cache.set([], value);
  const gotValue = cache.get([]);
  assert.strictEqual(gotValue, value);
});

it("checks if value exists", () => {
  const cache = createRecursiveCache();

  const key = {};
  const value = {};

  assert.strictEqual(cache.has([key]), false);
  cache.set([key], value);
  assert.strictEqual(cache.has([key]), true);
});

it("checks if nested value exists", () => {
  const cache = createRecursiveCache();

  const key1 = {};
  const key2 = {};
  const value = {};

  assert.strictEqual(cache.has([key1, key2]), false);
  cache.set([key1, key2], value);
  assert.strictEqual(cache.has([key1]), false);
  assert.strictEqual(cache.has([key1, key2]), true);
});

it("checks if nil key exists", () => {
  const cache = createRecursiveCache();

  const value = {};

  assert.strictEqual(cache.has([]), false);
  cache.set([], value);
  assert.strictEqual(cache.has([]), true);
});

it("deletes value", () => {
  const cache = createRecursiveCache();

  const key = {};
  const value = {};

  cache.set([key], value);
  assert.strictEqual(cache.get([key]), value);
  cache.delete([key]);
  assert.strictEqual(cache.get([key]), undefined);
});

it("deletes nested value", () => {
  const cache = createRecursiveCache();

  const key1 = {};
  const key2 = {};
  const value = {};

  cache.set([key1, key2], value);
  assert.strictEqual(cache.get([key1, key2]), value);
  cache.delete([key1, key2]);
  assert.strictEqual(cache.get([key1, key2]), undefined);
});

it("deletes nil key", () => {
  const cache = createRecursiveCache();

  const value = {};

  cache.set([], value);
  assert.strictEqual(cache.get([]), value);
  cache.delete([]);
  assert.strictEqual(cache.get([]), undefined);
});

it("walks a key without iterating or copying it", () => {
  // Every call of a memoized function looks its arguments up here, and a
  // selector proxy's on every read, so a walk that copied the key's tail
  // at each level made garbage a frame.
  const cache = createRecursiveCache();
  const key1 = {};
  const key2 = {};
  cache.set([key1, key2], "value");
  const iterate = Array.prototype[Symbol.iterator];
  let walks = 0;
  Array.prototype[Symbol.iterator] = function () {
    walks += 1;
    return iterate.call(this);
  };
  try {
    cache.get([key1, key2]);
    cache.has([key1, key2]);
    cache.size();
    cache.delete([key1, key2]);
  } finally {
    Array.prototype[Symbol.iterator] = iterate;
  }
  assert.equal(walks, 0);
  assert.equal(cache.size(), 0);
});

it("counts what it holds as keys come and go", () => {
  const cache = createRecursiveCache();
  const key1 = {};
  const key2 = {};
  cache.set([key1], "a");
  cache.set([key1, key2], "b");
  cache.set([key1, key2], "c");
  cache.set([], "d");
  assert.equal(cache.size(), 3);
  cache.delete([key1]);
  assert.equal(cache.get([key1, key2]), "c", "a longer key stays");
  cache.delete([key1, key2]);
  cache.delete([key1, key2]);
  assert.equal(cache.size(), 1);
  assert.equal(cache.has([key1]), false);
  cache.clear();
  assert.equal(cache.size(), 0);
});

it("drops the levels a deleted key was the only one through", () => {
  // Left behind, an emptied level would keep its map, and a cache whose
  // keys come and go with the nodes a panel builds would only grow.
  const cache = createRecursiveCache();
  const key1 = {};
  const key2 = {};
  cache.set([key1, key2], "value");
  const remove = Map.prototype.delete;
  /** @type {unknown[]} */
  const dropped = [];
  Map.prototype.delete = function (key) {
    dropped.push(key);
    return remove.call(this, key);
  };
  try {
    cache.delete([key1, key2]);
  } finally {
    Map.prototype.delete = remove;
  }
  assert.deepEqual(dropped, [key1], "the level for key1, and with it key2's");
});
