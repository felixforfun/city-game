import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { defineConfig, type Plugin } from "vitest/config";

// Serve the cities/ tree at /cities/ so the dev server can load
// build/manifest.json and chunk files directly from the repo.
function citiesMiddleware(): Plugin {
  const root = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../cities",
  );
  return {
    name: "serve-cities",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = String((req as { url?: string }).url ?? "");
        if (!url.startsWith("/cities/")) {
          next();
          return;
        }
        const rel = (url.split("?")[0] ?? "").slice("/cities/".length);
        const file = path.join(root, decodeURIComponent(rel));
        const stat = file.startsWith(root) && fs.existsSync(file)
          ? fs.statSync(file)
          : null;
        if (!stat || !stat.isFile()) {
          res.statusCode = 404;
          res.end("not found");
          return;
        }
        res.setHeader("Content-Length", stat.size);
        if (file.endsWith(".glb")) {
          res.setHeader("Content-Type", "model/gltf-binary");
        } else if (file.endsWith(".json")) {
          res.setHeader("Content-Type", "application/json");
        } else if (file.endsWith(".png")) {
          res.setHeader("Content-Type", "image/png");
        } else if (file.endsWith(".webp")) {
          res.setHeader("Content-Type", "image/webp");
        }
        fs.createReadStream(file).pipe(res);
      });
    },
  };
}

export default defineConfig({
  plugins: [citiesMiddleware()],
  test: {
    include: ["tests/**/*.test.ts"],
  },
});
