/**
 * Steps through the slides in a session on the emulated headset (IWER
 * standing in for a Quest 3), with the real browser stack: vite-served
 * slides in headless Chromium.
 *
 *   node tests/xr-check.mjs
 *   SHOTS=out node tests/xr-check.mjs   # and photograph the session
 *   CHROMIUM=<path> node tests/xr-check.mjs  # with a Chromium found elsewhere
 *
 * The session is entered by the cover's control, with no XR button on the
 * page. The right controller is then aimed at a point on the deck from the
 * figures `src/Scene.ts` places it by, and the script checks that the ray
 * is on the element it was aimed at before it presses the trigger. In
 * order:
 *
 * - Enter, typed in the session, does not end it;
 * - the projector screen and its beam are in the scene;
 * - slide 2's cards stand off the slide by the depth written for them in
 *   the session, its heading and text stay on it, and the cards lie flat
 *   on the page again once it ends;
 * - a click on the slide's right half moves on to slide 2, the cover
 *   staying over it while it leaves and slide 2's cards rising out of the
 *   screen, and a click on its left half goes back to the cover;
 * - `›` moves on to slide 2, and `‹` back from the last slide;
 * - on the cover, a click on the greyed `‹` stays on the cover;
 * - the cover's control ends the session;
 * - on slide 2 the counter's headset button starts a session, its FPS
 *   button puts the frame rate panel up and takes it down, and the
 *   headset button ends the session;
 * - on a page with no WebXR the counter links to the slide on show under
 *   the emulator;
 * - on the page, a slide stepped past while its boxes still come on is
 *   taken down at once, and `‹` takes clicks while a slide leaves.
 *
 * It fails if any of them does not happen, or if the page throws. It needs a
 * browser and takes about half a minute under SwiftShader, so it is kept out
 * of `npm test`; `.github/workflows/driven.yml` runs it on pull requests.
 */
import { join, resolve, dirname } from "node:path";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import {
  aimAt,
  check,
  closeAll,
  finish,
  frames,
  headPosition,
  launch,
  observeThree,
  press,
} from "justdom-xr/driver";

const HERE = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const SHOTS = process.env.SHOTS;
if (SHOTS) {
  mkdirSync(SHOTS, { recursive: true });
}

/** Mirrors `src/Scene.ts`: a centimetre a px, scaled, and how far away. */
const METRES_PER_PX = 0.01 * 0.08;
const DISTANCE = 1.6;
const SLIDE = { width: 1920, height: 1080 };

/**
 * Where the middle of the first element `selector` names is on the deck,
 * in the deck's own px, whatever the page scales it to.
 *
 * @param {import("playwright-core").Page} page
 * @param {string} selector
 * @returns {Promise<{ x: number, y: number }>}
 */
function onDeck(page, selector) {
  return page.evaluate((sel) => {
    const deck = /** @type {HTMLElement} */ (document.getElementById("deck"));
    const target = document.querySelector(sel);
    if (!target) throw new Error(`nothing is ${sel}`);
    const d = deck.getBoundingClientRect();
    const t = target.getBoundingClientRect();
    const scale = d.width / deck.offsetWidth;
    return {
      x: (t.left + t.width / 2 - d.left) / scale,
      y: (t.top + t.height / 2 - d.top) / scale,
    };
  }, selector);
}

/**
 * Aim the ray at the middle of `selector`'s element and say whether it is
 * on `hovered`, which takes `data-xr-hover` when it is.
 *
 * @param {import("playwright-core").Page} page
 * @param {[number, number, number]} head
 * @param {string} selector
 * @param {string} [hovered]
 */
async function aimAtElement(page, head, selector, hovered = selector) {
  const { x, y } = await onDeck(page, selector);
  return aimAtPoint(page, head, x, y, hovered);
}

/**
 * Aim the ray at a point on the deck, in the deck's own px, and say whether
 * it is on `hovered`.
 *
 * @param {import("playwright-core").Page} page
 * @param {[number, number, number]} head
 * @param {number} x
 * @param {number} y
 * @param {string} hovered
 */
async function aimAtPoint(page, head, x, y, hovered) {
  await aimAt(page, head, [
    (x - SLIDE.width / 2) * METRES_PER_PX,
    (SLIDE.height / 2 - y) * METRES_PER_PX,
    -DISTANCE,
  ]);
  return page.evaluate(
    (sel) => document.querySelector(sel)?.hasAttribute("data-xr-hover") ?? false,
    hovered,
  );
}

