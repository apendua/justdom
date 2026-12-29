import type * as THREE from "three";
import { component, effects, emit, on, type Op, set, store } from "justdom-signal";
import { $, attr, branch, children, renderText, text, when } from "justdom-core";
import { dom } from "justdom-three";
import type { DiagnosticsControls } from "justdom-three-ui";
import { xrSession } from "justdom-xr/session";
import type { MenuTab } from "../game/menu.ts";
import { PANEL_SCALE } from "../placement.ts";
import type { Settings } from "../settings.ts";
import ControlsTab from "./ControlsTab.ts";
import GameTab, { type GameTabProps } from "./GameTab.ts";
import SettingsTab from "./SettingsTab.ts";
import {
  button,
  closeButton,
  lamp,
  menu,
  panel,
  rail,
  railTab,
  railTitle,
  spacer,
  wordmark,
} from "./styles.ts";

interface MenuProps extends GameTabProps {
  tab: MenuTab;
}

interface MenuCarry {
  stand: THREE.Object3D;
  onPutDown: () => void;
}

interface MenuEvents {
  choose: MenuTab;
  play: void;
  restart: void;
  end: void;
}

/**
 * The menu: a rail of tabs and the one that is chosen. It is an overlay, so
 * that nothing on the table hides it or takes a ray meant for it. Its edges
 * carry `stand`, the group it hangs in, and `onPutDown` hears of the end of
 * each carry. `game/menu.ts` has the rules of when it is open.
 */
const Menu = component(
  (
    ctx: WeakKey,
    settings: Settings,
    diagnostics: DiagnosticsControls,
    { stand, onPutDown }: MenuCarry,
    operators: Op<MenuProps, MenuEvents>,
  ) => {
    const props = store<MenuProps, MenuEvents>(
      { tab: "game", phase: "off", score: 0, ball: 0, balls: 0 },
      operators,
    );
    const playing = () => props.phase === "ready" || props.phase === "live";

    const tab = (id: MenuTab, label: () => string) =>
      $("button", [
        set("className", railTab),
        attr({ type: "button", role: "tab" }),
        attr("aria-selected", () => String(props.tab === id)),
        on("click", () => emit(props, "choose", id)),
        children(
          $("span", [
            set("className", lamp),
            attr("data-lit", () => (props.tab === id ? "on" : undefined)),
          ]),
          text`${label}`,
        ),
      ]);

    return dom(
      ctx,
      $("div", [
        set("className", renderText`${panel} ${menu}`),
        children(
          $("div", [
            set("className", rail),
            attr({ role: "tablist" }),
            children(
              $("div", [
                set("className", renderText`${wordmark} ${railTitle}`),
                children(text`Pinball`),
              ]),
              tab("game", () => (playing() ? "Game" : "Play")),
              tab("settings", () => "Settings"),
              tab("controls", () => "How to play"),
              $("div", [set("className", spacer)]),
              when(
                () => xrSession.get() !== null,
                () =>
                  $("button", [
                    set("className", button),
                    attr({ type: "button" }),
                    on("click", () => {
                      void xrSession.get()?.end();
                    }),
                    children(text`Leave`),
                  ]),
              ),
            ),
          ]),
          branch(
            () => props.tab,
            (key) => {
              switch (key) {
                case "game":
                  return GameTab(settings, props, {
                    play: () => emit(props, "play", undefined),
                    restart: () => emit(props, "restart", undefined),
                    end: () => emit(props, "end", undefined),
                  });
                case "settings":
                  return SettingsTab(settings, diagnostics);
                case "controls":
                  return ControlsTab();
              }
            },
          ),
          // Back to the paused game from any tab. With no game on there is
          // nothing to close the menu for.
          when(playing, () =>
            $("button", [
              set("className", renderText`${button} ${closeButton}`),
              attr({ type: "button", "aria-label": "Back to the game" }),
              on("click", () => emit(props, "play", undefined)),
              children(text`×`),
            ]),
          ),
        ),
      ]),
      [
        effects((o) => {
          o.scale.setScalar(PANEL_SCALE);
        }),
      ],
      { layer: "overlay", draggable: { carried: stand, onPutDown } },
    );
  },
);

export default Menu;
