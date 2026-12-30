import "@fontsource/eb-garamond/400.css";
import "@fontsource/eb-garamond/400-italic.css";
import "@fontsource/uncial-antiqua/400.css";
import { installEmulator } from "justdom-xr/offer";
import "./story.css";

const pages = document.querySelector<HTMLElement>("#atlas")!;

// The type is loaded before the session, so that no page is drawn twice.
Promise.all([
  installEmulator({ touch: {} }),
  document.fonts.load('20px "EB Garamond"'),
  document.fonts.load('italic 20px "EB Garamond"'),
  document.fonts.load('30px "Uncial Antiqua"'),
])
  .then(() => import("./xr"))
  .then((xr) => xr.start(pages))
  .catch((err) => console.error("Could not start the book:", err));