/**
 * How far the first element `selector` names stands off its slide, in px:
 * the z its computed transform and those of its ancestors below the deck
 * move it by, 0 when none of them has one.
 *
 * @param {import("playwright-core").Page} page
 * @param {string} selector
 */
function depthOf(page, selector) {
  return page.evaluate((sel) => {
    const deck = document.getElementById("deck");
    let z = 0;
    for (let el = document.querySelector(sel); el && el !== deck; el = el.parentElement) {
      const { transform } = getComputedStyle(el);
      if (transform !== "none") z += new DOMMatrix(transform).m43;
    }
    if (!document.querySelector(sel)) throw new Error(`nothing is ${sel}`);
    return z;
  }, selector);
}

/**
 * How many boxes of each slide stand off it in a session: those with a
 * depth (`--z`) written for them in `src/index.css`, by slide id.
 *
 * @param {import("playwright-core").Page} page
 * @returns {Promise<[string, number][]>}
 */
function raisedCounts(page) {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll("#deck > section"), (slide) => [
      slide.id,
      Array.from(slide.querySelectorAll("*")).filter(
        (el) => getComputedStyle(el).getPropertyValue("--z") !== "0px",
      ).length,
    ]),
  );
}

/**
 * Wait until no box of `selector`'s slide is still coming on, so that the
 * slide leaves when stepped past rather than being taken down at once.
 *
 * @param {import("playwright-core").Page} page
 * @param {string} selector
 */
function entranceOver(page, selector) {
  return page.waitForFunction(
    (sel) =>
      !document
        .querySelector(sel)
        ?.getAnimations({ subtree: true })
        .some((a) => a.playState === "running"),
    selector,
    { timeout: 10_000 },
  );
}

/**
 * Note, at the moment `selector`'s slide is marked as leaving, whether it is
 * still on show and which animation its first raised box and `watched` then
 * run, however late the check comes. `leavingSeen` reads it; it is null
 * while nothing has left.
 *
 * @param {import("playwright-core").Page} page
 * @param {string} selector
 * @param {string} watched
 */
function watchLeaving(page, selector, watched) {
  return page.evaluate(
    ([sel, other]) => {
      const w = /** @type {any} */ (window);
      w.leavingSeen = null;
      const slide = /** @type {HTMLElement} */ (document.querySelector(sel));
      new MutationObserver((_, observer) => {
        if (!slide.hasAttribute("data-leaving")) return;
        const box = document.querySelector(other);
        const own = Array.from(slide.querySelectorAll("*")).find(
          (el) => getComputedStyle(el).getPropertyValue("--z") !== "0px",
        );
        w.leavingSeen = {
          shown: !slide.hidden,
          sinking: own ? getComputedStyle(own).animationName : "",
          animation: box ? getComputedStyle(box).animationName : "",
        };
        observer.disconnect();
      }).observe(slide, { attributes: true, attributeFilter: ["data-leaving"] });
    },
    [selector, watched],
  );
}

/**
 * @param {import("playwright-core").Page} page
 * @returns {Promise<{ shown: boolean, sinking: string, animation: string } | null>}
 */
const leavingSeen = (page) => page.evaluate(() => /** @type {any} */ (window).leavingSeen);

/** @param {import("playwright-core").Page} page */
const slideShown = (page) => page.evaluate(() => location.hash || "#1");

/**
 * Waits until the scene shows the slide the page shows. `#deck` is an atomic
 * panel: it brings a slide change into the scene only once its animations
 * stop invalidating what it read (the old slide sinks over 400 ms, the new
 * one rises over 600 ms plus a stagger), and until then the scene still holds
 * the old slide, which is what a ray aimed early meets. `data-xr-busy` is off
 * the panel once it has caught up. The `getAnimations()` clause sees a change
 * in the same task as the key or click that starts it.
 *
 * @param {import("playwright-core").Page} page
 */
async function settle(page) {
  await page.waitForFunction(
    () =>
      !document.querySelector("[data-xr-loading], [data-leaving], [data-xr-busy]") &&
      document.getAnimations().every((animation) => animation.playState !== "running"),
    undefined,
    { timeout: 60_000 },
  );
  await frames(page, 10);
}

