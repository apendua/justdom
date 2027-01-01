import { component, effects, type Op, set, store } from "justdom-signal";
import { $, attr, children, list, renderText, text } from "justdom-core";
import { dom } from "justdom-three";
import type { Phase } from "../game/Game.ts";
import { PANEL_SCALE } from "../placement.ts";
import type { Theme } from "../style/types.ts";
import {
  backglass,
  ballLamp,
  ballLamps,
  ends,
  lamp,
  panel,
  score,
  scoreUnlit,
  status,
  wordmark,
} from "./styles.ts";

interface BackglassProps {
  /** The theme's own colours for it, if it has any. */
  look: Theme["backglass"];
  /** The name of the table. */
  table: string;
  phase: Phase;
  score: number;
  /** Which ball is in play or waiting, from 1, and how many a game has. */
  ball: number;
  balls: number;
  /** The table is close to tilting, or has tilted (`game/Game.ts`). */
  warned: boolean;
  tilted: boolean;
}

/** How many digits the score is shown in, the leading ones unlit. */
const DIGITS = 7;

/**
 * The backglass: the table's name, a lamp for each ball of the game, the
 * score, and a line saying what the machine is waiting for. Stood at the far
 * end of the table where a backglass stands, facing the player.
 */
const Backglass = component((ctx: WeakKey, operators: Op<BackglassProps>) => {
  const props = store<BackglassProps>(
    {
      look: undefined,
      table: "",
      phase: "off",
      score: 0,
      ball: 0,
      balls: 0,
      warned: false,
      tilted: false,
    },
    operators,
  );
  const line = () => {
    if (props.tilted) {
      return "Tilt! No flippers until the ball drains";
    }
    if (props.warned) {
      return "Careful, the table is about to tilt";
    }
    switch (props.phase) {
      case "off":
        return "Press Play";
      case "ready":
        return "Pull the plunger";
      case "live":
        return `Ball ${props.ball} in play`;
      case "over":
        return "Game over";
    }
  };
  /** A ball's lamp: the one being played, one still to come, or out. */
  const lit = (ball: number) => {
    if (props.phase === "off" || props.phase === "over" || ball < props.ball) {
      return undefined;
    }
    return ball === props.ball ? "now" : "on";
  };

  return dom(
    ctx,
    $("div", [
      set("className", renderText`${panel} ${backglass}`),
      attr("style", () => {
        const { look } = props;
        return look
          ? `background:${look.panel};border:12px solid ${look.edge};border-radius:4px;color:${look.ink};--ink:${look.ink};--well:${look.well};--slant:normal;--name:${look.font}`
          : "";
      }),
      children(
        $("div", [
          set("className", ends),
          children(
            $("div", [set("className", wordmark), children(text`${() => props.table}`)]),
            $("div", [
              set("className", ballLamps),
              children(
                list(
                  () => Array.from({ length: props.balls }, (_, index) => index + 1),
                  (ball) =>
                    $("div", [
                      set("className", renderText`${lamp} ${ballLamp}`),
                      attr("data-lit", () => lit(ball)),
                    ]),
                ),
              ),
            ]),
          ),
        ]),
        $("div", [
          set("className", score),
          children(
            $("span", [
              set("className", scoreUnlit),
              children(text`${() => "0".repeat(Math.max(0, DIGITS - `${props.score}`.length))}`),
            ]),
            $("span", [children(text`${() => props.score}`)]),
          ),
        ]),
        $("div", [set("className", status), children(text`${line}`)]),
      ),
    ]),
    [
      effects((o) => {
        o.scale.setScalar(PANEL_SCALE);
      }),
    ],
  );
});

export default Backglass;
