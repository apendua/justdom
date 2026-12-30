import { join, dirname } from "node:path";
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
  press,
  launch,
  observeThree,
} from "justdom-xr/driver";
const HERE = join(dirname(fileURLToPath(import.meta.url)), "..");
const SHOTS = process.env.SHOTS ?? "/tmp/shots";
mkdirSync(SHOTS, { recursive: true });
/** Where the pages the checks go to lie, by how many sides are printed. */
const single = process.env.SIDES === "single";
const AT = single ? { button: 5, nile: 4, late: 15 } : { button: 3, nile: 3, late: 8 };
const server = await createServer({
  root: HERE,
  configFile: join(HERE, "vite.config.mts"),
  logLevel: "warn",
  server: { port: 0 },
});
await server.listen();
const browser = await launch();
const t0 = Date.now();
const say = (m) => console.log(((Date.now() - t0) / 1000).toFixed(1), m);
const page = await browser.newPage({ viewport: { width: 1100, height: 800 } });
page.on("pageerror", (e) => console.log("[pageerror]", e.stack));
page.on(
  "console",
  (m) =>
    ["error", "warning"].includes(m.type()) && console.log("[console]", m.text().slice(0, 600)),
);
await observeThree(page);
await page.goto(
  server.resolvedUrls.local[0] +
    (process.env.PAGE ?? "") +
    "?emulator=bare&sides=" +
    (process.env.SIDES ?? "double"),
  { waitUntil: "load" },
);
await page.waitForSelector("#ARButton, #VRButton", { timeout: 60000 });
await page.click("#ARButton, #VRButton");
say("entered");
const loaded = () =>
  page.waitForFunction(
    () =>
      document.querySelector("[data-xr-portal]") && !document.querySelector("[data-xr-loading]"),
    undefined,
    { timeout: 60000, polling: 200 },
  );
await loaded();
await frames(page, 5);
say("loaded");
const shot = async (n) => {
  await page.screenshot({ path: join(SHOTS, n + ".png") });
  say(n);
};

// Lean the head in over the book; the camera is IWER's.
const head = await headPosition(page);
const lookFrom = (x, y, z, pitch, yaw) =>
  page.evaluate(
    ([x, y, z, p, w]) => {
      const d = window.xrDevice;
      d.position.x = x;
      d.position.y = y;
      d.position.z = z;
      const q = d.quaternion,
        a = Math.cos(w / 2),
        b = Math.sin(w / 2),
        c = Math.cos(p / 2),
        e = Math.sin(p / 2);
      q.x = a * e;
      q.y = b * c;
      q.z = -b * e;
      q.w = a * c;
    },
    [head[0] + x, head[1] + y, head[2] + z, pitch, yaw],
  );
await lookFrom(0, 0.1, -0.2, -0.75, 0);
await frames(page, 30);
// An opaque sheet between the page and the canvas, so that only the scene shows.
await page.evaluate(() => {
  const c = [...document.querySelectorAll("canvas")].find(
    (e) => e.getBoundingClientRect().width > 600,
  );
  let at = c;
  while (at.parentElement !== document.body) at = at.parentElement;
  const d = document.createElement("div");
  d.style.cssText =
    "position:fixed;inset:0;background:linear-gradient(#4a5568,#2d3340);z-index:" +
    getComputedStyle(at).zIndex;
  at.before(d);
});
const pinned = async (n, t) => {
  await page.evaluate((v) => window.bookPin(v), t);
  await page.waitForTimeout(700);
  await loaded();
  await frames(page, 6);
  await shot(n);
};
const only = process.env.ONLY ?? "pin,look,act,cost";
if (only.includes("pin"))
  for (const [i, t] of (
    process.env.PINS?.split(",").map(Number) ?? [
      0, 0.5, 1.02, 1.25, 1.5, 1.75, 1.98, 2, 3.4, 7.5, 21.5, 22,
    ]
  ).entries())
    await pinned("a" + String(i).padStart(2, "0") + "-t" + t, t);
if (only.includes("film")) {
  const ease = (u) => (u < 0.5 ? 2 * u * u : 1 - 2 * (1 - u) ** 2);
  let n = 0;
  for (let leaf = 0; leaf < 4; leaf += 1) {
    await page.evaluate((v) => window.bookPin(v), leaf + 0.001);
    await page.waitForTimeout(900);
    await loaded();
    for (let k = 0; k <= 14; k += 1) {
      await page.evaluate((v) => window.bookPin(v), leaf + ease(k / 14));
      await frames(page, 4);
      await page.screenshot({ path: join(SHOTS, "f" + String(n++).padStart(3, "0") + ".png") });
    }
  }
}
if (only.includes("look"))
  for (const [i, v] of [
    [-0.35, 0, -0.35, -0.4, -1],
    [0.35, 0, -0.35, -0.4, 1],
    [0, 0.35, -0.45, -1.4, 0],
    [0, -0.05, -0.2, -0.3, 0],
    [0.12, 0, -0.38, -0.8, 0],
    [0, 0.1, -0.7, -1.2, 3.14],
  ].entries()) {
    await lookFrom(...v);
    await pinned("b" + i, 2.45);
  }
