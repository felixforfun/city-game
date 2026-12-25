#!/usr/bin/env node
// A7.3-thin headless probe runner. Loads the TypeScript probe module through
// Vite's SSR loader (no build step) and prints its JSON report to stdout.
// Usage: node engine/scripts/run-probe.mjs <cityDir> <x0,z0,x1,z1> [count] [seed]

import path from "node:path";
import { createServer } from "vite";

const [cityDir, boundsArg, countArg, seedArg] = process.argv.slice(2);
if (!cityDir || !boundsArg) {
  console.error("usage: run-probe.mjs <cityDir> <minX,minZ,maxX,maxZ> [count] [seed]");
  process.exit(2);
}
const parts = boundsArg.split(",").map(Number);
if (parts.length !== 4 || parts.some((v) => !Number.isFinite(v))) {
  console.error("run-probe: bounds must be minX,minZ,maxX,maxZ");
  process.exit(2);
}
const [minX, minZ, maxX, maxZ] = parts;
const engineDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const server = await createServer({
  root: engineDir,
  server: { middlewareMode: true },
  appType: "custom",
  logLevel: "error",
});
try {
  const mod = await server.ssrLoadModule("/src/qa/probe.ts");
  const report = await mod.runBuildProbes(
    path.resolve(cityDir),
    { minX, minZ, maxX, maxZ },
    {
      count: countArg ? Number(countArg) : 200,
      seed: seedArg ? Number(seedArg) : 20261225,
    },
  );
  process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  process.exitCode = report.pass ? 0 : 1;
} finally {
  await server.close();
}
