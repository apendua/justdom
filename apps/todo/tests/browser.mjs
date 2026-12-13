/**
 * What the browser checks in this folder share: the dev server, the
 * Chromium they drive, and a wait for frames.
 */
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

/** The app's own folder. */
export const HERE = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const { chromium } = await import(
  resolve(HERE, "../showcase/node_modules/playwright-core/index.mjs")
);

/**
 * Serve the app with vite on a free port.
 *
 * @returns {Promise<{ url: string, close: () => Promise<void> }>}
 */
export async function serve() {
  const server = await createServer({
    root: HERE,
    configFile: join(HERE, "vite.config.mts"),
    logLevel: "warn",
    server: { port: 0, strictPort: false },
  });
  await server.listen();
  const url = server.resolvedUrls?.local?.[0];
  if (!url) throw new Error("no vite url");
  return { url, close: () => server.close() };
}

/**
 * Launch Chromium with WebGL under SwiftShader. `CHROMIUM=<path>` points it
 * at one installed somewhere other than the default.
 */
export function launch() {
  return chromium.launch({
    executablePath: process.env.CHROMIUM ?? "/opt/pw-browsers/chromium-1243/chrome-linux64/chrome",
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
}

/**
 * Wait for the page to draw `count` frames.
 *
 * @param {import("playwright-core").Page} page
 * @param {number} count
 */
export async function frames(page, count) {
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
