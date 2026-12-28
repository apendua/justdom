import { component, on, set } from "justdom-signal";
import { $, attr, branch, children, text } from "justdom-core";
import { decorOf } from "../cabinet.ts";
import type { Phase } from "../game/Game.ts";
import { TABLE_IDS, TABLE_NOTES, type TableId, TABLES } from "../machine/tables.ts";
import type { Settings } from "../settings.ts";
import { tablePreview } from "../style/preview.ts";
import {
  button,
  heading,
  lamp,
  menuScore,
  page,
  quiet,
  row,
  spacer,
  stack,
  tableCard,
  tableName,
  tableNote,
  tablePicture,
} from "./styles.ts";

/** What the tab reads of the game behind it. */
export interface GameTabProps {
  phase: Phase;
  score: number;
  ball: number;
  balls: number;
}

/** What the player can ask of it. */
export interface GameTabActions {
  /** Start a game, or carry on with the paused one. */
  play(): void;
  restart(): void;
  end(): void;
}

const action = (label: string, act: () => void, kind?: "primary") =>
  $("button", [
    set("className", button),
    attr({ type: "button", "data-kind": kind }),
    on("click", act),
    children(text`${label}`),
  ]);

/** A table to choose: its picture, its name and a line about it. */
const TableCard = (id: TableId, settings: Settings) => {
  const machine = TABLES[id];
  const chosen = () => settings.table === id;
  return $("button", [
    set("className", tableCard),
    attr({ type: "button", role: "radio" }),
    attr("aria-checked", () => String(chosen())),
    on("click", () => {
      settings.table = id;
    }),
    children(
      $("img", [
        set("className", tablePicture),
        set({ src: tablePreview(machine, decorOf(machine)), alt: "" }),
      ]),
      $("div", [
        set("className", tableName),
        children(
          $("span", [
            set("className", lamp),
            attr("data-lit", () => (chosen() ? "on" : undefined)),
          ]),
          text`${machine.name}`,
        ),
      ]),
      $("div", [set("className", tableNote), children(text`${TABLE_NOTES[id]}`)]),
    ),
  ]);
};

/**
 * The menu's first tab, which is one of three screens by the game behind it:
 * the start screen, where a table is chosen and played; the paused game's;
 * and the last game's score, once it is over.
 */
const GameTab = component(
  (settings: Settings, props: Readonly<GameTabProps>, { play, restart, end }: GameTabActions) => {
    const Start = () =>
      $("div", [
        set("className", page),
        children(
          $("div", [set("className", heading), children(text`Choose a table`)]),
          $("div", [
            set("className", row),
            attr({ role: "radiogroup", "aria-label": "Table" }),
            children(...TABLE_IDS.map((id) => TableCard(id, settings))),
          ]),
          $("div", [set("className", spacer)]),
          action("Play", play, "primary"),
        ),
      ]);

    const Paused = () =>
      $("div", [
        set("className", page),
        children(
          $("div", [set("className", heading), children(text`Paused`)]),
          $("div", [set("className", menuScore), children(text`${() => props.score}`)]),
          $("div", [
            set("className", quiet),
            children(text`Ball ${() => props.ball} of ${() => props.balls}`),
          ]),
          $("div", [set("className", spacer)]),
          $("div", [
            set("className", stack),
            children(
              action("Resume", play, "primary"),
              $("div", [
                set("className", row),
                children(action("Restart", restart), action("End game", end)),
              ]),
            ),
          ]),
        ),
      ]);

    const Over = () =>
      $("div", [
        set("className", page),
        children(
          $("div", [set("className", heading), children(text`Game over`)]),
          $("div", [set("className", menuScore), children(text`${() => props.score}`)]),
          $("div", [
            set("className", quiet),
            children(text`Final score on ${() => TABLES[settings.table].name}`),
          ]),
          $("div", [set("className", spacer)]),
          $("div", [
            set("className", stack),
            children(action("Play again", play, "primary"), action("Choose a table", end)),
          ]),
        ),
      ]);

    return branch(
      () => (props.phase === "off" ? "start" : props.phase === "over" ? "over" : "paused"),
      (screen) => ({ start: Start, paused: Paused, over: Over })[screen](),
    );
  },
);

export default GameTab;
