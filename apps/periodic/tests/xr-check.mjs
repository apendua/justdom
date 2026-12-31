/**
 * Plays the mirrored table in a session on the emulated headset (IWER
 * standing in for a Quest 3), with the real browser stack: vite-served
 * periodic in headless Chromium.
 *
 *   node tests/xr-check.mjs
 *   SHOTS=out node tests/xr-check.mjs   # and photograph the page and the session
 *   STACKS=1 node tests/xr-check.mjs    # with a stack for anything the page throws
 *   CHROMIUM=<path> node tests/xr-check.mjs  # with a Chromium found elsewhere
 *
 * The right controller is aimed at a point on the panel from the figures
 * the scene places it by (`src/placement.ts`), and the script checks that
 * the ray is on the element it was aimed at before it presses anything.
 * First, a production build must not precache the headset's chunks in its
 * service worker, and the page alone, with no emulator, must not fetch the
 * headset scene. Then, in a session, in order:
 *
 * - the ray on iron's tile hovers it: the inspector shows iron, the page's
 *   popup stays down, the inspector leaves its Bohr model to the atom, and
 *   nothing on the table has a transition to run;
 * - the trigger pins it;
 * - the ray on a tile at each edge, where the curve has it, hovers it;
 * - the atom stands under the middle of the table; the grip, with the ray
 *   on it, brings it into the hand, where it leaves the ray free to hover a
 *   tile, and letting go puts it back;
 * - Discovery, then the 1869 chip, turn the table back to Mendeleev's year,
 *   with gallium's tile a gap he foretold;
 * - the session starts with no frame rate panel, the header's FPS button
 *   puts it up and a second press takes it down;
 * - the × ends the session;
 * - a second session, entered and left, holds no more geometry on the GPU
 *   than the first left behind, so the atom is not built again each time.
 *
 * The script fails if any of them does not happen, or if the page throws
 * along the way. It is kept out of `npm test` because it needs a browser.
 * The browser and the controller are driven through `justdom-xr/driver`.
 */
import { join, resolve, dirname } from "node:path";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build, createServer } from "vite";
import {
  aimAt,
  check,
  closeAll,
  finish,
  frames,
  headPosition,
  hold,
  launch,
  observeThree,
  precache,
  press,
} from "justdom-xr/driver";

const HERE = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * How long the session may take to put the table's panel up. Under
 * SwiftShader on a laptop it takes about fifteen seconds, and a CI runner
 * has taken more than thirty; the margin is for a slow runner.
 */
const LOAD_TIMEOUT = 240_000;

const SHOTS = process.env.SHOTS;
if (SHOTS) {
  mkdirSync(SHOTS, { recursive: true });
}

