import { setupJsdom } from "@apendua/jsdom-env";

setupJsdom();

// Every read moved to the layout style is held to reading no own paint
// property, in every test that reaches it (`getLayoutStyleCached`).
const { guardLayoutStylesForTests } = await import("../elements/mirror/styleReads.js");
guardLayoutStylesForTests(true);
