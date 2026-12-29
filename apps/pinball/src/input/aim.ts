import type * as THREE from "three";
import type { ControllerHandle, pointers } from "justdom-three";
import { withComputation } from "justdom-signal";

/**
 * Whether `source`'s ray is on something under `panel`. The deck lets rays
 * through everywhere but on its buttons (`opaqueToRays` in
 * `components/Deck.ts`), so there it is one of them the ray is on.
 *
 * `rays` holds each hand's last cast, made at the end of the frame before.
 * A press goes to what that same cast met, so asked on the frame a trigger
 * goes down this agrees with where the press went.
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
