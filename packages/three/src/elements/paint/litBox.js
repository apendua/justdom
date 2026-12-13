import * as THREE from "three";

/**
 * @import {Material} from 'three';
 */

/**
 * The materials a lit box (`data-xr-lit`, `div.js`) can glow as, by name.
 *
 * A lit box takes the scene's lights as a matte surface would, and that is
 * all a surface needs by day. A mesh can also glow, though: an emissive
 * material, a page read by a torch. A box laid over such a mesh would then
 * be the only thing on it that does not glow. So a box can name the
 * material of the surface it sits on, `data-xr-lit="paper"` for a material
 * named here with `setLitMaterial("paper", material)`, and it glows as that
 * material does, in its own colours: the material's emissive over its
 * colour, channel by channel and times its `emissiveIntensity`, is the glow
 * every colour of the box is lit by on top of the lights. A material whose
 * emissive is its colour, at an intensity of a half, glows each box colour
 * at half its own strength. The box reads the material as it is drawn, so a
 * glow the app turns up at dusk is on the box in the same frame.
 *
 * A name nothing is set for, and a box with an empty `data-xr-lit`, glow
 * not at all.
 *
 * @type {Map<string, Material>}
 */
const materials = new Map();

/**
 * Name `material` for lit boxes to glow as, or, given null, take the name
 * away.
 *
 * @param {string} name
 * @param {Material | null} material
 * @returns {void}
 */
export function setLitMaterial(name, material) {
  if (material) {
    materials.set(name, material);
  } else {
    materials.delete(name);
  }
}

/** Scratch, so a draw allocates nothing. */
const emissive = new THREE.Color();

/**
 * Write the glow of the material named `name` into `glow`: its emissive
 * times its intensity over its colour, nought where it has none.
 *
 * @param {string} name
 * @param {THREE.Vector3} glow
 * @returns {void}
 */
export function readLitGlow(name, glow) {
  const material = /** @type {Partial<THREE.MeshLambertMaterial> | undefined} */ (
    materials.get(name)
  );
  if (!material?.emissive || !material.color) {
    glow.set(0, 0, 0);
    return;
  }
  emissive.copy(material.emissive).multiplyScalar(material.emissiveIntensity ?? 1);
  const { color } = material;
  glow.set(
    color.r > 0 ? emissive.r / color.r : 0,
    color.g > 0 ? emissive.g / color.g : 0,
    color.b > 0 ? emissive.b / color.b : 0,
  );
}
