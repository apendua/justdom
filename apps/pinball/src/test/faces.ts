import { slingshotFace, type SlingshotFace } from "../machine/geometry.ts";
import type { Slingshot } from "../machine/types.ts";

/**
 * A slingshot's face, for a test whose slingshot has one: the tests share
 * this rather than each refusing a `null` of its own.
 */
export function faceOf(slingshot: Slingshot): SlingshotFace {
  const face = slingshotFace(slingshot);
  if (!face) {
    throw new Error(`The slingshot at ${slingshot.from} is too thin to have a face`);
  }
  return face;
}
