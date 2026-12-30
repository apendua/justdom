import { component } from "justdom-signal";
import { $, attr, children, set, text } from "justdom-core";
import { keyLabels, KEYS } from "../input/keyboard.ts";
import { KINDS } from "../game/Pickups.ts";
import { guide, guideInput, guideNote, heading, page } from "./styles.ts";

/** What each control does, on a keyboard and on a pair of controllers. */
const CONTROLS = [
  { does: "Left flipper", keys: KEYS.left, controller: "Left trigger" },
  { does: "Right flipper", keys: KEYS.right, controller: "Right trigger" },
  { does: "Pull the plunger", keys: KEYS.plunger, controller: "Hold a grip" },
  {
    does: "Nudge ◀ ▲ ▶",
    keys: [...KEYS.nudgeLeft, ...KEYS.nudgeUp, ...KEYS.nudgeRight],
    controller: "Flick a stick",
  },
  { does: "New game", keys: KEYS.newGame, controller: "A or X" },
  { does: "Menu and pause", keys: KEYS.menu, controller: "B or Y" },
] as const;

/** The guide: every control, and what there is to play for. */
const ControlsTab = component(() =>
  $("div", [
    set("className", page),
    children(
      $("div", [set("className", heading), children(text`How to play`)]),
      $("div", [
        set("className", guide),
        attr({ "data-head": "" }),
        children(
          $("div", [children(text`Control`)]),
          $("div", [children(text`Keyboard`)]),
          $("div", [children(text`Controller`)]),
        ),
      ]),
      ...CONTROLS.map(({ does, keys, controller }) =>
        $("div", [
          set("className", guide),
          children(
            $("div", [children(text`${does}`)]),
            $("div", [set("className", guideInput), children(text`${keyLabels(keys)}`)]),
            $("div", [set("className", guideInput), children(text`${controller}`)]),
          ),
        ]),
      ),
      $("div", [
        set("className", guideNote),
        children(
          text`Hold the plunger for a harder shot, then let go. Bumpers score 100, and posts and slingshots 10. Bumper hits light the letters on the playfield. Roll over a coin for ${KINDS.coin.score}, and hit a drone to destroy it for ${KINDS.drone.score}. Nudge too often and the table tilts, which costs you the ball.`,
        ),
      ]),
    ),
  ]),
);

export default ControlsTab;
