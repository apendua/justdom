/**
 * The mirror's model test, against Chromium's `getComputedStyle`.
 *
 *   node bench/mirrorModel.browser.mjs
 *
 * `src/elements/mirror.model.test.js` says what the test is: random pages
 * that change themselves, a mirror following each, and after every step
 * every reader of every node held against the browser. There the browser is
 * jsdom. Here the scenarios are drawn in Node, by the same generator, and
 * each is run in a page that loads `src` as it is, unbundled, so the answers
 * are Chromium's: a real cascade, with specificity, inheritance, `inherit`
 * and custom properties, and a `::before` whose style can be read.
 *
 * It runs the hand-written cases first (`src/test/mirrorModel/corpus.js`),
 * each with what is expected of it, then the random scenarios, and exits
 * with 1 if a case went other than expected or a random scenario left a
 * reader behind. It prints the scenario, shrunk, as JSON too, to put in the
 * corpus or to replay.
 *
 * It ends with what the run cost: how many readers the browser's answer
 * moved for, and how many times readers ran again. The second can never be
 * under the first, and how far over it is how much the mirror restyles for
 * nothing. With `MIRROR_SEED` set, the scenarios are the same from run to
 * run, so the two numbers before and after a change to the mirror say
 * whether it now restyles more, or less.
 *
 *   MIRROR_RUNS=300         how many random scenarios
 *   MIRROR_SEED, MIRROR_PATH  replay a failure, as it was printed
 *   MIRROR_FEATURES=has,cssom  turn on features of the generator
 *   MIRROR_ONLY=corpus|random     run one half
 *
 * Chromium is launched through `packages/xr/driver`, which finds the
 * browser at `/opt/pw-browsers/chromium-1194`, or at the path `CHROMIUM`
 * names. That package has to have been installed.
 */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { dirname, extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import * as fc from "fast-check";
import { closeAll, launch } from "../../xr/driver/index.mjs";
import { scenarios } from "../src/test/mirrorModel/arbitraries.js";
import { FOLLOWED, FOUND, NOT_FOLLOWED } from "../src/test/mirrorModel/corpus.js";
import { renderScenario } from "../src/test/mirrorModel/scenario.js";

const RUNS = Number(process.env.MIRROR_RUNS ?? 300);
const ONLY = process.env.MIRROR_ONLY;
const FEATURES = Object.fromEntries(
  (process.env.MIRROR_FEATURES ?? "")
    .split(",")
    .filter(Boolean)
    .map((name) => [name, true]),
);

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

const PAGE = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<script type="importmap">
  {
    "imports": {
      "justdom-signal": "/packages/signal/src/index.js",
      "three": "/packages/three/node_modules/three/build/three.module.js",
      "three/addons/": "/packages/three/node_modules/three/examples/jsm/"
    }
  }
</script>
<script type="module">
  import { OBSERVER_OPTIONS } from "/packages/three/src/elements/mirror/mutationRules.js";
  import { renderReport, runScenario } from "/packages/three/src/test/mirrorModel/run.js";

  window.runScenario = async (scenario) => {
    const report = await runScenario(scenario, { observe: OBSERVER_OPTIONS });
    return { ...report, text: renderReport(report) };
  };
  window.modelReady = true;
</script>
</head>
<body></body>
</html>`;

const TYPES = { ".js": "text/javascript", ".mjs": "text/javascript" };

const server = createServer(async (request, response) => {
  const path = new URL(request.url ?? "/", "http://localhost").pathname;
  if (path === "/") {
    response.writeHead(200, { "content-type": "text/html" });
    response.end(PAGE);
    return;
  }
  const file = resolve(REPO, `.${path}`);
  if (!file.startsWith(REPO + sep)) {
    response.writeHead(403).end();
    return;
  }
  try {
    const body = await readFile(file);
    response.writeHead(200, {
      "content-type": TYPES[/** @type {keyof TYPES} */ (extname(file))] ?? "text/plain",
    });
    response.end(body);
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise((done) => server.listen(0, "127.0.0.1", () => done(undefined)));
const { port } = /** @type {import("node:net").AddressInfo} */ (server.address());

const browser = await launch();
let failed = false;
try {
  const page = await browser.newPage();
  page.on("pageerror", (error) => console.error(error));
  await page.goto(`http://127.0.0.1:${port}/`);
  await page.waitForFunction(() => /** @type {any} */ (window).modelReady === true);

  const totals = { scenarios: 0, steps: 0, checks: 0, moved: 0, reruns: 0 };
  /** @param {unknown} scenario */
  const run = async (scenario) => {
    const report = await page.evaluate(
      (given) => /** @type {any} */ (window).runScenario(given),
      scenario,
    );
    totals.scenarios += 1;
    for (const key of /** @type {const} */ (["steps", "checks", "moved", "reruns"])) {
      totals[key] += report[key];
    }
    return report;
  };
  /** @param {{ mismatches: unknown[], errors: unknown[] }} report */
  const behind = (report) => report.mismatches.length > 0 || report.errors.length > 0;

  if (ONLY !== "random") {
    const kinds = /** @type {const} */ ([
      ["followed", FOLLOWED, false],
      ["not followed, by the reference", NOT_FOLLOWED, true],
      ["not followed, and wrong", FOUND, true],
    ]);
    for (const [kind, cases, expected] of kinds) {
      console.log(`\n${kind}`);
      for (const { name, scenario } of cases) {
        const report = await run(scenario);
        const vacuous = !expected && report.moved === 0;
        const ok = behind(report) === expected && report.errors.length === 0 && !vacuous;
        console.log(`  ${ok ? "ok  " : "FAIL"} ${name}`);
        if (!ok) {
          failed = true;
          console.log(
            [
              expected ? "every reader was current" : vacuous ? "no style moved" : report.text,
              renderScenario(scenario),
            ]
              .join("\n")
              .replace(/^/gm, "       "),
          );
        }
      }
    }
  }

  if (ONLY !== "corpus") {
    const started = Date.now();
    const outcome = await fc.check(
      fc.asyncProperty(scenarios(FEATURES), async (scenario) => {
        const report = await run(scenario);
        if (behind(report)) {
          throw new Error(report.text);
        }
      }),
      {
        numRuns: RUNS,
        ...(process.env.MIRROR_SEED
          ? {
              seed: Number(process.env.MIRROR_SEED),
              ...(process.env.MIRROR_PATH ? { path: process.env.MIRROR_PATH } : {}),
            }
          : {}),
      },
    );
    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    if (outcome.failed) {
      failed = true;
      const [scenario] = /** @type {[import("../src/test/mirrorModel/scenario.js").Scenario]} */ (
        outcome.counterexample
      );
      console.log(
        `\nrandom: a reader was left behind, after ${outcome.numRuns} scenarios and ` +
          `${outcome.numShrinks} shrinks (${seconds} s)`,
      );
      console.log(`  MIRROR_SEED=${outcome.seed} MIRROR_PATH=${outcome.counterexamplePath}\n`);
      console.log(String(/** @type {any} */ (outcome).errorInstance?.message ?? outcome.failures));
      console.log(`in\n${renderScenario(scenario)}\n`);
      console.log(JSON.stringify(scenario));
    } else {
      console.log(
        `\nrandom: ${outcome.numRuns} scenarios, every reader current after every step ` +
          `(seed ${outcome.seed}, ${seconds} s)`,
      );
    }
  }

  console.log(
    `\n${totals.scenarios} scenarios, ${totals.steps} steps, ${totals.checks} readers checked`,
  );
  console.log(`  the browser's answer moved for  ${totals.moved}`);
  console.log(`  readers ran again               ${totals.reruns}`);
} finally {
  await closeAll(browser);
  server.close();
}
process.exitCode = failed ? 1 : 0;
