#!/usr/bin/env node
// A7.5-thin headless flow runner. Loads the TypeScript flow module through
// Vite's SSR loader (no build step) and prints its JSON report to stdout.
// Usage: node engine/scripts/run-flow.mjs <cityDir>

import path from "node:path";
import { createServer } from "vite";

const [cityDir] = process.argv.slice(2);
if (!cityDir) {
  console.error("usage: run-flow.mjs <cityDir>");
  process.exit(2);
}
const engineDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const server = await createServer({
  root: engineDir,
  server: { middlewareMode: true },
  appType: "custom",
  logLevel: "error",
});
try {
  const mod = await server.ssrLoadModule("/src/qa/flow.ts");
  const report = await mod.runCityFlow(path.resolve(cityDir));
  process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  process.exitCode = report.pass ? 0 : 1;
} catch (err) {
  console.error("flow runner error:", err instanceof Error ? err.stack ?? err.message : err);
  process.exitCode = 2;
} finally {
  await server.close();
}
