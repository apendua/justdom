/**
 * Turns the pages of three books in a session on the emulated headset (IWER
 * standing in for a Quest 3), with the real browser stack: vite-served pages
 * in headless Chromium, and the right controller's ray.
 *
 *   node tests/xr-check.mjs
 *   SHOTS=out node tests/xr-check.mjs   # and photograph the sessions
 *   CHROMIUM=<path> node tests/xr-check.mjs  # with a Chromium found elsewhere
 *
 * On the atlas (`atlas.html`), whose line of text says where it is open and
 * how many turns started and ended:
 *
 * - a press on the outer edge turns a leaf;
 * - a leaf that is pulled and let go near its start falls back;
 * - a button on a page is pressed, and the book stays where it is;
 * - a link turns the book to the page it names;
 * - a button turns it to a page that did not exist, which arrives and is
 *   shown.
 *
 * On the story (`index.html`), the demo itself:
 *
 * - its text fits its pages in both languages, and the pages fit a phone;
 * - its pictures move on the page, and not for a reader who asks for less
 *   motion;
 * - in a session only the open pages' pictures move, and none while a leaf
 *   turns, and after it they all move again;
 * - a link on the contents page and the arrow keys turn it;
 * - the button on a page switches the text to Polish;
 * - the other one reads its page aloud, until it is pressed again, the
 *   language is switched or the book is turned;
 * - a squeeze on the book brings it to the controller, it goes where that goes
 *   while the other one turns a page, and it stays where it is let go;
 * - a bare hand that closes on it carries it too, until the hand opens.
 *
 * On Genesis (`genesis/index.html`), whose pages are cut from a text that runs
 * on:
 *
 * - no word of the text is lost or moved, it fits its pages, and its lines are
 *   the ones that were measured;
 * - a link on the page of chapters turns the book to one far in, and a press
 *   on the edge turns a leaf there;
 * - it is carried as the story is.
 *
 * The script fails if any of them does not happen, or if a page throws or the
 * console says something about a book. It is kept out of
 * `npm test` because it needs a browser.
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
  hold,
  launch,
  observeThree,
  press,
} from "justdom-xr/driver";

/** @import { Page } from "playwright-core" */

const HERE = resolve(dirname(fileURLToPath(import.meta.url)), "..");
/** How long a slow runner may take to put pages up or to finish a turn. */
const TIMEOUT = 120_000;
/** The size of a panel's CSS px in its own frame, in metres. */
const PX = 0.01;

/** What a warning of justdom-book's, or a book that did not start, says. */
const ABOUT_A_BOOK = /\b(a|the) book\b/i;

const SHOTS = process.env.SHOTS;
if (SHOTS) {
  mkdirSync(SHOTS, { recursive: true });
}

/** @param {Page} page @param {string} name */
async function shoot(page, name) {
  if (SHOTS) {
    await page.screenshot({ path: join(SHOTS, `${name}.png`) });
  }
}

/** Waits until every page that is up has been drawn. @param {Page} page */
async function loaded(page) {
  await page.waitForFunction(
    () =>
      document.querySelector("[data-xr-portal]") && !document.querySelector("[data-xr-loading]"),
    undefined,
    { timeout: TIMEOUT, polling: 200 },
  );
  await frames(page, 10);
}

/** @param {Page} page */
async function enter(page) {
  await page.waitForSelector("#ARButton, #VRButton", { timeout: TIMEOUT });
  await page.click("#ARButton, #VRButton");
  await loaded(page);
}

/**
 * Where an object of the scene is, by its name, or a point of it.
 *
 * @param {Page} page
 * @param {string} name
 * @param {[number, number]} [at] In the object's own frame.
 * @returns {Promise<[number, number, number]>}
 */
function whereIs(page, name, at = [0, 0]) {
  return page.evaluate(
    ([name, x, y]) => {
      const scenes = /** @type {any} */ (window).threeScenes;
      const object = [...scenes].map((scene) => scene.getObjectByName(name)).find(Boolean);
      if (!object) throw new Error(`no ${name} in the scene`);
      object.updateWorldMatrix(true, false);
      const { x: a, y: b, z: c } = object.localToWorld(object.position.clone().set(x, y, 0));
      return [a, b, c];
    },
    /** @type {const} */ ([name, ...at]),
  );
}

