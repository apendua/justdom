import * as THREE from "three";
import type { ControllerHandle, pointers } from "justdom-three";
import { ReactiveMap, Signal } from "justdom-signal";
import { describe, expect, it } from "vitest";
import { isAimedAt } from "./aim.ts";

type Rays = ReturnType<typeof pointers>;

function hand() {
  const source = {} as XRInputSource;
  const controller = new THREE.Object3D();
  const handle = { controller, inputSource: Signal.of(source) } as unknown as ControllerHandle;
  return { source, handle };
}

describe("a hand's aim", () => {
  it("is on a panel when its own ray meets something under the panel", () => {
    const panel = new THREE.Group();
    const button = new THREE.Group();
    const label = new THREE.Mesh();
    panel.add(button);
    button.add(label);
    const other = new THREE.Mesh();
    const [first, second, idle] = [hand(), hand(), hand()];
    const hands = [first.handle, second.handle, idle.handle];
    const rays: Rays = new ReactiveMap();
    const point = ({ handle }: ReturnType<typeof hand>, object: THREE.Object3D) =>
      rays.set(handle.controller, Signal.of({ object } as Parameters<Rays["set"]>[1]["value"]));
    point(first, label);
    point(second, other);
    expect(isAimedAt(panel, first.source, hands, rays)).toBe(true);
    expect(isAimedAt(panel, second.source, hands, rays)).toBe(false);
    expect(isAimedAt(panel, idle.source, hands, rays)).toBe(false);
    expect(isAimedAt(panel, {} as XRInputSource, hands, rays)).toBe(false);
  });
});
