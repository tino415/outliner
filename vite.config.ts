import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { defineConfig, type Plugin } from "vite";

/**
 * Writes sw.js after the build, listing every built file and versioned by a
 * hash of their contents, so any change at all, index.html and public files
 * included, installs a new service worker.
 */
function serviceWorker(): Plugin {
  return {
    name: "outliner-service-worker",
    apply: "build",
    writeBundle(options) {
      const dir = options.dir!;
      const files = filesUnder(dir).filter((file) => file !== "sw.js").sort();
      const hash = createHash("sha256");
      for (const file of files) hash.update(file).update(readFileSync(join(dir, file)));
      const template = readFileSync("src/sw.template.js", "utf8");
      const mermaid = files.filter((file) => file.startsWith(MERMAID_DIR));
      const precache = [".", ...files.filter((file) => file !== "index.html" && !mermaid.includes(file))];
      writeFileSync(
        join(dir, "sw.js"),
        template
          .replace("__VERSION__", hash.digest("hex").slice(0, 12))
          .replace("__PRECACHE__", JSON.stringify(precache))
          .replace("__MERMAID_DIR__", MERMAID_DIR)
          .replace("__MERMAID_FILES__", JSON.stringify(mermaid))
          .replace("__MERMAID_VERSION__", mermaidVersion()),
      );
    },
  };
}

/** Mermaid, fetched on the first drawing, goes in a folder of its own that the service worker caches on first use (doc/adr/0117). */
const MERMAID_DIR = "assets/mermaid/";

function mermaidVersion(): string {
  return JSON.parse(readFileSync("node_modules/mermaid/package.json", "utf8")).version;
}

function isDependency(id: string): boolean {
  return id.includes("/node_modules/");
}

function filesUnder(dir: string, root = dir): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? filesUnder(join(dir, entry.name), root) : [relative(root, join(dir, entry.name))],
  );
}

export default defineConfig({
  base: "./",
  plugins: [serviceWorker()],
  define: { __BUILD_COMMIT__: JSON.stringify(process.env.BUILD_COMMIT ?? "dev") },
  build: {
    target: "es2022",
    sourcemap: false,
    rollupOptions: {
      output: {
        chunkFileNames: (chunk: { facadeModuleId: string | null; moduleIds: string[] }) => ([chunk.facadeModuleId ?? "", ...chunk.moduleIds].some(isDependency) ? `${MERMAID_DIR}[name]-[hash].js` : "assets/[name]-[hash].js"),
        assetFileNames: (asset: { originalFileNames: string[] }) => (asset.originalFileNames.some(isDependency) ? `${MERMAID_DIR}[name]-[hash][extname]` : "assets/[name]-[hash][extname]"),
      },
    },
  },
  test: { include: ["tests/**/*.test.ts"], environment: "node" },
} as never);
