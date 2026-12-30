import type * as THREE from "three";
import type { ControllerHandle, pointers } from "justdom-three";
import { withComputation } from "justdom-signal";

/**
 * Whether `source`'s ray is on something under `panel`. The deck lets rays
 * through everywhere but on its buttons (`opaqueToRays` in
 * `components/Deck.ts`), so there it is one of them the ray is on, and the
 * menu's button is nothing but a button.
 *
 * `rays` holds each hand's last cast, made at the end of the frame before.
 * A press makes a cast of its own as it arrives, before this frame's
 * callbacks, and with the ray where that last cast had it. So asked on the
 * frame a trigger goes down, this agrees with where the press went, but for
 * a press on the very frame its hand stops being tracked, which presses
 * nothing, or the first one after something under the ray came or went.
 */
export function isAimedAt(
  panel: THREE.Object3D,
  source: XRInputSource,
  hands: readonly ControllerHandle[],
  rays: ReturnType<typeof pointers>,
): boolean {
  // Asked from the frame loop, which must not come to depend on the rays.
  return withComputation(null, () => {
    const hand = hands.find(({ inputSource }) => inputSource.get() === source);
    let object: THREE.Object3D | null | undefined = hand && rays.get(hand.controller)?.get().object;
    while (object && object !== panel) {
      object = object.parent;
    }
    return !!object;
  });
}
