import * as THREE from "three";
import { effects, onCleanup, type EntityEffect, type Signal } from "justdom-signal";
import {
  controllers,
  interactions,
  setWorldMatrix,
  useFrame,
  type ControllerHandle,
  type XREventMap,
} from "justdom-three";
import type { BookPreset } from "justdom-book";

/** How near the book a hand takes it where it is, in metres. */
const REACH = 0.08;
/** How long a book taken from afar is on its way to the hand, in ms. */
const PULL_TIME = 250;
/** How far under the book the middle of the hand is then, in metres. */
const PALM = 0.03;

/**
 * How far the fingertips are from the wrist when a hand closes and when it
 * opens, as a share of how far the knuckles are. The straightest finger counts:
 * in the emulator's hands it is at 0.8 in a fist, at 1.2 around a thing that is
 * held, and at 1.8 or more in a pinch and at rest. In between, the hand stays as
 * it was.
 */
const CLOSED = 1.2;
const OPEN = 1.45;
/** The tip and the knuckle of each finger. */
const FINGERS = [
  ["index-finger-tip", "index-finger-phalanx-proximal"],
  ["middle-finger-tip", "middle-finger-phalanx-proximal"],
  ["ring-finger-tip", "ring-finger-phalanx-proximal"],
  ["pinky-finger-tip", "pinky-finger-phalanx-proximal"],
] as const;

const _at = new THREE.Vector3();
const _nearest = new THREE.Vector3();
const _ray = new THREE.Ray();
const _matrix = new THREE.Matrix4();
const _shift = new THREE.Matrix4();
const _box = new THREE.Box3();

/** What a hand holds the book by, and how it took it. */
interface Hold {
  hand: ControllerHandle;
  /** Where the book was in the hand's own frame. */
  offset: THREE.Matrix4;
  /** What takes it from there into the hand, or null where it was in reach. */
  pull: THREE.Vector3 | null;
  /** How much of the pull is done, from 0 to 1. */
  pulled: number;
  /** Where the book was in the room. */
  from: THREE.Matrix4;
}

/** How closed a tracked hand is, or null while it is not seen. */
function closedness({ hand: { joints } }: ControllerHandle): number | null {
  const wrist = joints.wrist;
  if (!wrist?.visible) {
    return null;
  }
  let most = 0;
  for (let i = 0; i < FINGERS.length; i += 1) {
    const tip = joints[FINGERS[i][0]];
    const knuckle = joints[FINGERS[i][1]];
    if (!tip || !knuckle) {
      return null;
    }
    const reach = tip.position.distanceTo(wrist.position);
    most = Math.max(most, reach / knuckle.position.distanceTo(wrist.position));
  }
  return most;
}

/** What moves as the middle of the hand does, or null while it is not seen. */
function palmOf(handle: ControllerHandle): THREE.Object3D | null {
  // three poses the grip for a controller only.
  const palm =
    handle.tracked() === "hand" ? handle.hand.joints["middle-finger-metacarpal"] : handle.grip;
  return palm?.visible ? palm : null;
}

export interface HoldOptions {
  /** Where the book is open. */
  opening: Signal<number>;
  /** Its covers and pages, as `book` takes them, two to a leaf and none missing. */
  pages: HTMLElement;
  preset: BookPreset;
}

/**
 * Lets a hand pick the book up, by the grip of a controller or by closing a
 * bare hand, which a headset reports no press for.
 *
 * A book within reach is taken where the hand is. One that the hand points at
 * comes to it, facing as it did, and lies on the palm. Either way it goes where
 * the hand goes, tilt included, until that hand lets go, and stays there. The
 * other hand can turn its pages meanwhile, or take it over. A grip that lets go
 * before the book has come puts it back.
 */
