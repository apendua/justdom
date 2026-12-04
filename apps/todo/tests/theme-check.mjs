/**
 * Switches the system colour scheme while the todo card is a panel in the
 * emulated headset, and checks that the panel follows. Each colour of the
 * card's palette is a `light-dark()` pair in `index.css`, and no rule names
 * the scheme, so the panel hears the switch only through justdom-three's
 * standing watch on `(prefers-color-scheme: dark)`.
 *
 *   node tests/theme-check.mjs
 *   SHOT=theme.png node tests/theme-check.mjs  # and photograph both schemes
 *   CHROMIUM=<path> node tests/theme-check.mjs # with a Chromium found elsewhere
 *
 * It photographs the middle of the view, where the card hangs, light, then
 * dark, then light again, and fails unless the dark photograph is darker than
 * both light ones. A manual check like `drag-check.mjs`: it needs a browser.
 */
import { resolve } from "node:path";
import { HERE, frames, launch, serve } from "./browser.mjs";

const { PNG } = await import(resolve(HERE, "../showcase/node_modules/pngjs/lib/png.js"));

/**
 * The mean brightness of a screenshot's middle third, where the card hangs,
 * from 0 to 255.
 *
 * @param {import("playwright-core").Page} page
 * @returns {Promise<number>}
 */
async function middleBrightness(page) {
  const png = PNG.sync.read(await page.screenshot());
  let sum = 0;
  let count = 0;
  for (let y = Math.floor(png.height / 3); y < (2 * png.height) / 3; y++) {
    for (let x = Math.floor(png.width / 3); x < (2 * png.width) / 3; x++) {
      const i = (y * png.width + x) * 4;
      sum += png.data[i] + png.data[i + 1] + png.data[i + 2];
      count += 3;
    }
  }
  return sum / count;
}

const server = await serve();
const browser = await launch();
let ok = false;
try {
  const page = await browser.newPage({ viewport: { width: 1024, height: 640 } });
  page.on("pageerror", (error) => console.log("[pageerror]", error.message));
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto(`${server.url}?emulator=bare`, { waitUntil: "load" });
  await page.waitForSelector("li span[draggable]");
  await page.waitForSelector("#ARButton, #VRButton");
  await page.click("#ARButton, #VRButton");
  await page.waitForFunction(
    () =>
      !document.querySelector("[data-xr-loading]") && document.querySelector("[data-xr-portal]"),
  );
  // Each photograph waits for the panel to finish what the switch set off.
  const settle = async () => {
    await frames(page, 30);
    await page.waitForFunction(() => !document.querySelector("[data-xr-busy]"));
    await frames(page, 5);
  };
  /** @param {"light" | "dark"} scheme */
  const read = async (scheme) => {
    await page.emulateMedia({ colorScheme: scheme });
    await settle();
    if (process.env.SHOT) {
      await page.screenshot({ path: process.env.SHOT.replace(/(\.png)?$/, `-${scheme}.png`) });
    }
    const value = await middleBrightness(page);
    console.log(`  ${scheme}: brightness ${value.toFixed(1)}`);
    return value;
  };
  const light = await read("light");
  const dark = await read("dark");
  const lightAgain = await read("light");
  ok = dark < light - 40 && dark < lightAgain - 40;
  console.log(
    ok
      ? "  OK: the panel turned dark with the scheme, and light again"
      : "  FAIL: the panel did not follow the colour scheme",
  );
} finally {
  await browser.close();
  await server.close();
}
process.exit(ok ? 0 : 1);