await lookFrom(0, 0.1, -0.2, -0.75, 0);
if (only.includes("act")) {
  await page.evaluate(() => window.bookPin(1));
  await page.waitForTimeout(800);
  await loaded();
  await frames(page, 5);
  const on = (name) =>
    page.evaluate((n) => {
      let f;
      for (const s of window.threeScenes) f ??= s.getObjectByName(n);
      f.updateWorldMatrix(true, false);
      const m = f.matrixWorld.elements;
      return [m[12], m[13], m[14]];
    }, name);
  const local = async (name) => await on(name);
  const open = () => page.evaluate(() => window.bookOpening.get());
  await aimAt(page, head, await local("book-next"));
  await press(page, "trigger");
  await page.waitForTimeout(300);
  await shot("c0-turning");
  await page.waitForTimeout(1500);
  check((await open()) === 2, "a press on the edge turns one leaf, at " + (await open()));
  // pull a leaf back part way, then let go
  const next = await local("book-next"),
    prev = await local("book-previous");
  await aimAt(page, head, next);
  await hold(page, "trigger", 1);
  const mid = next.map((v, i) => v * 0.45 + prev[i] * 0.55);
  mid[1] += 0.1;
  for (const k of [0.25, 0.5, 1]) {
    await aimAt(
      page,
      head,
      next.map((v, i) => v + (mid[i] - v) * k),
    );
    await frames(page, 12);
  }
  await shot("c1-held");
  await aimAt(
    page,
    head,
    next.map((v, i) => v + (prev[i] - v) * 0.2),
  );
  await frames(page, 15);
  await hold(page, "trigger", 0);
  await page.waitForTimeout(1500);
  check((await open()) === 2, "a leaf let go near its start falls back, at " + (await open()));
  await page.evaluate((v) => window.bookOpening.set(v), AT.button);
  await page.waitForTimeout(2200);
  await loaded();
  await frames(page, 5);
  // Where the middle of an element of the right-hand page lies in the scene.
  const pointOn = (selector) =>
    page.evaluate((sel) => {
      let next;
      for (const scene of window.threeScenes) next ??= scene.getObjectByName("book-next");
      const element = document.querySelector(sel),
        z = element.closest("#atlas > *").getBoundingClientRect(),
        e = element.getBoundingClientRect();
      const width = next.position.x / 0.94,
        unit = width / z.width,
        book = next.parent;
      book.updateWorldMatrix(true, false);
      const v = book.localToWorld(
        next.position
          .clone()
          .set(
            width / 2 + (e.left + e.width / 2 - z.left - z.width / 2) * unit,
            -(e.top + e.height / 2 - z.top - z.height / 2) * unit,
            next.position.z - 0.004,
          ),
      );
      return [v.x, v.y, v.z];
    }, selector);
  await shot("c2-opening3");
  await aimAt(page, head, await pointOn("#count"));
  await press(page, "trigger");
  await frames(page, 5);
  check(
    (await page.textContent("#count")) === "Pressed 1 times",
    "a button on a page is pressed: " + (await page.textContent("#count")),
  );
  await page.evaluate(() => window.bookOpening.set(1));
  await page.waitForTimeout(2500);
  await loaded();
  await frames(page, 5);
  await aimAt(page, head, await pointOn('a[href="#nile"]'));
  await press(page, "trigger");
  await page.waitForTimeout(2500);
  check(
    (await open()) === AT.nile,
    "a link pressed on a page turns to its page, at " + (await open()),
  );
  await page.evaluate((v) => window.bookOpening.set(v), AT.late);
  await page.waitForTimeout(4000);
  await loaded();
  await frames(page, 5);
  await shot("c3-jump-late-pages");
  check(
    await page.evaluate(() => !!document.querySelector('[data-book-page="15"][data-xr-portal]')),
    "pages loaded on demand are shown",
  );
}
if (only.includes("cost"))
  for (const t of [2, 2.5]) {
    await page.evaluate((v) => window.bookPin(v), t);
    await page.waitForTimeout(1500);
    await frames(page, 20);
    console.log(
      t,
      JSON.stringify(
        await page.evaluate(() => {
          const r = window.threeRenderers.at(-1);
          return r.info.render;
        }),
      ),
    );
  }
await closeAll(browser, server);
finish();
