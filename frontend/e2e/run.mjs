// TraceLab browser end-to-end suite.
//
//   npm run e2e                     # all suites against http://127.0.0.1:3000 (+ API :8000)
//   npm run e2e -- views polish     # only some suites
//
// Needs a running UI and API (Docker sandbox recommended) and a local Chrome
// or Edge (auto-detected; override with CHROME_PATH). Environment:
//   TRACELAB_UI_URL, TRACELAB_API_URL, CHROME_PATH
// Screenshots land in e2e/out/ (git-ignored). Exit code 1 on any failure.
import puppeteer from "puppeteer-core";

import { config } from "./lib.mjs";

const ALL = ["flow", "sync", "layout", "renderers", "views", "polish", "v2"];
const wanted = process.argv.slice(2).filter((a) => !a.startsWith("-"));
const suites = wanted.length ? wanted : ALL;
for (const s of suites) if (!ALL.includes(s)) throw new Error(`unknown suite "${s}" (have: ${ALL.join(", ")})`);

if (!config.chrome) {
  console.error("No Chrome/Edge found. Set CHROME_PATH to a Chromium-based browser.");
  process.exit(2);
}
for (const [name, url] of [["UI", config.ui], ["API", `${config.api}/api/health`]]) {
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error(String(r.status));
  } catch (e) {
    console.error(`${name} not reachable at ${url} (${e.message}). Start it first.`);
    process.exit(2);
  }
}

console.log(`TraceLab e2e: UI ${config.ui}, API ${config.api}`);
const all = [];
const started = Date.now();
{
  for (const name of suites) {
    console.log(`\n▸ ${name}`);
    const mod = await import(`./suites/${name}.mjs`);
    // a fresh browser per suite: one browser crash can't take the remaining suites down
    const browser = await puppeteer.launch({ executablePath: config.chrome, headless: true });
    try {
      const { results, problems } = await mod.default(browser);
      all.push(...results);
      if (problems.length) {
        all.push({ suite: name, label: "no page/console errors", ok: false, detail: problems.join(" | ") });
        console.log(`  FAIL  no page/console errors — ${problems.join(" | ")}`);
      } else {
        all.push({ suite: name, label: "no page/console errors", ok: true });
        console.log("  PASS  no page/console errors");
      }
    } catch (e) {
      all.push({ suite: name, label: "suite crashed", ok: false, detail: e.stack ?? String(e) });
      console.log(`  FAIL  suite crashed — ${e.message}`);
    } finally {
      await browser.close().catch(() => {});
    }
  }
}

const failed = all.filter((r) => !r.ok);
console.log(`\n${all.length - failed.length}/${all.length} checks passed in ${Math.round((Date.now() - started) / 1000)} s`);
if (failed.length) {
  console.log("Failures:");
  for (const f of failed) console.log(`  [${f.suite}] ${f.label}${f.detail ? ` — ${String(f.detail).slice(0, 300)}` : ""}`);
}
console.log(`Screenshots: ${config.out}`);
process.exit(failed.length ? 1 : 0);
