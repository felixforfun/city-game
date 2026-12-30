import { chromium } from "../../../../engine/node_modules/playwright-core/index.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Requires a Vite dev server reachable by a Chrome/Chromium sidecar with CDP.
// Env: CITY (lindau), APP_URL, CDP_URL, CAPTURE_DIR (default /tmp/opencode/shots).
// The sidecar IP changes between environments; override CDP_URL when needed.
const here = path.dirname(fileURLToPath(import.meta.url));
const CITY = process.env.CITY ?? "lindau";
const APP_URL = process.env.APP_URL ?? "http://172.19.0.29:5173";
const CDP_URL = process.env.CDP_URL ?? "http://172.19.0.10:9222";
const SHOTS = process.env.CAPTURE_DIR ?? "/tmp/opencode/shots";

const [, , set, only = ""] = process.argv;
if (!set) { console.error("usage: capture.mjs <set> [onlyId]"); process.exit(2); }
const outDir = path.join(SHOTS, set);
fs.mkdirSync(outDir, { recursive: true });
const shots = JSON.parse(fs.readFileSync(path.join(here, "shots.json"), "utf8")).shots;
const list = only ? shots.filter((s) => s.id === only) : shots;

const browser = await chromium.connectOverCDP(CDP_URL);
const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
const page = await context.newPage();
page.on("pageerror", (e) => console.log("[pageerror]", String(e).slice(0, 300)));
const url = `${APP_URL}/?city=${CITY}&debug=1&seed=12345&time=day`;
await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
await page.waitForFunction(
  () => window.__game && window.__game.stats().chunks.visible > 0 && !document.getElementById("loading-overlay"),
  null, { timeout: 240000 },
);
await page.waitForTimeout(4000);
const stats = await page.evaluate(() => window.__game.stats());
console.log("loaded", JSON.stringify(stats.chunks), "fps", stats.fps);
// GLB models parse asynchronously and can lag the chunk build on a software-GL
// renderer; wait for the authored prop groups before framing (max 5 min).
if (set === "furniture") {
  const t0 = Date.now();
  await page.waitForFunction(
    () => {
      const need = [
        "props:awning", "props:planter", "props:display_rack",
        "props:advertising_column", "props:menu_case", "props:sandwich_board",
      ];
      const seen = new Set();
      window.__scene?.traverse((o) => {
        if (o.name?.startsWith("props:")) seen.add(o.name);
      });
      return need.every((n) => [...seen].some((s) => s === n || s.startsWith(n + ":")));
    },
    null, { timeout: 300000, polling: 1000 },
  );
  console.log("furniture props ready", Math.round((Date.now() - t0) / 1000) + "s");
}
// Freeze the follow camera (shot-mode equivalent through the debug API; the
// engine's own ?shot= mode leaves shotActive false while waiting and is
// overwritten by the player camera, so we pin it ourselves).
await page.evaluate(() => {
  window.__followCam.update = () => {};
  if (!document.getElementById("qa-hide-ui")) {
    const st = document.createElement("style");
    st.id = "qa-hide-ui";
    st.textContent = "body > :not(#app){display:none!important}";
    document.head.appendChild(st);
  }
  window.__playerAvatar?.setVisible(false);
});
const client = await context.newCDPSession(page);
for (const shot of list) {
  const t0 = Date.now();
  await page.evaluate((s) => {
    const cam = window.__cam;
    cam.position.set(...s.pos);
    cam.fov = s.fov ?? 68;
    cam.updateProjectionMatrix();
    cam.lookAt(...s.target);
    cam.updateMatrixWorld(true);
  }, shot);
  await page.waitForTimeout(900);
  const r = await client.send("Page.captureScreenshot", { format: "png" });
  const file = `${outDir}/${shot.id}.png`;
  fs.writeFileSync(file, Buffer.from(r.data, "base64"));
  console.log(`ok ${shot.id} ${Date.now() - t0}ms -> ${file}`);
}
await context.close();
await browser.close();
