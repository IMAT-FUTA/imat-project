/**
 * Copy MapLibre GL's v6 web-worker file into public/ so it is served at a
 * stable same-origin URL ("/maplibre-gl-worker.mjs").
 *
 * Why: MapLibre v6 resolves its worker from `import.meta.url` — it asks for
 * `./maplibre-gl-worker.mjs` next to the bundled chunk, i.e.
 * `/_next/static/chunks/maplibre-gl-worker.mjs`, which does not exist in a
 * Next.js build (the file is emitted to `/_next/static/media/` under a hash
 * instead). The worker then fails to load and the 3D map never renders.
 * Campus3DMap points `maplibre.config.WORKER_URL` at the copy this script
 * places in public/, so the served file always matches the installed
 * maplibre-gl version. Run automatically as the npm `prebuild` hook; a
 * committed copy also lives in public/ so the file is served even on
 * builders that invoke `next build` directly and skip npm lifecycle hooks.
 */
import { copyFileSync, existsSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const source = resolve(here, "..", "node_modules", "maplibre-gl", "dist", "maplibre-gl-worker.mjs");
const target = resolve(here, "..", "public", "maplibre-gl-worker.mjs");

if (!existsSync(source)) {
  console.error(`[copy-maplibre-worker] source not found: ${source}`);
  process.exit(1);
}

copyFileSync(source, target);

const size = statSync(target).size;
if (size === 0) {
  console.error("[copy-maplibre-worker] copied worker is empty, aborting");
  process.exit(1);
}

console.log(`[copy-maplibre-worker] ${source} -> ${target} (${size} bytes)`);
