import { component, effects, emit, on, type Op, set, store } from "justdom-signal";
import { $, attr, children, renderText } from "justdom-core";
import { dom, KEY_ATTRIBUTE } from "justdom-three";
import { PANEL_SCALE } from "../placement.ts";
import { button, menuBar, menuButton } from "./styles.ts";

interface MenuButtonEvents {
  menu: void;
}

/**
 * The way to the menu, a button with the three bars of a menu's icon, hung
 * beside the backglass, out of the way of the hands on the deck.
 */
const MenuButton = component((ctx: WeakKey, operators: Op<object, MenuButtonEvents>) => {
  const props = store<object, MenuButtonEvents>({}, operators);
  return dom(
    ctx,
    $("button", [
      set("className", renderText`${button} ${menuButton}`),
      // A key, though it acts on the release, since only a key hears a finger
      // while another holds a flipper.
      attr({ type: "button", "aria-label": "Menu", [KEY_ATTRIBUTE]: "" }),
      on("click", () => emit(props, "menu", undefined)),
      children(...Array.from({ length: 3 }, () => $("span", [set("className", menuBar)]))),
    ]),
    [
      effects((o) => {
        o.scale.setScalar(PANEL_SCALE);
      }),
    ],
  );
});

export default MenuButton;