export const holdInHand = (
  ctx: WeakKey,
  { opening, pages, preset }: HoldOptions,
): EntityEffect<THREE.Group> =>
  effects((book: THREE.Group) => {
    const { stopPropagation } = interactions(ctx);
    const { page, width, paperThickness, boardThickness } = preset;
    const height = (page.height * width) / page.width;
    const leafCount = Math.ceil((pages.children.length - 2) / 2) + 2;
    const thickness = 2 * boardThickness + (leafCount - 2) * paperThickness;
    let hold: Hold | null = null;

    /** The space the book takes, in its own frame. */
    const bounds = () => {
      const at = opening.peek();
      _box.min.set(at === 0 ? 0 : -width, -height / 2, 0);
      _box.max.set(at === leafCount ? 0 : width, height / 2, thickness);
      return _box;
    };

    const take = (hand: ControllerHandle) => {
      const palm = palmOf(hand);
      if (!palm) {
        return;
      }
      palm.updateWorldMatrix(true, false);
      hand.controller.updateWorldMatrix(true, false);
      book.updateWorldMatrix(true, false);
      const box = bounds();
      _matrix.copy(book.matrixWorld).invert();
      _at.setFromMatrixPosition(palm.matrixWorld).applyMatrix4(_matrix);
      const isNear = box.distanceToPoint(_at) < REACH;
      if (!isNear) {
        _ray.origin.setFromMatrixPosition(hand.controller.matrixWorld);
        _ray.direction.set(0, 0, -1).transformDirection(hand.controller.matrixWorld);
        if (!_ray.applyMatrix4(_matrix).intersectBox(box, _nearest)) {
          return;
        }
      }
      const offset = new THREE.Matrix4().copy(palm.matrixWorld).invert().multiply(book.matrixWorld);
      // By the lower half of its back, so that the hand is under the book.
      const pull = isNear
        ? null
        : new THREE.Vector3((box.min.x + box.max.x) / 2, -height / 4, -PALM)
            .applyMatrix4(offset)
            .negate();
      hold = { hand, offset, pull, pulled: 0, from: book.matrixWorld.clone() };
    };

    const release = (hand: ControllerHandle) => {
      if (hold?.hand !== hand) {
        return;
      }
      if (hold.pull && hold.pulled < 1) {
        setWorldMatrix(book, hold.from);
      }
      hold = null;
    };

    const follow = (elapsed: number) => {
      // Where it was last, for as long as the hand is not seen.
      const palm = hold && palmOf(hold.hand);
      if (!hold || !palm) {
        return;
      }
      palm.updateWorldMatrix(true, false);
      _matrix.copy(palm.matrixWorld);
      if (hold.pull) {
        hold.pulled = Math.min(1, hold.pulled + elapsed / PULL_TIME);
        _at.copy(hold.pull).multiplyScalar(THREE.MathUtils.smoothstep(hold.pulled, 0, 1));
        _matrix.multiply(_shift.makeTranslation(_at));
      }
      setWorldMatrix(book, _matrix.multiply(hold.offset));
    };

    const hands = controllers(ctx);
    for (const hand of hands) {
      const { controller } = hand;
      // A hand that also reports a grasp is followed by its joints alone.
      const close = () => {
        if (hand.tracked() !== "hand") take(hand);
      };
      const open = () => {
        if (hand.tracked() !== "hand") release(hand);
      };
      const lose = () => release(hand);
      controller.addEventListener("squeezestart", close);
      controller.addEventListener("squeezeend", open);
      controller.addEventListener("disconnected", lose);
      onCleanup(() => {
        controller.removeEventListener("squeezestart", close);
        controller.removeEventListener("squeezeend", open);
        controller.removeEventListener("disconnected", lose);
      });
    }

    // The page under the ray would else take the grip for a right-click.
    const target = book as unknown as THREE.Object3D<XREventMap>;
    target.addEventListener("squeezestart", stopPropagation);
    onCleanup(() => target.removeEventListener("squeezestart", stopPropagation));

    /** Whether each hand was last seen closed. One that comes closed is not closing. */
    const wasClosed = hands.map(() => true);
    let last = NaN;
    useFrame(ctx, (time) => {
      for (let i = 0; i < hands.length; i += 1) {
        if (hands[i].tracked() !== "hand") {
          wasClosed[i] = true;
          continue;
        }
        const share = closedness(hands[i]);
        if (share === null) {
          continue;
        }
        if (!wasClosed[i] && share < CLOSED) {
          wasClosed[i] = true;
          take(hands[i]);
        } else if (wasClosed[i] && share > OPEN) {
          wasClosed[i] = false;
          release(hands[i]);
        }
      }
      follow(Number.isNaN(last) ? 0 : time - last);
      last = time;
    });
  });
