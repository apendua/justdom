/**
 * What allocates while the desk idles in a session: V8's sampling heap
 * profiler with collected objects kept, so the result is churn, not what is
 * retained.  SECONDS=20 LOOK=beige node bench/_alloc.browser.mjs
 */
import { writeFileSync } from "node:fs";
import { APPS } from "./emulatorApps.mjs";
const SECONDS = Number(process.env.SECONDS ?? 20);
await APPS.desk(
  async (page, base, label) => {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("HeapProfiler.enable");
    await page.waitForTimeout(5000);
    const frames0 = await page.evaluate(
      () =>
        new Promise((r) => {
          let n = 0;
          const t0 = performance.now();
          const f = () => {
            n++;
            if (performance.now() - t0 < 3000) requestAnimationFrame(f);
            else r(n / 3);
          };
          requestAnimationFrame(f);
        }),
    );
    await cdp.send("HeapProfiler.startSampling", {
      samplingInterval: 4096,
      includeObjectsCollectedByMajorGC: true,
      includeObjectsCollectedByMinorGC: true,
    });
    await page.waitForTimeout(SECONDS * 1000);
    const { profile } = await cdp.send("HeapProfiler.stopSampling");
    writeFileSync(process.env.OUT ?? "alloc.heapprofile", JSON.stringify(profile));
    const byFn = new Map(),
      byFile = new Map(),
      byIncl = new Map();
    let total = 0;
    const short = (u) =>
      u
        .replace(/^.*\/packages\//, "")
        .replace(/^.*\/node_modules\//, "nm/")
        .replace(/\?.*$/, "");
    (function walk(n, stack) {
      const c = n.callFrame;
      const u = short(c.url);
      const key = `${c.functionName || "(anon)"} ${u}:${c.lineNumber + 1}`;
      const here = stack.includes(key) ? stack : [...stack, key];
      if (n.selfSize) {
        total += n.selfSize;
        byFn.set(key, (byFn.get(key) || 0) + n.selfSize);
        const f = u || c.functionName;
        byFile.set(f, (byFile.get(f) || 0) + n.selfSize);
        for (const k of here) byIncl.set(k, (byIncl.get(k) || 0) + n.selfSize);
      }
      n.children?.forEach((ch) => walk(ch, here));
    })(profile.head, []);
    const show = (m, k) =>
      [...m]
        .sort((a, b) => b[1] - a[1])
        .slice(0, k)
        .forEach(([n, v]) =>
          console.log(
            `${((v / total) * 100).toFixed(1).padStart(5)}% ${(v / 1024 / SECONDS).toFixed(1).padStart(8)} kB/s  ${n}`,
          ),
        );
    console.log(
      `${label}: ${(total / 1048576 / SECONDS).toFixed(2)} MB/s over ${SECONDS}s at ${frames0.toFixed(1)} fps -> ${(total / 1024 / SECONDS / frames0).toFixed(1)} kB a frame`,
    );
    console.log("-- by file (self)");
    show(byFile, 25);
    console.log("-- by function (self)");
    show(byFn, 45);
    console.log("-- inclusive");
    show(byIncl, 45);
  },
  { look: process.env.LOOK ?? "beige" },
);
process.exit(0);
