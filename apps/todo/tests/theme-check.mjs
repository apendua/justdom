/**
 * Switches the system colour scheme while the todo card is a panel in the
 * emulated headset, and checks that the panel follows. The card's palette is
 * a set of custom properties that `index.css` redefines under
 * `@media (prefers-color-scheme: dark)`, so no rule changes when the scheme
 * does: the panel hears the switch only through justdom-three's media watch.
 *
 *   node tests/theme-check.mjs
 *   SHOT=theme.png node tests/theme-check.mjs  # and photograph both schemes
 *   CHROMIUM=<path> node tests/theme-check.mjs # with a Chromium found elsewhere
 *
 * It photographs the middle of the view, where the card hangs, light, then
 * dark, then light again, and fails unless the dark photograph is darker than
 * both light ones. A manual check like `drag-check.mjs`: it needs a browser.
 */
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const HERE = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const { chromium } = await import(
  resolve(HERE, "../showcase/node_modules/playwright-core/index.mjs")
);

/**
 * @param {import("playwright-core").Page} page
 * @param {number} count
 */
async function frames(page, count) {
  await page.evaluate(
    (n) =>
      new Promise((done) => {
        let left = n;
        const step = () => (--left <= 0 ? done(undefined) : requestAnimationFrame(step));
        requestAnimationFrame(step);
      }),
    count,
  );
}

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

const server = await createServer({
  root: HERE,
  configFile: join(HERE, "vite.config.mts"),
  logLevel: "warn",
  server: { port: 0, strictPort: false },
});
await server.listen();
const url = server.resolvedUrls?.local?.[0];
if (!url) throw new Error("no vite url");

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM ?? "/opt/pw-browsers/chromium-1243/chrome-linux64/chrome",
  args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
let ok = false;
try {
  const page = await browser.newPage({ viewport: { width: 1024, height: 640 } });
  page.on("pageerror", (error) => console.log("[pageerror]", error.message));
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto(`${url}?emulator=bare`, { waitUntil: "load" });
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
