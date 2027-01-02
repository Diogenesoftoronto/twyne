import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Plugin } from "vite";

/**
 * `virtual:editor-critical-preloads` — the client bundles the manuscript
 * editor needs to render, as /build/ URLs for `<link rel="modulepreload">`.
 *
 * The editor's render tree mounts only after the workspace is read, and
 * Qwik discovers each component's bundle as it renders, one level at a time.
 * Listing them in the page lets the browser fetch them while Qwik resumes.
 * The route places the links at the end of the loading shell, after the
 * stylesheets, so they never hold up first paint.
 *
 * `boot` is the chunk of manuscript-boot.ts, which builds the real editor as
 * soon as the draft sheet is up; `bootDeps` is its static closure, fetched
 * first so the editor's code does not queue behind the workspace's.
 *
 * Computed in the SSR build from the client build's q-manifest.json (the
 * client build always runs first). In dev and in the client build the list
 * is empty.
 */
const ID = "virtual:editor-critical-preloads";
const RESOLVED = `\0${ID}`;

/** Segment kinds that run when a component first renders. */
const RENDER_KINDS = new Set([
  "component$",
  "useStyles$",
  "useStylesScoped$",
  "useVisibleTask$",
  "useTask$",
]);

/** Components (relative to src/) rendered before the manuscript is editable. */
const RENDER_TREE = new Set([
  "components/editor/twyne-editor.tsx",
  "components/editor/typst-workspace.tsx",
  "components/editor/manuscript-panel.tsx",
  "components/editor/manuscript-opening.tsx",
  "components/ui/application-notice.tsx",
  "components/ui/icon.tsx",
]);
/** The route contributes its render only; Qwik requests its tasks itself. */
const ROUTE = "routes/editor/index.tsx";

export type Manifest = {
  symbols: Record<string, { origin: string; ctxName: string }>;
  mapping: Record<string, string>;
  bundles: Record<string, { imports?: string[] }>;
};

export function criticalBundles(manifest: Manifest): string[] {
  const seen = new Set<string>();
  const visit = (bundle: string) => {
    if (seen.has(bundle)) return;
    seen.add(bundle);
    for (const dep of manifest.bundles[bundle]?.imports ?? []) visit(dep);
  };
  for (const [symbol, info] of Object.entries(manifest.symbols)) {
    const bundle = manifest.mapping[symbol];
    if (!bundle) continue;
    if (
      (RENDER_TREE.has(info.origin) && RENDER_KINDS.has(info.ctxName)) ||
      (info.origin === ROUTE && info.ctxName === "component$")
    )
      visit(bundle);
  }
  return [...seen].sort();
}

const BOOT_SOURCE = "src/components/editor/manuscript-boot.ts";

/** The chunk built from manuscript-boot.ts (an emitted client entry). */
export function bootBundle(
  manifest: Manifest & {
    bundles: Record<string, { origins?: string[] }>;
  },
): string | null {
  for (const [file, bundle] of Object.entries(manifest.bundles))
    if (bundle.origins?.includes(BOOT_SOURCE)) return file;
  return null;
}

export function editorCriticalPreloads(): Plugin {
  let root = process.cwd();
  let ssr = false;
  return {
    name: "twyne-editor-critical-preloads",
    configResolved(config) {
      root = config.root;
      ssr = !!config.build.ssr;
    },
    buildStart() {
      // Nothing imports the boot module; the draft sheet loads it by URL.
      if (!ssr && this.meta.watchMode !== true)
        this.emitFile({ type: "chunk", id: join(root, BOOT_SOURCE) });
    },
    resolveId(id) {
      return id === ID ? RESOLVED : undefined;
    },
    load(id, options) {
      if (id !== RESOLVED) return;
      const manifestPath = join(root, "dist", "q-manifest.json");
      if (!options?.ssr || !existsSync(manifestPath))
        return 'export default [];\nexport const boot = "";\nexport const bootDeps = [];';
      const manifest = JSON.parse(
        readFileSync(manifestPath, "utf8"),
      ) as Manifest;
      const hrefs = criticalBundles(manifest).map((file) => `/build/${file}`);
      const boot = bootBundle(manifest);
      const bootDeps: string[] = [];
      const seen = new Set<string>();
      const visit = (bundle: string) => {
        if (seen.has(bundle)) return;
        seen.add(bundle);
        bootDeps.push(`/build/${bundle}`);
        for (const dep of manifest.bundles[bundle]?.imports ?? []) visit(dep);
      };
      if (boot) visit(boot);
      return [
        `export default ${JSON.stringify(hrefs)};`,
        `export const boot = ${JSON.stringify(boot ? `/build/${boot}` : "")};`,
        `export const bootDeps = ${JSON.stringify(bootDeps)};`,
      ].join("\n");
    },
  };
}