async function main() {
  console.log("\n== the precache");
  {
    const { precached, loaded } = await precache(build, HERE);
    console.log(`  precached: ${precached.join(", ")}`);
    check(
      loaded.length > 0 && loaded.every((name) => precached.includes(name)),
      "the service worker precaches every chunk the page loads",
    );
    check(
      precached.every((name) => loaded.includes(name)),
      "and no other: none that only a headset or the emulator imports",
    );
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
  /** @type {typeof import("../src/placement.ts")} */
  const placement = /** @type {any} */ (await server.ssrLoadModule("/src/placement.ts"));

  const browser = await launch();
  try {
    console.log("\n== the page alone");
    {
      // Headless Chromium has a `navigator.xr` that supports no session,
      // which is a laptop's browser: the page is all there is, and the
      // headset scene, with three.js under it, is never fetched.
      const plain = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      /** @type {string[]} */
      const fetched = [];
      plain.on("request", (request) => fetched.push(new URL(request.url()).pathname));
      await plain.goto(url, { waitUntil: "load" });
      await plain.waitForSelector("button[aria-label=Oganesson]");
      await plain.waitForLoadState("networkidle");
      check(
        !fetched.some((path) => path.endsWith("/src/xr.ts")),
        "a browser that cannot present does not load the headset scene",
      );
      check(!(await plain.$("#ARButton, #VRButton")), "and shows no Enter button");
      await plain.close();
    }

    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    /** @type {string[]} */
    const errors = [];
    page.on("pageerror", (error) => {
      errors.push(error.message);
      console.log("[pageerror]", process.env.STACKS ? error.stack : error.message);
    });
    // The renderer, for the GPU memory three keeps count of.
    await observeThree(page);
    // No update indicator: it shows or not by how long an update took, which
    // the photos should not depend on.
    await page.goto(`${url}?emulator=bare&indicator=off`, { waitUntil: "load" });
    await page.waitForSelector("button[aria-label=Oganesson]");
    await page.waitForSelector("#ARButton, #VRButton");
    // The tiles' entrance is over before the session starts.
    await page.waitForTimeout(1500);
    if (SHOTS) {
      await page.screenshot({ path: join(SHOTS, "page.png") });
    }
    const entered = Date.now();
    await page.click("#ARButton, #VRButton");
    await page.waitForFunction(
      () =>
        document.querySelector("#table[data-xr-portal]") &&
        !document.querySelector("[data-xr-loading]"),
      undefined,
      { timeout: LOAD_TIMEOUT, polling: 1000 },
    );
    console.log(`  the panel was up ${((Date.now() - entered) / 1000).toFixed(1)} s after Enter`);
    await frames(page, 30);

    // Where the head was as the session started, which is the origin of the
    // `local` space the scene is laid out in.
    const head = await headPosition(page);

    /**
     * Where the middle of the element `selector` finds is in the scene, on
     * the cylinder the table is bent round.
     *
     * @param {string} selector
     */
    const onTable = async (selector) => {
      const { table, element } = await page.evaluate((q) => {
        const target = document.querySelector(q);
        if (!target) throw new Error(`no ${q} on the table`);
        return {
          table: /** @type {Element} */ (document.querySelector("#table"))
            .getBoundingClientRect()
            .toJSON(),
          element: target.getBoundingClientRect().toJSON(),
        };
      }, selector);
      const metres = 0.01 * placement.tableScale(table.width);
      const [tx, ty, tz] = placement.TABLE_AT;
      const radius = placement.TABLE_RADIUS;
      const across = element.left + element.width / 2 - table.left - table.width / 2;
      const turn = (across * metres) / radius;
      return /** @type {[number, number, number]} */ ([
        tx + radius * Math.sin(turn),
        ty - (element.top + element.height / 2 - table.top - table.height / 2) * metres,
        tz + radius * (1 - Math.cos(turn)),
      ]);
    };

    /** @param {string} selector @param {string} name */
    const has = (selector, name) =>
      page.evaluate(
        ([q, n]) => document.querySelector(q)?.hasAttribute(n) ?? false,
        [selector, name],
      );

    const tableText = () => page.$eval("#table", (table) => table.textContent ?? "");

    /**
     * Press, by the ray, the button with this text, and wait for the scene to
     * draw what the press changed. Discovery's chips are shown in the DOM at
     * once, but the panel draws the change over a few frames, more than ten
     * on a slow runner, and a ray aimed before that meets the old picture.
     * `data-xr-busy` is off the panel once it has caught up.
     */
    const pressButton = async (/** @type {string} */ label) => {
      const id = await page.evaluate((text) => {
        const button = [...document.querySelectorAll("#table button")].find(
          (b) => b.textContent === text,
        );
        if (!button) throw new Error(`no ${text} button`);
        button.id ||= `check-${text.replace(/\W+/g, "-")}`;
        return button.id;
      }, label);
      await aimAt(page, head, await onTable(`#${id}`));
      check(await has(`#${id}`, "data-xr-hover"), `the ray is on ${label}`);
      await press(page, "trigger");
      await page.waitForFunction(() => !document.querySelector("[data-xr-busy]"), undefined, {
        timeout: 60_000,
      });
      await frames(page, 10);
    };

    console.log("\n== a tile");
    const iron = "button[aria-label=Iron]";
    await aimAt(page, head, await onTable(iron));
    await frames(page, 10);
    check(await has(iron, "data-xr-hover"), "the ray is on iron's tile");
    // The inspector follows the ray once it has rested on the tile for
    // `SETTLE_MS`, which is a time, not a number of frames.
    const inspected = await page
      .waitForFunction(
        () => /IronTransition metal/.test(document.querySelector("#table")?.textContent ?? ""),
        undefined,
        { timeout: 5_000 },
      )
      .then(
        () => true,
        () => false,
      );
    check(inspected, "the inspector shows iron");
    const text = await tableText();
    check(!text.includes("26 · Transition metal"), "and no popup comes up over it");
    check(
      await page.evaluate(() =>
        [...document.querySelectorAll("#table *")].every(
          (node) => getComputedStyle(node).animationName !== "periodic-spin",
        ),
      ),
      "and the inspector has no Bohr model",
    );
    check(
      await page.evaluate(() =>
        [...document.querySelectorAll("#table *")].every((node) =>
          getComputedStyle(node)
            .transitionDuration.split(",")
            .every((duration) => parseFloat(duration) === 0),
        ),
      ),
      "and nothing on the table fades",
    );
    if (SHOTS) {
      await frames(page, 20);
      await page.screenshot({ path: join(SHOTS, "session-iron.png") });
    }
    await press(page, "trigger");
    await frames(page, 10);
    check(await has(iron, "data-pinned"), "the trigger pins it");

    console.log("\n== the edges");
    // So far round that the ray would go past the edge of a flat table.
    for (const name of ["Francium", "Oganesson"]) {
      const tile = `button[aria-label=${name}]`;
      await aimAt(page, head, await onTable(tile));
      await frames(page, 10);
      check(await has(tile, "data-xr-hover"), `the ray is on ${name}'s tile`);
    }

    console.log("\n== the atom");
    {
      /**
       * Where the atom is in the scene, and how far it is from the object
       * it hangs off, which is the controller while a hand holds it.
       */
      const atom = () =>
        page.evaluate(() => {
          const scene = /** @type {any} */ (window).threeScenes.at(-1);
          const o = scene.getObjectByName("atom");
          const at = o.getWorldPosition(o.position.clone());
          const from = o.parent.getWorldPosition(o.position.clone());
          return {
            at: /** @type {[number, number, number]} */ ([at.x, at.y, at.z]),
            onScene: o.parent === scene,
            fromParent: at.distanceTo(from),
          };
        });
      const table = await page.$eval("#table", (t) => t.getBoundingClientRect().toJSON());
      const height = placement.tableHeight(table);
      const home = placement.atomAt(height);
      const near = (/** @type {number[]} */ a, /** @type {number[]} */ b) =>
        Math.hypot(...a.map((v, i) => v - b[i])) < 0.01;
      const standing = await atom();
      check(near(standing.at, home), "the atom stands where `atomAt` puts it");
      check(
        standing.at[1] + placement.ATOM_RADIUS < placement.TABLE_AT[1] - height / 2 &&
          Math.abs(standing.at[0]) < 0.01,
        "which is under the middle of the table",
      );
      await aimAt(page, head, standing.at);
      await hold(page, "squeeze", 1);
      const held = await atom();
      check(
        !held.onScene && Math.abs(held.fromParent + placement.HELD_AT[2]) < 0.01,
        "the grip brings it into the hand",
      );
      const tile = "button[aria-label=Oganesson]";
      await aimAt(page, head, await onTable(tile));
      await frames(page, 10);
      check(await has(tile, "data-xr-hover"), "and the ray of the hand holding it is free");
      if (SHOTS) {
        await frames(page, 20);
        await page.screenshot({ path: join(SHOTS, "session-held.png") });
      }
      await hold(page, "squeeze", 0);
      const back = await atom();
      check(back.onScene && near(back.at, home), "letting go puts it back under the table");
    }

    console.log("\n== Mendeleev's year");
    await pressButton("Discovery");
    await pressButton("Mendeleev, 1869");
    check((await tableText()).includes("63 of 118 known in 1869"), "the table is set to 1869");
    check(
      await has("button[aria-label=Gallium]", "data-prophecy"),
      "and gallium's tile is a gap Mendeleev foretold",
    );
    const gallium = "button[aria-label=Gallium]";
    await aimAt(page, head, await onTable(gallium));
    await frames(page, 30);
    if (SHOTS) {
      await page.screenshot({ path: join(SHOTS, "session-1869.png") });
    }

    console.log("\n== the frame rate");
    {
      /** How many objects hang off the camera: the frame rate panel, when up. */
      const onCamera = () =>
        page.evaluate(() =>
          /** @type {any} */ (window).threeScenes[0]
            .getObjectsByProperty("isCamera", true)
            .reduce((n, /** @type {any} */ camera) => n + camera.children.length, 0),
        );
      const before = await onCamera();
      check(before === 0, "the session shows no frame rate until it is asked for");
      await pressButton("FPS");
      check((await onCamera()) > before, "FPS puts up the frame rate panel");
      await pressButton("FPS");
      check((await onCamera()) === before, "and a second press takes it down");
    }

    console.log("\n== the ×");
    await pressButton("×");
    await frames(page, 10);
    check(
      !(await page.evaluate(() => document.querySelector("#table[data-xr-portal]"))),
      "the × ends the session",
    );

    console.log("\n== a second session");
    {
      const geometries = () =>
        page.evaluate(
          () => /** @type {any} */ (window).threeRenderers.at(-1).info.memory.geometries,
        );
      // The panel goes a little after the session does, so the count is
      // read once it holds still for a second.
      const settledGeometries = async () => {
        let count = await geometries();
        for (let tries = 0; tries < 20; tries++) {
          await page.waitForTimeout(1000);
          const next = await geometries();
          if (next === count) break;
          count = next;
        }
        return count;
      };
      const first = await settledGeometries();
      await page.click("#ARButton, #VRButton");
      await page.waitForFunction(
        () =>
          document.querySelector("#table[data-xr-portal]") &&
          !document.querySelector("[data-xr-loading]"),
        undefined,
        { timeout: LOAD_TIMEOUT, polling: 1000 },
      );
      await frames(page, 30);
      await page.evaluate(() =>
        /** @type {any} */ (window).threeRenderers.at(-1).xr.getSession().end(),
      );
      await page.waitForFunction(() => !document.querySelector("#table[data-xr-portal]"));
      // What the panel built goes a little later still, so the count has
      // ten seconds to come back down before it is read.
      await page
        .waitForFunction(
          (before) =>
            /** @type {any} */ (window).threeRenderers.at(-1).info.memory.geometries <= before,
          first,
          { timeout: 10_000 },
        )
        .catch(() => {});
      const second = await settledGeometries();
      check(
        second <= first,
        `a second session freed what it built (${first} geometries after the first, ${second} after the second)`,
      );
    }

    check(errors.length === 0, `the page threw nothing (${errors.length} errors)`);
    await page.close();
  } finally {
    await closeAll(browser, server);
  }
}

main()
  .then(finish)
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
