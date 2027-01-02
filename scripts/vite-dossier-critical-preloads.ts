import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Plugin } from "vite";
import type { Manifest } from "./vite-editor-critical-preloads.js";

/**
 * `virtual:dossier-critical-preloads` is the client bundles the two dossier
 * routes need to render, as /build/ URLs for `<link rel="modulepreload">`.
 *
 * The form mounts only after the saved brief is read, and Qwik finds each
 * component's bundle as it renders, one level at a time. Listing them in the
 * page lets the browser fetch them all while Qwik resumes.
 *
 * Computed in the SSR build from the client build's q-manifest.json (the
 * client build always runs first). Empty in dev and in the client build.
 */
const ID = "virtual:dossier-critical-preloads";
const RESOLVED = `\0${ID}`;

/** Segment kinds that run while the dossier opens, not on a later click. */
const OPENING_KINDS = new Set([
  "component$",
  "useStyles$",
  "useStylesScoped$",
  "useTask$",
  "useVisibleTask$",
  "useComputed$",
]);

/** Everything on the folio when it opens, relative to src/. */
export const OPENING_TREE = new Set([
  "routes/dossier/create/index.tsx",
  "routes/dossier/refine/index.tsx",
  "components/onboarding/anti-tabula-rasa.tsx",
  "components/onboarding/conversational-interview.tsx",
  "components/onboarding/dossier-attachments-editor.tsx",
  "components/onboarding/dossier-folio-skeleton.tsx",
  "components/onboarding/dossier-top-bar.tsx",
  "components/onboarding/probe-input.tsx",
  "components/onboarding/use-brief-voice.ts",
  "components/onboarding/writing-format-input.tsx",
  "components/brief/answer-strength.tsx",
  "components/brief/dossier-preview.tsx",
  "components/brief/line-voice.tsx",
  "components/brief/room-thread.tsx",
  "components/brief/use-brief-strength.ts",
  "components/house/folio-binder.tsx",
  "components/ui/application-notice.tsx",
  "components/ui/chat-composer.tsx",
  "components/ui/icon.tsx",
  "components/ui/insert-material.tsx",
  "components/ui/speak-button.tsx",
  // The shell around it, which has to resume before the folio can change.
  "root.tsx",
  "i18n/provider.tsx",
  "utils/auth-context.tsx",
  "utils/convex-context.tsx",
  "components/ui/after-startup.tsx",
]);
/** The router's own components; manifest paths to it start with "../". */
const ROUTER = "node_modules/@qwik.dev/router/lib/";

export function dossierBundles(manifest: Manifest): string[] {
  const seen = new Set<string>();
  const visit = (bundle: string) => {
    if (seen.has(bundle)) return;
    seen.add(bundle);
    for (const dep of manifest.bundles[bundle]?.imports ?? []) visit(dep);
  };
  for (const [symbol, info] of Object.entries(manifest.symbols)) {
    const bundle = manifest.mapping[symbol];
    if (
      bundle &&
      (OPENING_TREE.has(info.origin) || info.origin.includes(ROUTER)) &&
      OPENING_KINDS.has(info.ctxName)
    )
      visit(bundle);
  }
  return [...seen].sort();
}

export function dossierCriticalPreloads(): Plugin {
  let root = process.cwd();
  return {
    name: "twyne-dossier-critical-preloads",
    configResolved(config) {
      root = config.root;
    },
    resolveId(id) {
      return id === ID ? RESOLVED : undefined;
    },
    load(id, options) {
      if (id !== RESOLVED) return;
      const path = join(root, "dist", "q-manifest.json");
      if (!options?.ssr || this.meta.watchMode || !existsSync(path))
        return "export default [];";
      const manifest = JSON.parse(readFileSync(path, "utf8")) as Manifest;
      return `export default ${JSON.stringify(
        dossierBundles(manifest).map((file) => `/build/${file}`),
      )};`;
    },
  };
}
