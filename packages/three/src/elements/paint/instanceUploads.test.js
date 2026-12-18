import { describe, test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { markChanged } from "./instanceUploads.js";

/** A buffer of four instances of two floats each, numbered from one. */
const buffer = () =>
  new THREE.InstancedBufferAttribute(new Float32Array([1, 2, 3, 4, 5, 6, 7, 8]), 2);

describe("marking instance buffers that changed", () => {
  test("marks a buffer the first time it is seen", () => {
    const attribute = buffer();
    markChanged(attribute, 4);
    assert.equal(attribute.version, 1);
  });

  test("leaves a buffer whose drawn instances hold what they held", () => {
    const attribute = buffer();
    markChanged(attribute, 4);
    attribute.array[3] = 4;
    markChanged(attribute, 4);
    assert.equal(attribute.version, 1);
  });

  test("marks a buffer when one of its drawn instances changed", () => {
    const attribute = buffer();
    markChanged(attribute, 4);
    attribute.array[5] = 60;
    markChanged(attribute, 4);
    assert.equal(attribute.version, 2);
    // And remembers the change, so the same numbers again are no change.
    markChanged(attribute, 4);
    assert.equal(attribute.version, 2);
  });

  test("compares only the instances that are drawn", () => {
    const attribute = buffer();
    markChanged(attribute, 4);
    attribute.array[7] = 80;
    markChanged(attribute, 3);
    assert.equal(attribute.version, 1);
    // Drawn again, the fourth is a change.
    markChanged(attribute, 4);
    assert.equal(attribute.version, 2);
  });
});

describe("sending only what changed", () => {
  /** @param {THREE.BufferAttribute} attribute */
  const spans = (attribute) => attribute.updateRanges.map(({ start, count }) => [start, count]);
  /** As the renderer does once it has uploaded the buffer. */
  const upload = (/** @type {THREE.BufferAttribute} */ attribute) => attribute.clearUpdateRanges();

  test("the first mark sends the whole buffer", () => {
    const attribute = buffer();
    markChanged(attribute, 4);
    assert.deepEqual(spans(attribute), [[0, 8]]);
  });

  test("a change sends the numbers from the first changed to the last", () => {
    const attribute = buffer();
    markChanged(attribute, 4);
    upload(attribute);
    attribute.array[3] = 40;
    attribute.array[5] = 60;
    markChanged(attribute, 4);
    assert.deepEqual(spans(attribute), [[3, 3]]);
    assert.equal(attribute.version, 2);
  });

  test("marks before an upload send one span that covers them", () => {
    const attribute = buffer();
    markChanged(attribute, 4);
    upload(attribute);
    attribute.array[6] = 70;
    markChanged(attribute, 4);
    attribute.array[1] = 20;
    markChanged(attribute, 4);
    assert.deepEqual(spans(attribute), [[1, 6]]);
  });

  test("a later mark above the first widens the span upwards", () => {
    const attribute = buffer();
    markChanged(attribute, 4);
    upload(attribute);
    attribute.array[1] = 20;
    markChanged(attribute, 4);
    attribute.array[6] = 70;
    markChanged(attribute, 4);
    assert.deepEqual(spans(attribute), [[1, 6]]);
  });

  test("a mark after the first, before an upload, still sends everything", () => {
    const attribute = buffer();
    markChanged(attribute, 4);
    attribute.array[2] = 30;
    markChanged(attribute, 4);
    assert.deepEqual(spans(attribute), [[0, 8]]);
  });

  test("a mark that finds no change sends nothing", () => {
    const attribute = buffer();
    markChanged(attribute, 4);
    upload(attribute);
    markChanged(attribute, 4);
    assert.deepEqual(spans(attribute), []);
  });

  test("the span is the same object from mark to mark", () => {
    const attribute = buffer();
    markChanged(attribute, 4);
    const [span] = attribute.updateRanges;
    upload(attribute);
    attribute.array[0] = 10;
    markChanged(attribute, 4);
    assert.equal(attribute.updateRanges[0], span);
  });
});
