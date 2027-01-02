import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  dossierBundles,
  OPENING_TREE,
} from "../scripts/vite-dossier-critical-preloads";

const form = "components/onboarding/anti-tabula-rasa.tsx";

test("preloads what the dossier renders with, and not its click handlers or other routes", () => {
  expect(
    dossierBundles({
      symbols: {
        render: { origin: form, ctxName: "component$" },
        open: { origin: form, ctxName: "useVisibleTask$" },
        click: { origin: form, ctxName: "onClick$" },
        other: { origin: "routes/editor/index.tsx", ctxName: "component$" },
      },
      mapping: {
        render: "render.js",
        open: "open.js",
        click: "click.js",
        other: "other.js",
      },
      bundles: {
        "render.js": { imports: ["shared.js"] },
        "shared.js": { imports: ["render.js"] },
        "open.js": { imports: ["shared.js"] },
      },
    }),
  ).toEqual(["open.js", "render.js", "shared.js"]);
});

/** Large, and of no use until the writer asks for what they do. */
const ON_USE = [
  "src/utils/ai-client.ts",
  "src/utils/exchange.ts",
  "src/utils/bibliography.ts",
];

test("nothing the dossier opens with imports the heavy tools, however far down", async () => {
  const root = join(import.meta.dir, "..");
  const scan = new Bun.Transpiler({ loader: "tsx" });
  const from = new Map<string, string | null>();
  const queue = [...OPENING_TREE]
    .filter((path) => /^(components|routes\/dossier)\//.test(path))
    .map((path) => `src/${path}`);
  for (const path of queue) from.set(path, null);
  for (const path of queue) {
    for (const entry of scan.scanImports(
      await Bun.file(join(root, path)).text(),
    )) {
      if (entry.kind !== "import-statement" || !entry.path.startsWith("."))
        continue;
      const base = join(dirname(path), entry.path);
      const next = [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find(
        (file) => existsSync(join(root, file)),
      );
      if (!next || from.has(next)) continue;
      from.set(next, path);
      queue.push(next);
    }
  }
  const trail = (path: string): string => {
    const parent = from.get(path);
    return parent ? `${trail(parent)} > ${path}` : path;
  };
  expect(from.size).toBeGreaterThan(OPENING_TREE.size);
  expect(ON_USE.filter((path) => from.has(path)).map(trail)).toEqual([]);
});