/**
 * Where the middle of an element of a page is, in the scene.
 *
 * @param {Page} page
 * @param {number} number The page's.
 * @param {string} selector
 */
async function onPage(page, number, selector) {
  const at = await page.$eval(selector, (element) => {
    const sheet = element.closest("section");
    if (!sheet) throw new Error("not on a page of the book");
    const a = sheet.getBoundingClientRect();
    const b = element.getBoundingClientRect();
    return /** @type {[number, number]} */ ([
      b.x + b.width / 2 - a.x - a.width / 2,
      a.y + a.height / 2 - b.y - b.height / 2,
    ]);
  });
  return whereIs(page, `book-page-${number}`, [at[0] * PX, at[1] * PX]);
}

/** @param {import("playwright-core").Browser} browser @param {string} url */
async function open(browser, url) {
  const page = await browser.newPage({ viewport: { width: 1100, height: 800 } });
  // The story's voice is an element outside the document.
  await page.addInitScript(() => {
    window.Audio = new Proxy(window.Audio, {
      construct: (Audio, args) => /** @type {any} */ (window.voice = new Audio(...args)),
    });
  });
  /** @type {string[]} */
  const complaints = [];
  page.on("pageerror", (error) => complaints.push(error.stack ?? error.message));
  // Not everything the console says: the controllers' models come from a CDN,
  // and without a network they are missing and the check still runs.
  page.on("console", (message) => {
    if (["error", "warning"].includes(message.type()) && ABOUT_A_BOOK.test(message.text())) {
      complaints.push(message.text());
    }
  });
  await observeThree(page);
  await page.goto(url, { waitUntil: "load" });
  return { page, complaints };
}

/** @param {string[]} complaints */
function checkComplaints(complaints) {
  complaints.forEach((text) => console.log(`  [console] ${text.slice(0, 600)}`));
  check(
    complaints.length === 0,
    `the page threw nothing, and the book warned of nothing (${complaints.length})`,
  );
}

/** @param {import("playwright-core").Browser} browser @param {string} url */
async function readAtlas(browser, url) {
  const { page, complaints } = await open(browser, `${url}tests/atlas.html?emulator=bare`);
  const line = () => page.textContent("#state");
  /** @param {number} opening @param {number} turns @param {string} what */
  const rests = async (opening, turns, what) => {
    const wanted = `opening ${opening}, ${turns} started, ${turns} ended`;
    await page
      .waitForFunction((text) => document.querySelector("#state")?.textContent === text, wanted, {
        timeout: TIMEOUT,
        polling: 100,
      })
      .catch(() => {});
    const now = await line();
    check(now === wanted, `${what}: ${now}`);
    await loaded(page);
  };

  await enter(page);
  const head = await headPosition(page);

  console.log("\n== the edge");
  await aimAt(page, head, await whereIs(page, "book-right-strip"));
  await press(page, "trigger");
  await rests(1, 1, "a press on the edge turns the cover");
  await shoot(page, "atlas-contents");

  console.log("\n== a pull");
  const right = await whereIs(page, "book-right-strip");
  const left = await whereIs(page, "book-left-strip");
  /** @param {number} share Of the way from the right edge to the left. */
  const pullTo = async (share) => {
    await aimAt(
      page,
      head,
      /** @type {[number, number, number]} */ (right.map((v, i) => v + (left[i] - v) * share)),
    );
    await frames(page, 15);
  };
  await pullTo(0);
  await hold(page, "trigger", 1);
  await pullTo(0.2);
  await pullTo(0.35);
  check((await line()) === "opening 1, 2 started, 1 ended", `the leaf is held: ${await line()}`);
  await shoot(page, "atlas-held");
  await pullTo(0.15);
  await hold(page, "trigger", 0);
  await rests(1, 2, "let go near its start, it falls back");

  console.log("\n== a link");
  await aimAt(page, head, await onPage(page, 1, 'a[href="#nile"]'));
  await press(page, "trigger");
  await rests(3, 3, "a link to the Nile turns to page 4");
  check((await page.evaluate(() => scrollY)) === 0, "and the page behind does not scroll");

  console.log("\n== a button");
  await aimAt(page, head, await onPage(page, 5, "#count"));
  await press(page, "trigger");
  await frames(page, 10);
  const count = await page.textContent("#count");
  check(count === "Pressed 1 times", `a button on a page takes a press: ${count}`);
  await rests(3, 3, "and the book stays open there");

  console.log("\n== a page that loads later");
  await page.click("#previous");
  await page.click("#previous");
  await rests(1, 4, "the buttons on the page turn it back");
  const RHINE = '[data-book-page="34"]';
  check(!(await page.$(RHINE)), "the Rhine has no page yet");
  await aimAt(page, head, await onPage(page, 1, "#to-rhine"));
  await press(page, "trigger");
  await rests(18, 5, "a button turns to it all the same");
  await page
    .waitForSelector(`${RHINE}[data-xr-portal]`, { state: "attached", timeout: TIMEOUT })
    .catch(() => {});
  await loaded(page);
  check(!!(await page.$(`${RHINE}[data-xr-portal]`)), "its page has arrived and is up");
  const pages = await page.$$eval("[data-book-page]", (all) => all.length);
  check(pages < 34, `and most of the others were never asked for (${pages} of 34 written)`);
  await shoot(page, "atlas-late-page");

  checkComplaints(complaints);
  await page.close();
}

