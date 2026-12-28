import { component, effects } from "justdom-signal";
import { dom } from "justdom-three";
import { $, children, renderText, set, text } from "justdom-core";
import type { Cabinet } from "../cabinet.ts";
import {
  backglass,
  card,
  readout,
  readoutLabel,
  readoutValue,
  readouts,
  score,
  status,
  subtitle,
  title,
} from "./styles.ts";

/**
 * The backglass: the table's name, the score, which ball this is and how many
 * are left, and a line saying what the machine is waiting for. Stood at the
 * far end of the table where a backglass stands, facing the player.
 *
 * It stays up while the player changes table, and reads the table standing
 * now from `cabinet`, reactively: its name and its game together, from the
 * one cabinet. Between one cabinet going and the next one standing there is
 * none, which reads as no game on a table with no name.
 *
 * It stays up because, rebuilt with the cabinet, unmounting it lost the
 * knobs' rotated dial marks from the control panel's projection. That is a
 * bug in `justdom-mirror`: unmounting one `dom()` panel loses the elements
 * of another in the same portal that a CSS transform turns. Keeping this
 * panel mounted does not fix that. The diagnostics panel, which a session
 * opens and closes from the control panel, mounts and unmounts the same way
 * and can still set it off.
 */
const Backglass = component((ctx: WeakKey, cabinet: () => Cabinet | null) => {
  const game = () => cabinet()?.game.state;
  const phase = () => game()?.phase ?? "off";
  const line = () => {
    switch (phase()) {
      case "off":
        return "Press New game";
      case "ready":
        return "Pull the plunger";
      case "live":
        return `Ball ${game()?.ball} in play`;
      case "over":
        return "Game over";
    }
  };
  return dom(
    ctx,
    $("div", [
      set("className", renderText`${card} ${backglass}`),
      children(
        $("div", [set("className", title), children(text`Pinball`)]),
        $("div", [
          set("className", subtitle),
          children(text`${() => cabinet()?.machine.name ?? ""}`),
        ]),
        $("div", [set("className", score), children(text`${() => game()?.score ?? 0}`)]),
        $("div", [
          set("className", readouts),
          children(
            $("div", [
              set("className", readout),
              children(
                $("div", [set("className", readoutLabel), children(text`Ball`)]),
                $("div", [
                  set("className", readoutValue),
                  children(text`${() => (phase() === "off" ? "–" : game()?.ball)}`),
                ]),
              ),
            ]),
            $("div", [
              set("className", readout),
              children(
                $("div", [set("className", readoutLabel), children(text`Left`)]),
                $("div", [
                  set("className", readoutValue),
                  children(text`${() => (phase() === "off" ? "–" : game()?.ballsLeft)}`),
                ]),
              ),
            ]),
          ),
        ]),
        $("div", [set("className", status), children(text`${line}`)]),
      ),
    ]),
    [
      effects((o) => {
        // A millimetre a pixel: a panel draws a centimetre a pixel at scale
        // one, so a 440px backglass is 44 cm across, about a real one.
        o.scale.setScalar(0.1);
      }),
    ],
  );
});

export default Backglass;
