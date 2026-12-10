import { className, text, set, attr, $, children } from "justdom-core";
import { component } from "justdom-signal";
import { cardStyle, captionStyle, headingStyle, rowStyle } from "./panels.js";
import { SPECIMEN } from "./specimen.js";
// Eight frames of 100 ms, a dot going once round a ring: the same spinner
// encoded both ways, so the row shows that each format plays. 100 ms is a
// duration a GIF can say (it counts in hundredths). 48 by 48 pixels, which
// a panel uploads once per frame change.
import spinnerGif from "../assets/spinner.gif";
import spinnerWebp from "../assets/spinner.webp";

/**
 * The picture path: an `<img>` is an ordinary box with a bitmap in it, and
 * the bitmap is a layer on the same quad that draws the box's background and
 * border ring. Everything the box already knew how to do therefore applies to
 * the picture — the corner radii round it, the border frames it, an
 * overflow-hiding ancestor clips it — which is what the second and third rows
 * are there to show. The last row plays an animated GIF and an animated WebP,
 * decoded frame by frame into the picture's texture.
 */

/**
 * A frame the specimen is deliberately the wrong shape for: half as wide,
 * relative to its height, as the picture is.
 */
const FRAME = `
  width: 120px;
  height: 60px;
  background-color: rgb(228, 231, 240);
  border: 2px solid rgb(122, 128, 148);
`;

const fillStyle = className`
  ${FRAME}
  object-fit: fill;
`;

const containStyle = className`
  ${FRAME}
  object-fit: contain;
`;

const coverStyle = className`
  ${FRAME}
  object-fit: cover;
`;

const coverLeftStyle = className`
  ${FRAME}
  object-fit: cover;
  object-position: left center;
`;

const coverRightStyle = className`
  ${FRAME}
  object-fit: cover;
  object-position: right center;
`;

/** The corners come from the same distance field that rounds a box. */
const avatarStyle = className`
  width: 72px;
  height: 72px;
  border-radius: 50%;
  border: 3px solid rgb(221, 64, 104);
  object-fit: cover;
`;

const roundedStyle = className`
  width: 200px;
  height: 60px;
  border-radius: 14px;
  object-fit: cover;
`;

/**
 * A window shorter than what is in it: the picture is clipped by an ancestor
 * that never touches it, through the clip chain every element in a portal is
 * already subject to.
 */
const windowStyle = className`
  width: 180px;
  height: 60px;
  overflow: hidden;
  border-radius: 10px;
`;

const tallStyle = className`
  display: block;
  width: 180px;
  height: 120px;
  object-fit: cover;
`;

const spinnerStyle = className`
  width: 48px;
  height: 48px;
`;

const ImagesPanel = component((_ctx: WeakKey) => {
  return $("div", [
    set("className", cardStyle),
    children(
      $("h1", [set("className", headingStyle), children(text`Images`)]),
      $("p", [set("className", captionStyle), children(text`object-fit: fill, contain, cover`)]),
      $("div", [
        set("className", rowStyle),
        children(
          $("img", [set("className", fillStyle), attr({ src: SPECIMEN })]),
          $("img", [set("className", containStyle), attr({ src: SPECIMEN })]),
          $("img", [set("className", coverStyle), attr({ src: SPECIMEN })]),
        ),
      ]),
      $("p", [set("className", captionStyle), children(text`object-position, and a radius`)]),
      $("div", [
        set("className", rowStyle),
        children(
          $("img", [set("className", coverLeftStyle), attr({ src: SPECIMEN })]),
          $("img", [set("className", coverRightStyle), attr({ src: SPECIMEN })]),
          $("img", [set("className", avatarStyle), attr({ src: SPECIMEN })]),
        ),
      ]),
      $("p", [set("className", captionStyle), children(text`rounded, and clipped by a window`)]),
      $("div", [
        set("className", rowStyle),
        children(
          $("img", [set("className", roundedStyle), attr({ src: SPECIMEN })]),
          $("div", [
            set("className", windowStyle),
            children($("img", [set("className", tallStyle), attr({ src: SPECIMEN })])),
          ]),
        ),
      ]),
      $("p", [set("className", captionStyle), children(text`animated: a GIF and a WebP`)]),
      $("div", [
        set("className", rowStyle),
        children(
          $("img", [set("className", spinnerStyle), attr({ src: spinnerGif, alt: "GIF" })]),
          $("img", [set("className", spinnerStyle), attr({ src: spinnerWebp, alt: "WebP" })]),
        ),
      ]),
    ),
  ]);
});

export default ImagesPanel;