/** @param {import("playwright-core").Browser} browser @param {string} url */
async function readStory(browser, url) {
  const { page, complaints } = await open(browser, `${url}?emulator=bare`);

  /** The pages with a picture that moves, a clip or a drawing, by their number. */
  const moving = () =>
    page.evaluate(() => {
      const pages = [...(document.querySelector("#book")?.children ?? [])];
      const drawn = document
        .getAnimations()
        .filter(({ playState }) => playState === "running")
        .map(({ effect }) => /** @type {KeyframeEffect} */ (effect).target);
      const clips = [...document.querySelectorAll("video")].filter(({ paused }) => !paused);
      const numbers = [...drawn, ...clips].map((target) =>
        pages.findIndex((sheet) => sheet.contains(target)),
      );
      return [...new Set(numbers)].sort((a, b) => a - b).join(" ");
    });
  /** The recording that sounds, or "" in silence. It has to get past its start. */
  const sounding = () =>
    page.evaluate(async () => {
      const audio = /** @type {any} */ (window).voice;
      const from = audio.currentTime;
      for (let i = 0; i < 50 && !audio.paused && audio.currentTime === from; i++) {
        await new Promise((done) => setTimeout(done, 100));
      }
      return audio.paused || audio.currentTime === from
        ? ""
        : /[a-z]+-[0-9]+(?=[^/]*$)/.exec(audio.src)?.[0];
    });
  /** The pages whose button says that they are being read. */
  const reading = () =>
    page.evaluate(() => {
      const pages = [...(document.querySelector("#book")?.children ?? [])];
      return pages.flatMap((sheet, i) => (sheet.querySelector("[data-reading]") ? [i] : [])).join();
    });
  /** @param {string} recording @param {string} what */
  const hears = async (recording, what) => {
    const [heard, marked] = [await sounding(), await reading()];
    const wanted = recording.split("-")[1] ?? "";
    check(heard === recording && marked === wanted, `${what}: "${heard}", marked on "${marked}"`);
  };
  /** @param {number} first The left page's number. */
  const opensAt = async (first) => {
    await page.waitForSelector(`#book > :nth-child(${first + 1})[data-open]`, {
      state: "attached",
      timeout: TIMEOUT,
    });
    await loaded(page);
  };

  console.log("\n== the story on the page");
  await page.waitForSelector("#ARButton, #VRButton", { timeout: TIMEOUT });
  const all = "2 5 6 9 10 14 16 17";
  check((await moving()) === all, `every picture moves: on ${await moving()}`);
  await page.emulateMedia({ reducedMotion: "reduce" });
  // The page hears of it in its next frame.
  await frames(page, 2);
  check((await moving()) === "", "and none does for a reader who asks for less motion");
  await page.emulateMedia({ reducedMotion: null });
  for (const [code, language] of [
    ["en", "English"],
    ["pl", "Polish"],
  ]) {
    const shown = await page.getAttribute("#book", "data-language");
    check(shown === code, `the text is in ${language} (${shown})`);
    const tooLong = await page.$$eval(".page", (sheets) =>
      sheets.flatMap((sheet, i) => {
        // The text has to end above the button, and the button over the edge.
        const button = sheet.querySelector(".buttons");
        const text = [...sheet.querySelectorAll("div[lang]")].find(
          (part) => part.getClientRects().length > 0,
        );
        const runsOver =
          button &&
          text &&
          text.getBoundingClientRect().bottom > button.getBoundingClientRect().top;
        return runsOver || sheet.scrollHeight > sheet.clientHeight ? [i + 1] : [];
      }),
    );
    check(tooLong.length === 0, `no page is too long in ${language} (${tooLong.join(" ")})`);
    await page.click("#one .language");
  }
  check(await page.isVisible('#one div[lang="en"]'), "and the button switches back to English");

  console.log("\n== the voice on the page");
  const rows = await page.evaluate(() =>
    [...(document.querySelector("#book")?.children ?? [])]
      .flatMap((sheet, i) => (sheet.querySelector(".language + .voice") ? [i] : []))
      .join(" "),
  );
  check(
    rows === "1 3 4 5 7 8 9 11 12 13 15 16",
    `both buttons are on every page with text: ${rows}`,
  );
  const files = await page.evaluate(async () => {
    const audio = /** @type {any} */ (window).voice;
    const names = [];
    // In English, and then in Polish.
    for (let i = 0; i < 2; i++) {
      for (const button of document.querySelectorAll(".voice")) {
        /** @type {HTMLElement} */ (button).click();
        const loaded = await new Promise((done) => {
          audio.onloadedmetadata = () => done(audio.duration > 1);
          audio.onerror = () => done(false);
        });
        if (!loaded) names.push(audio.src);
      }
      /** @type {HTMLElement} */ (document.querySelector(".language")).click();
    }
    return names.join(" ");
  });
  check(files === "", `every page has a recording in both languages (${files})`);
  await hears("", "switching the language stops the voice");
  await page.click("#one .voice");
  await hears("en-3", "the button reads page 3");
  await page.click("#two .voice");
  await hears("en-7", "another page's reads that one instead");
  await page.click("#two .voice");
  await hears("", "a second press stops it");
  /** @param {"pause" | "play"} what As the system does it, for a phone call. */
  const system = async (what) => {
    await page.evaluate((what) => {
      // Not waited for: with nothing to play, it settles once something has.
      /** @type {any} */ (window).voice[what]()?.catch(() => {});
    }, what);
    await frames(page, 5);
  };
  await page.click("#two .voice");
  await hears("en-7", "and a third starts it again");
  await system("pause");
  await hears("", "the button follows when the system pauses the voice");
  await system("play");
  await hears("en-7", "and when it resumes it");
  await page.click("#two .language");
  await system("play");
  await hears("", "but it has nothing to resume once the language is switched");
  await page.click("#two .language");

  await page.setViewportSize({ width: 360, height: 740 });
  // The pages are fitted on the resize event.
  await page.waitForTimeout(300);
  const sizes = await page.evaluate(() => {
    const { left, right } = /** @type {Element} */ (
      document.querySelector("#one")
    ).getBoundingClientRect();
    return { left, right, all: document.documentElement.scrollWidth };
  });
  check(
    sizes.left >= 0 && sizes.right <= 360 && sizes.all <= 360,
    `the pages fit a phone 360px wide: ${JSON.stringify(sizes)}`,
  );
  await shoot(page, "story-phone");
  await page.setViewportSize({ width: 1100, height: 800 });

  console.log("\n== the story in a session");
  await enter(page);
  const head = await headPosition(page);
  check((await moving()) === "", `closed, nothing moves: ${await moving()}`);
  await shoot(page, "story-cover");
  await aimAt(page, head, await whereIs(page, "book-right-strip"));
  await press(page, "trigger");
  await opensAt(1);

  await aimAt(page, head, await onPage(page, 1, 'a[href="#two"]'));
  await press(page, "trigger");
  await page.waitForSelector("#book:not(:has([data-open]))", { state: "attached" });
  check((await moving()) === "", `nothing moves while leaves turn: ${await moving()}`);
  await opensAt(6);
  check((await moving()) === "6", `open at chapter two, only its picture moves: ${await moving()}`);
  const runs = await page.$eval("#book > :nth-child(7) video", async (element) => {
    const video = /** @type {HTMLVideoElement} */ (element);
    const from = video.currentTime;
    await new Promise((done) => setTimeout(done, 500));
    return video.currentTime !== from;
  });
  check(runs, "and its clip runs");
  await shoot(page, "story-chapter-two");

  await aimAt(page, head, await onPage(page, 7, "#two .language"));
  await press(page, "trigger");
  await page.waitForSelector('#two div[lang="pl"]', { timeout: TIMEOUT }).catch(() => {});
  check(await page.isVisible('#two div[lang="pl"]'), "its button turns the text to Polish");
  check(!(await page.isVisible('#two div[lang="en"]')), "and takes the English away");
  await frames(page, 30);
  await shoot(page, "story-polish");

  await aimAt(page, head, await onPage(page, 7, "#two .voice"));
  await press(page, "trigger");
  await hears("pl-7", "the button beside it reads the page in Polish");
  await frames(page, 30);
  await shoot(page, "story-voice");

  await page.keyboard.press("ArrowLeft");
  await opensAt(4);
  await hears("", "and the voice stops once the book is turned");
  check((await moving()) === "5", `an arrow key turns back, to the embers: ${await moving()}`);
  await carry(page, head, "story", async () => {
    await opensAt(6);
    return page.isVisible("#book > :nth-child(7)[data-open]");
  });

  await page.setViewportSize({ width: 360, height: 740 });
  await page.waitForTimeout(300);
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  check(width <= 360, `on a phone the page stays as wide as the screen in a session: ${width}`);

  await page.evaluate(() =>
    /** @type {any} */ (window).threeRenderers.at(-1).xr.getSession().end(),
  );
  await page.waitForSelector("#book:not([data-in-session])", { timeout: TIMEOUT }).catch(() => {});
  check((await moving()) === all, `after it every picture moves again: on ${await moving()}`);

  checkComplaints(complaints);
  await page.close();
}

