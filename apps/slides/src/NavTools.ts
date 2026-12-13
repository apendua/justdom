import { $, Nothing, attr, branch, children, on, set, text } from "justdom-core";
import { Signal } from "justdom-signal";
import { xrSession } from "justdom-xr/session";
import { door, headsetIcon } from "./HeadsetDoor";

/**
 * Whether the frame rate panel is up in a session. Written by the counter's
 * FPS button and read by `Scene.ts`, which measures frames only while it is
 * true, so a talk given without it pays nothing for it.
 */
export const fpsShown = Signal.of(false);

/** Not a step through the deck, which a click on a slide is. */
const own = (event: MouseEvent) => {
  event.stopPropagation();
  // A focused button is clicked by Enter, so the first Enter typed in a
  // session would press it again.
  (event.currentTarget as HTMLElement).blur();
};

/**
 * The way into a headset and out again, beside the counter on every slide,
 * as the cover's control is on the cover (`HeadsetDoor`), and like it
 * pressing justdom-three's XR button. Where no session can be opened it
 * links to the slide on show under the emulator; while the page is still
 * asking, it is not there.
 */
const headsetTool = (slideHash: () => string) =>
  branch(
    () => door.get().kind,
    (kind) => {
      if (kind === "headset") {
        const title = () => (xrSession.get() ? "Leave the headset" : "Open in a headset");
        return $("button", [
          set({ className: "nav-step nav-tool", type: "button" }),
          set("title", title),
          attr("aria-label", title),
          on("click", (event: MouseEvent) => {
            own(event);
            const current = door.get();
            if (current.kind === "headset") {
              current.xrButton.click();
            }
          }),
          children(headsetIcon("nav-icon", 30)),
        ]);
      }
      if (kind === "emulator") {
        return $("a", [
          set({ className: "nav-step nav-tool", title: "Open with an emulated headset" }),
          // The slide on show comes along, so the emulated session opens on it.
          set("href", () => `?emulator${slideHash()}`),
          attr({ "aria-label": "Open with an emulated headset" }),
          on("click", (event: MouseEvent) => event.stopPropagation()),
          children(headsetIcon("nav-icon", 30)),
        ]);
      }
      return Nothing();
    },
  );

/**
 * The frame rate panel's switch, in a session only: the panel hangs in the
 * headset's view, and the page has nothing to show it on.
 */
const fpsTool = () =>
  branch(
    () => xrSession.get() !== null,
    (inSession) =>
      inSession
        ? $("button", [
            set({ className: "nav-step nav-tool nav-fps", type: "button" }),
            set("title", () => (fpsShown.get() ? "Hide the frame rate" : "Show the frame rate")),
            attr("aria-pressed", () => String(fpsShown.get())),
            on("click", (event: MouseEvent) => {
              own(event);
              fpsShown.setFn((shown) => !shown);
            }),
            children(text`FPS`),
          ])
        : Nothing(),
  );

/**
 * The counter's tools, before its steps: the headset, then the frame rate.
 * `slideHash` is the address of the slide on show (`hashForSlide`).
 */
export const NavTools = (slideHash: () => string) => [headsetTool(slideHash), fpsTool()];
