import { $, $$, Nothing, attr, branch, children, on, set, text } from "justdom-core";
import { Signal } from "justdom-signal";
import { xrSession } from "justdom-xr/session";

/**
 * What the cover can offer: nothing yet, while the page is still finding out
 * whether it can open a session; a way into one, which is justdom-three's
 * own XR button kept off the page and pressed for the visitor; or, where no
 * session can be opened, the same deck under an emulated headset.
 */
export type Door =
  { kind: "asking" } | { kind: "headset"; xrButton: HTMLElement } | { kind: "emulator" };

export const door = Signal.of<Door>({ kind: "asking" });

/**
 * A headset seen from the front, in the button's own colour, `width` px
 * wide: the cover's control and the counter's both wear it.
 */
export const headsetIcon = (className: string, width: number) =>
  $$("svg", [
    attr({
      class: className,
      viewBox: "0 0 48 32",
      width: String(width),
      height: String((width * 2) / 3),
      "aria-hidden": "true",
    }),
    children(
      $$("path", [
        attr({
          d: "M7 4h34a5 5 0 0 1 5 5v13a5 5 0 0 1-5 5H31l-4-5h-6l-4 5H7a5 5 0 0 1-5-5V9a5 5 0 0 1 5-5z",
          fill: "currentColor",
        }),
      ]),
    ),
  ]);

/**
 * The way into a headset, on the cover rather than in the corner of the
 * page, where justdom-three's button goes in the demos. It is part of the
 * slide, so in a session it is mirrored with the rest of it and a ray's
 * click on it ends the session it started.
 *
 * The press is passed on to the XR button, which keeps the session state
 * machine (`createSessionButton` in justdom-three) and asks for the session
 * inside this click, while the page still holds the visitor's activation.
 */
export const HeadsetDoor = () =>
  branch(
    () => door.get().kind,
    (kind) => {
      if (kind === "headset") {
        return $("button", [
          set({ className: "door", type: "button" }),
          on("click", (event: MouseEvent) => {
            // Not a step through the deck, which a click on a slide is.
            event.stopPropagation();
            // A focused button is clicked by Enter, so the first Enter typed
            // in the session would end it. justdom-three's button blurs
            // itself for this, but it was never focused: this one was.
            (event.currentTarget as HTMLElement).blur();
            const current = door.get();
            if (current.kind === "headset") {
              current.xrButton.click();
            }
          }),
          children(
            headsetIcon("door-icon", 48),
            $("span", [
              set({ className: "door-text" }),
              children(
                $("span", [
                  set({ className: "door-label" }),
                  children(
                    text`${() => (xrSession.get() ? "Back to the page" : "Step inside the slides")}`,
                  ),
                ]),
                $("span", [
                  set({ className: "door-note" }),
                  children(
                    text`${() =>
                      xrSession.get()
                        ? "You are reading the same page, mirrored by justdom"
                        : "This deck is a web page, and it runs in your headset"}`,
                  ),
                ]),
              ),
            ]),
          ),
        ]);
      }
      if (kind === "emulator") {
        return $("a", [
          set({ className: "door door-quiet", href: "?emulator" }),
          on("click", (event: MouseEvent) => event.stopPropagation()),
          children(
            headsetIcon("door-icon", 48),
            $("span", [
              set({ className: "door-text" }),
              children(
                $("span", [set({ className: "door-label" }), children(text`No headset here`)]),
                $("span", [
                  set({ className: "door-note" }),
                  children(text`Open the slides with an emulated one`),
                ]),
              ),
            ]),
          ),
        ]);
      }
      return Nothing();
    },
  );