async function main() {
  const server = await createServer({
    root: HERE,
    configFile: join(HERE, "vite.config.mts"),
    logLevel: "warn",
    server: { port: 0, strictPort: false },
  });
  await server.listen();
  const url = server.resolvedUrls?.local?.[0];
  if (!url) throw new Error("no vite url");

  const browser = await launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await observeThree(page);
    /** @type {string[]} */
    const errors = [];
    page.on("pageerror", (error) => {
      errors.push(error.message);
      console.log("[pageerror]", error.message);
    });
    await page.goto(`${url}?emulator=bare`, { waitUntil: "load" });

    console.log("\n== entering by the cover");
    await page.waitForSelector("button.door", { timeout: 60_000 });
    check(
      (await page.locator("#ARButton, #VRButton").count()) === 0,
      "the page has no XR button of its own",
    );
    await page.click("button.door");
    const entered = await page
      .waitForFunction(
        () => document.getElementById("deck")?.hasAttribute("data-xr-portal"),
        undefined,
        {
          timeout: 60_000,
        },
      )
      .then(
        () => true,
        () => false,
      );
    check(entered, "the cover's control started a session that mirrors the deck");
    if (!entered) {
      throw new Error("no session to check");
    }
    await settle(page);
    if (SHOTS) await page.screenshot({ path: join(SHOTS, "cover.png") });
    const head = await headPosition(page);
    const inSession = () => page.evaluate(() => document.body.hasAttribute("data-session"));

    await page.keyboard.press("Enter");
    await frames(page, 10);
    check(await inSession(), "Enter typed in the session does not end it");

    const room = await page.evaluate(() => {
      const scene = /** @type {any} */ (window).threeScenes[0];
      return ["projector screen", "projector beam"].map((name) => !!scene?.getObjectByName(name));
    });
    check(room[0] && room[1], "the projector screen and its beam are in the scene");

    console.log("\n== stepping by the ray");
    check(
      await aimAtPoint(page, head, 1500, 300, "#cover"),
      "the ray is on the cover's right half",
    );
    await entranceOver(page, "#cover");
    await watchLeaving(page, "#cover", "#need .card");
    await press(page, "trigger");
    check((await slideShown(page)) === "#2", "a click on the right half moved on to slide 2");
    const coverLeft = await leavingSeen(page);
    check(!!coverLeft?.shown, "and the cover stays on show over it while it leaves");
    check(coverLeft?.sinking === "sink", "its boxes sinking back onto the screen");
    check(coverLeft?.animation === "emerge", "while slide 2's cards rise out of the screen");
    check(
      await page
        .waitForFunction(() => document.getElementById("cover")?.hidden, undefined, {
          timeout: 5_000,
        })
        .then(
          () => true,
          () => false,
        ),
      "and once it has left, the cover is hidden",
    );
    await settle(page);
    check((await depthOf(page, "#need .card")) === 72, "slide 2's cards stand 72 px off it");
    check(
      (await depthOf(page, "#need .head h2")) === 0 && (await depthOf(page, "#need .lede")) === 0,
      "and its heading and text lie on the slide",
    );
    check(
      (await raisedCounts(page)).every(([, n]) => n <= 3),
      "and no slide raises more than three boxes",
    );

    check(await aimAtPoint(page, head, 400, 540, "#need"), "the ray is on slide 2's left half");
    await press(page, "trigger");
    check((await slideShown(page)) === "#1", "a click on the left half went back to the cover");
    await settle(page);

    check(await aimAtElement(page, head, '.nav-step[title="Next slide"]'), "the ray is on ›");
    await press(page, "trigger");
    check((await slideShown(page)) === "#2", "› moved on to slide 2");
    await settle(page);

    // From the last slide, so that ‹ is checked apart from ›.
    await page.keyboard.press("End");
    await settle(page);
    check(await aimAtElement(page, head, '.nav-step[title="Previous slide"]'), "the ray is on ‹");
    await press(page, "trigger");
    check((await slideShown(page)) === "#10", "‹ moved back from slide 11 to slide 10");

    await page.keyboard.press("Home");
    await settle(page);
    check(
      await aimAtElement(page, head, '.nav-step[title="Previous slide"]'),
      "the ray is on the cover's greyed ‹",
    );
    await press(page, "trigger");
    check((await slideShown(page)) === "#1", "a click on the greyed ‹ stayed on the cover");

    console.log("\n== leaving by the cover");
    await settle(page);
    check(await aimAtElement(page, head, "button.door"), "the ray is on the cover's control");
    await press(page, "trigger");
    const left = await page
      .waitForFunction(() => !document.body.hasAttribute("data-session"), undefined, {
        timeout: 10_000,
      })
      .then(
        () => true,
        () => false,
      );
    check(left, "the cover's control ended the session");
    check((await slideShown(page)) === "#1", "and the deck is still on the cover");
    check((await depthOf(page, "#need .card")) === 0, "and on the page the cards lie flat");

    console.log("\n== the counter's tools");
    await page.keyboard.press("ArrowRight");
    await settle(page);
    const tool = 'button.nav-tool[title="Open in a headset"]';
    check((await page.locator(tool).count()) === 1, "slide 2's counter has the headset button");
    check(
      (await page.locator(".nav-fps").count()) === 0,
      "and no FPS button on the page, where there is no panel to show",
    );
    if (SHOTS) await page.screenshot({ path: join(SHOTS, "tools.png") });
    await page.click(tool);
    const reentered = await page
      .waitForFunction(() => document.body.hasAttribute("data-session"), undefined, {
        timeout: 30_000,
      })
      .then(
        () => true,
        () => false,
      );
    check(reentered, "the counter's headset button started a session on slide 2");
    if (!reentered) {
      throw new Error("no session to check the tools in");
    }
    await settle(page);
    const head2 = await headPosition(page);
    /** How many objects hang off the camera: the frame rate panel, when up. */
    const onCamera = () =>
      page.evaluate(() =>
        /** @type {any} */ (window).threeScenes[0]
          .getObjectsByProperty("isCamera", true)
          .reduce((n, /** @type {any} */ camera) => n + camera.children.length, 0),
      );
    const before = await onCamera();
    check(await aimAtElement(page, head2, ".nav-fps"), "the ray is on the FPS button");
    await press(page, "trigger");
    await frames(page, 10);
    check(
      (await page.getAttribute(".nav-fps", "aria-pressed")) === "true" &&
        (await onCamera()) > before,
      "FPS put up the frame rate panel",
    );
    if (SHOTS) await page.screenshot({ path: join(SHOTS, "fps.png") });
    check((await slideShown(page)) === "#2", "and did not step the slide");
    await press(page, "trigger");
    await frames(page, 10);
    check((await onCamera()) === before, "and a second press took it down");
    check(
      await aimAtElement(page, head2, 'button.nav-tool[title="Leave the headset"]'),
      "the ray is on the counter's headset button",
    );
    await press(page, "trigger");
    check(
      await page
        .waitForFunction(() => !document.body.hasAttribute("data-session"), undefined, {
          timeout: 10_000,
        })
        .then(
          () => true,
          () => false,
        ),
      "which ended the session",
    );
    check((await slideShown(page)) === "#2", "on slide 2");
    await page.keyboard.press("Home");

    console.log("\n== stepping on the page");
    await entranceOver(page, "#cover");
    await watchLeaving(page, "#need", "#need");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    check((await slideShown(page)) === "#3", "two quick steps on reach slide 3");
    await page.waitForTimeout(600);
    check(
      (await leavingSeen(page)) === null,
      "and slide 2, stepped past while it came on, never stayed to leave",
    );
    await entranceOver(page, "#notrendered");
    const back = await page.evaluate(() => {
      const box = document
        .querySelector('.nav-step[title="Previous slide"]')
        ?.getBoundingClientRect();
      return box ? { x: box.left + box.width / 2, y: box.top + box.height / 2 } : null;
    });
    if (back) {
      await page.mouse.click(back.x, back.y);
      await page.mouse.click(back.x, back.y);
    }
    check(
      (await slideShown(page)) === "#1",
      "two quick clicks on ‹ go back two slides, past the one leaving",
    );

    console.log("\n== the headset link where no session can be opened");
    const plain = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    // No WebXR at all, as on most desktops and phones.
    await plain.addInitScript(() => {
      Object.defineProperty(navigator, "xr", { value: undefined });
    });
    await plain.goto(`${url}#5`, { waitUntil: "load" });
    const link = plain.locator("a.nav-tool");
    await link.waitFor({ timeout: 60_000 });
    check(
      (await link.getAttribute("href")) === "?emulator#5",
      "on slide 5 the counter links to slide 5 under the emulator",
    );
    await plain.keyboard.press("ArrowRight");
    check((await link.getAttribute("href")) === "?emulator#6", "and follows the slide on show");
    await plain.close();

    check(errors.length === 0, `the page threw nothing (${errors.length} errors)`);
    await page.close();
  } finally {
    await closeAll(browser, server);
  }
  finish();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