/**
 * Takes the open book by a controller and by a bare hand.
 *
 * @param {Page} page
 * @param {[number, number, number]} head
 * @param {string} name The book's, for the photographs.
 * @param {() => Promise<boolean>} turnsOn Whether the turn that began ends at
 *   the next pages.
 */
async function carry(page, head, name, turnsOn) {
  /** @param {[number, number, number]} a @param {[number, number, number]} b */
  const apart = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
  /** In the frame the scene is laid out in. */
  const spine = () => whereIs(page, "book");
  /**
   * Put an emulated input somewhere, as it is turned.
   *
   * @param {"controllers" | "hands"} kind
   * @param {"left" | "right"} side
   * @param {[number, number, number]} at
   */
  const move = async (kind, side, at) => {
    await page.evaluate(
      ([kind, side, x, y, z]) => {
        const { position } = /** @type {any} */ (window).xrDevice[kind][side];
        Object.assign(position, { x, y, z });
      },
      /** @type {const} */ ([kind, side, ...at.map((v, i) => v + head[i])]),
    );
    await frames(page, 4);
  };

  console.log("\n== the book in a hand");
  const first = await spine();
  await aimAt(page, head, await whereIs(page, "book", [0.1, 0]));
  await hold(page, "squeeze", 1);
  // It is a quarter of a second on its way.
  await page.waitForTimeout(600);
  await frames(page, 4);
  const grip = /** @type {[number, number, number]} */ ([0.05, -0.2, -0.05]);
  const held = await spine();
  check(
    apart(held, grip) < 0.25 && apart(held, grip) < apart(first, grip) - 0.15,
    `a squeeze brings it to the controller: ${apart(held, grip).toFixed(2)} m from it`,
  );

  await move("controllers", "right", [0.05, -0.1, -0.35]);
  const carried = await spine();
  const way = /** @type {[number, number, number]} */ ([held[0], held[1] + 0.1, held[2] - 0.3]);
  check(apart(carried, way) < 0.002, "and it goes where the controller goes");
  await shoot(page, `${name}-held`);

  const strip = await whereIs(page, "book-right-strip");
  await page.evaluate(
    ([x, y, z]) => {
      // Straight down on it.
      const { position, quaternion } = /** @type {any} */ (window).xrDevice.controllers.left;
      Object.assign(position, { x, y, z });
      Object.assign(quaternion, { x: -Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 });
    },
    /** @type {const} */ ([strip[0] + head[0], strip[1] + head[1] + 0.3, strip[2] + head[2]]),
  );
  await frames(page, 4);
  for (const value of [1, 0]) {
    await page.evaluate((value) => {
      /** @type {any} */ (window).xrDevice.controllers.left.updateButtonValue("trigger", value);
    }, value);
    await frames(page, 4);
  }
  check(await turnsOn(), "the other controller turns a page meanwhile");

  await hold(page, "squeeze", 0);
  const left = await spine();
  await move("controllers", "right", [0.3, -0.3, 0]);
  check(apart(await spine(), left) < 0.002, "let go, it stays where it is");

  /** @param {"open" | "fist"} pose */
  const shape = async (pose) => {
    await page.evaluate((pose) => {
      const device = /** @type {any} */ (window).xrDevice;
      device.primaryInputMode = "hand";
      device.hands.right.poseId = pose;
    }, pose);
    await frames(page, 6);
  };
  await shape("open");
  await move("hands", "right", left);
  check(apart(await spine(), left) < 0.002, "an open hand at the book leaves it there");
  await shape("fist");
  const inFist = await spine();
  await move("hands", "right", [left[0] - 0.1, left[1] + 0.05, left[2]]);
  const moved = await spine();
  const along = /** @type {[number, number, number]} */ ([
    inFist[0] - 0.1,
    inFist[1] + 0.05,
    inFist[2],
  ]);
  check(
    apart(inFist, left) < 0.03 && apart(moved, along) < 0.002,
    `closed on it, the bare hand carries it (${apart(moved, along).toFixed(3)} m off)`,
  );
  await shoot(page, `${name}-in-hand`);
  await shape("open");
  const put = await spine();
  await move("hands", "right", [0.3, -0.3, 0]);
  check(apart(await spine(), put) < 0.002, "and puts it down as it opens");
}

