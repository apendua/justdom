import * as THREE from "three";
import { cornerRadii } from "../VisualProperties.js";
import { parseCssColor } from "../css/cssColor.js";

/**
 * How what the portal draws round a panel (the loading
 * frame and the update indicator) takes its look from the page. Each field is resolved on its own, and the first of
 * these that sets it wins:
 *
 *   1. The panel option.
 *   2. A CSS custom property on the panel's surface, inherited or its own.
 *   3. The surface's own style, for a field with a CSS counterpart.
 *   4. The default.
 *
 * The surface is the element that is the panel's visible card: the first
 * one in the panel marked `data-xr-surface`, or else the panel's root.
 */

/**
 * @import {RGBA} from '../css/cssColor.js';
 * @import {CornerRadii} from '../VisualProperties.js';
 */

/** What marks the element that is the panel's visible card. */
export const SURFACE_ATTRIBUTE = "data-xr-surface";

/** The corners of what is drawn round a panel that shows none of its own. */
const DEFAULT_RADIUS = 12;

/** The narrowest line a border's own width gives, in px. */
const LEAST_BORDER = 2;

/**
 * What a look is read from: the surface's computed style, or null when it
 * has left the page, whether it was marked, and the width it is drawn at.
 *
 * @typedef {object} SurfaceSource
 * @property {CSSStyleDeclaration | null} style
 * @property {boolean} marked
 * @property {number} width
 */

/**
 * Where a field comes from after its option.
 *
 * @template {{}} T
 * @typedef {object} SurfaceField
 * @property {string} [property] The custom property.
 * @property {(text: string, style: CSSStyleDeclaration) => T | null} [parse]
 *   The property's value, null for one it cannot read, `none` among them,
 *   which a registered property reads as while nothing sets it.
 * @property {(style: CSSStyleDeclaration, source: SurfaceSource) => T | null} [own]
 *   What the surface's own style says, null for nothing.
 * @property {T} fallback
 */

/**
 * The panel's surface: the first marked element in tree order, the root
 * included, or null when none is marked.
 *
 * @param {HTMLElement} root
 * @returns {HTMLElement | null}
 */
export function findMarkedSurface(root) {
  return root.hasAttribute(SURFACE_ATTRIBUTE) ? root : root.querySelector(`[${SURFACE_ATTRIBUTE}]`);
}

/**
 * One field, by the order at the top of this file.
 *
 * @template {{}} T
 * @param {SurfaceField<T>} field
 * @param {T | null | undefined} option
 * @param {SurfaceSource} source
 * @returns {T}
 */
export function resolveField({ property, parse, own, fallback }, option, source) {
  const { style } = source;
  let value = option ?? null;
  if (value === null && style && property && parse) {
    const text = style.getPropertyValue(property).trim();
    value = text === "" ? null : parse(text, style);
  }
  if (value === null && style && own) {
    value = own(style, source);
  }
  return value ?? fallback;
}

/**
 * A colour in CSS syntax, whichever source it is from, or null for one that
 * cannot be read. `currentcolor` is the surface's.
 *
 * @param {string | undefined} text
 * @param {CSSStyleDeclaration | null} style
 * @returns {RGBA | null}
 */
export function readColor(text, style) {
  return text === undefined ? null : parseCssColor(text, style?.color);
}

/**
 * Write a CSS colour into a shader's, its channels read as sRGB.
 *
 * @param {THREE.Vector4} out
 * @param {RGBA} rgba
 */
export function writeColor(out, [r, g, b, a]) {
  scratchColor.setRGB(r, g, b, THREE.SRGBColorSpace);
  out.set(scratchColor.r, scratchColor.g, scratchColor.b, a);
}

const scratchColor = new THREE.Color();

/**
 * A length as a computed style gives it: in px, or a bare zero.
 *
 * @param {string} text
 * @returns {number | null}
 */
export function readLength(text) {
  const match = /^\+?(\d*\.?\d+(?:e[+-]?\d+)?)(px)?$/i.exec(text);
  const value = match ? Number(match[1]) : 0;
  return match && (match[2] || value === 0) ? value : null;
}

/**
 * A share of one, held to it.
 *
 * @param {string} text
 * @returns {number | null}
 */
export function readShare(text) {
  const value = Number(text);
  return Number.isFinite(value) ? Math.min(Math.max(value, 0), 1) : null;
}

/**
 * The surface's border width, wide enough to be seen in a headset. Null
 * for a surface with no border.
 *
 * @param {CSSStyleDeclaration} style
 * @returns {number | null}
 */
export function ownBorderWidth(style) {
  const width = Number.parseFloat(style.borderTopWidth) || 0;
  return width > 0 ? Math.max(width, LEAST_BORDER) : null;
}

/**
 * The corners. The surface's own count only where there is something to
 * follow: a marked surface, or a root with a radius. An unmarked root is
 * usually the portal's own unstyled `div`, whose square corners are nobody's
 * choice.
 *
 * @type {SurfaceField<CornerRadii>}
 */
const CORNERS = {
  own(style, { marked, width }) {
    const em = Number.parseFloat(style.fontSize) || 0;
    // A computed radius is in px or a percentage; the rest is for a
    // stylesheet engine that hands author units through.
    const radii = cornerRadii(style, { px: 1, em, ex: em / 2, percent: width / 100 });
    return marked || radii.some((radius) => radius > 0) ? radii : null;
  },
  fallback: [DEFAULT_RADIUS, DEFAULT_RADIUS, DEFAULT_RADIUS, DEFAULT_RADIUS],
};

/**
 * @param {number | CornerRadii | undefined} option One radius for all four,
 *   or each.
 * @param {SurfaceSource} source
 * @returns {CornerRadii}
 */
export function resolveCorners(option, source) {
  return resolveField(
    CORNERS,
    typeof option === "number" ? [option, option, option, option] : option,
    source,
  );
}

/** The properties already registered, or found to be. */
const registered = new Set();

/**
 * Register custom properties, once a page, so that their computed values
 * arrive resolved, `var()`, `calc()` and `rem` included, and an unset one
 * reads `none`. Where the browser cannot, the raw text is read instead.
 *
 * @param {Record<string, "color" | "length" | "number">} syntaxes
 */
export function registerSurfaceProperties(syntaxes) {
  for (const [name, syntax] of Object.entries(syntaxes)) {
    if (registered.has(name)) {
      continue;
    }
    registered.add(name);
    try {
      globalThis.CSS?.registerProperty?.({
        name,
        syntax: `<${syntax}> | none`,
        inherits: true,
        initialValue: "none",
      });
    } catch {
      // Another copy of this package, or this module before a hot reload,
      // registered it first, on the same terms.
    }
  }
}
