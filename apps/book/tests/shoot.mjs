/**
 * Photographs the book in a session on the emulated headset, for a person to
 * look at: twelve positions of the leaves from the reader's place, and one
 * position from six others.
 *
 *   node tests/shoot.mjs                  # into /tmp/shots
 *   SHOTS=out node tests/shoot.mjs        # into another folder
 *   BOOK=story node tests/shoot.mjs       # the demo's book, not the atlas
 *   SIDES=single node tests/shoot.mjs     # a page a leaf
 *   PINS=1.5,2 node tests/shoot.mjs       # only these positions
 *
 * `pinned.html` holds the leaves where the script says. Nothing here checks
 * the pictures, so it is not part of `npm test`.
 */
import { join, dirname } from "node:path";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { closeAll, frames, headPosition, launch } from "justdom-xr/driver";

const HERE = join(dirname(fileURLToPath(import.meta.url)), "..");
const SHOTS = process.env.SHOTS ?? "/tmp/shots";
mkdirSync(SHOTS, { recursive: true });

const PINS = process.env.PINS?.split(",").map(Number);
const POSITIONS = PINS ?? [0, 0.5, 1.02, 1.25, 1.5, 1.75, 1.98, 2, 3.4, 7.5, 21.5, 22];
/** Where the head goes from the reader's first place, and its pitch and yaw. */
const READER = [0, 0.1, -0.2, -0.75, 0];
const OTHERS = PINS
  ? []
  : [
      [-0.35, 0, -0.35, -0.4, -1],
      [0.35, 0, -0.35, -0.4, 1],
      [0, 0.35, -0.45, -1.4, 0],
      [0, -0.05, -0.2, -0.3, 0],
      [0.12, 0, -0.38, -0.8, 0],
      [0, 0.1, -0.7, -1.2, 3.14],
    ];

const server = await createServer({
  root: HERE,
  configFile: join(HERE, "vite.config.mts"),
  logLevel: "warn",
  server: { port: 0 },
});
await server.listen();
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1100, height: 800 } });
page.on("pageerror", (error) => {
  console.error(error);
  process.exitCode = 1;
});
page.on("console", (message) => {
  if (["error", "warning"].includes(message.type())) {
    console.log(`[${message.type()}] ${message.text().slice(0, 400)}`);
  }
});

const sides = process.env.SIDES ?? "double";
const book = process.env.BOOK ?? "atlas";
await page.goto(
  `${server.resolvedUrls.local[0]}tests/pinned.html?emulator=bare&sides=${sides}&book=${book}`,
);
const enter = await page.waitForSelector("#ARButton, #VRButton", { timeout: 60_000 });
await enter.click();
const [x, y, z] = await headPosition(page);

/** Put the head somewhere and turn it, by a pitch and then a yaw. */
const lookFrom = ([right, up, back, pitch, yaw]) =>
  page.evaluate(
    ([position, p, w]) => {
      const device = window.xrDevice;
      Object.assign(device.position, position);
      Object.assign(device.quaternion, {
        x: Math.cos(w / 2) * Math.sin(p / 2),
        y: Math.sin(w / 2) * Math.cos(p / 2),
        z: -Math.sin(w / 2) * Math.sin(p / 2),
        w: Math.cos(w / 2) * Math.cos(p / 2),
      });
    },
    [{ x: x + right, y: y + up, z: z + back }, pitch, yaw],
  );

const shoot = async (name, turned) => {
  await page.evaluate((at) => window.pin(at), turned);
  // The neighbours mount once the open spread has loaded.
  await page.waitForTimeout(700);
  await page.waitForFunction(
    () =>
      document.querySelector("[data-xr-portal]") && !document.querySelector("[data-xr-loading]"),
    undefined,
    { timeout: 60_000, polling: 200 },
  );
  await frames(page, 6);
  await page.screenshot({ path: join(SHOTS, `${name}.png`) });
  console.log(name);
};

await lookFrom(READER);
await page.waitForSelector("[data-xr-portal]", { state: "attached", timeout: 60_000 });
for (const [i, turned] of POSITIONS.entries()) {
  await shoot(`a${String(i).padStart(2, "0")}-at-${turned}`, turned);
}
for (const [i, place] of OTHERS.entries()) {
  await lookFrom(place);
  await shoot(`b${i}-at-2.45`, 2.45);
}
await closeAll(page, browser, server);
process.exit();