/** @param {import("playwright-core").Browser} browser @param {string} url */
async function readGenesis(browser, url) {
  const { page, complaints } = await open(browser, `${url}genesis/?emulator=bare`);

  console.log("\n== a long text on the page");
  await page.waitForSelector("#ARButton, #VRButton", { timeout: TIMEOUT });
  const cut = await page.evaluate(async () => {
    /** @param {Iterable<Element>} blocks */
    const wordsIn = (blocks) =>
      [...blocks].flatMap((block) => block.textContent?.match(/\S+/g) ?? []).join(" ");
    const html = await (await fetch(location.pathname)).text();
    const written = new DOMParser().parseFromString(html, "text/html");
    const sheets = [...document.querySelectorAll(".page > .text")];
    // Put the text back as it was before it was cut, to lay it out again.
    const text = document.importNode(/** @type {Element} */ (written.querySelector("#text")), true);
    document.querySelector("#book")?.prepend(text);
    /** @param {Element} block */
    const layoutOf = (block) => {
      const { lineHeight, textIndent } = getComputedStyle(block);
      const lines = Math.round(block.getBoundingClientRect().height / parseFloat(lineHeight));
      return { lines, textIndent };
    };
    const measured = [...text.children].map(layoutOf);
    text.remove();
    /** @type {typeof measured} */
    const printed = [];
    for (const block of sheets.flatMap((sheet) => [...sheet.children])) {
      const layout = layoutOf(block);
      if (block.classList.contains("continued")) {
        printed[printed.length - 1].lines += layout.lines;
      } else {
        printed.push(layout);
      }
    }
    return {
      changed: measured.filter(
        ({ lines, textIndent }, i) =>
          printed[i]?.lines !== lines || printed[i].textIndent !== textIndent,
      ).length,
      count: sheets.length,
      isWhole:
        wordsIn(written.querySelectorAll("#text > p")) ===
        wordsIn(sheets.flatMap((sheet) => [...sheet.children])),
      tooLong: sheets
        .filter((sheet) => {
          const footer = /** @type {Element} */ (sheet.nextElementSibling);
          return sheet.getBoundingClientRect().bottom > footer.getBoundingClientRect().top;
        })
        .map((sheet) => sheet.nextElementSibling?.textContent)
        .join(" "),
      chapters: document.querySelectorAll('.text > [id^="chapter-"]').length,
    };
  });
  check(cut.count > 200 && cut.isWhole, `all of its words are on ${cut.count} pages, in order`);
  check(cut.tooLong === "", `and no page is too long (${cut.tooLong})`);
  check(cut.changed === 0, `each paragraph has the lines it was measured with (${cut.changed})`);
  check(cut.chapters === 50, `each chapter begins once (${cut.chapters})`);
  // The narrowest phone there is, which a page of the book is wider than.
  await page.setViewportSize({ width: 320, height: 640 });
  await page.reload({ waitUntil: "load" });
  await page.waitForSelector("#ARButton, #VRButton", { state: "attached", timeout: TIMEOUT });
  const onPhone = await page.$$eval(".page > .text", (sheets) => sheets.length);
  check(onPhone === cut.count, `a phone 320px wide cuts it at the same places (${onPhone} pages)`);
  await page.setViewportSize({ width: 1100, height: 800 });

  console.log("\n== a long book in a session");
  await enter(page);
  const head = await headPosition(page);
  await page.evaluate(() =>
    document.querySelector("#book")?.addEventListener("bookturnend", (event) => {
      /** @type {any} */ (window).restsAt = /** @type {CustomEvent} */ (event).detail.opening;
    }),
  );
  /** Whether a turn ends with the book open at a page. @param {number} number */
  const turnsTo = async (number) => {
    const turned = await page
      .waitForFunction(
        (opening) => /** @type {any} */ (window).restsAt === opening,
        Math.floor(number / 2) + 1,
        { timeout: TIMEOUT / 4, polling: 100 },
      )
      .then(
        () => true,
        () => false,
      );
    await loaded(page);
    return turned;
  };
  await page.keyboard.press("ArrowRight");
  await turnsTo(1);
  await page.keyboard.press("ArrowRight");
  await turnsTo(3);
  await aimAt(page, head, await onPage(page, 3, 'a[href="#chapter-24"]'));
  await press(page, "trigger");
  const number = await page.$eval("#chapter-24", (start) => {
    const sheet = /** @type {Element} */ (start.closest("section"));
    return [...(sheet.parentElement?.children ?? [])].indexOf(sheet);
  });
  check(await turnsTo(number), `a link turns to chapter 24, on page ${number}`);
  await shoot(page, "genesis-chapter-24");
  await aimAt(page, head, await whereIs(page, "book-right-strip"));
  await press(page, "trigger");
  check(await turnsTo(number + 2), `and a press on the edge turns on to page ${number + 2}`);
  await shoot(page, "genesis-next");
  await carry(page, head, "genesis", () => turnsTo(number + 4));

  checkComplaints(complaints);
  await page.close();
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
    await readAtlas(browser, url);
    await readStory(browser, url);
    await readGenesis(browser, url);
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
