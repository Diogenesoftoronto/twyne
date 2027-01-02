/**
 * This is the base config for vite.
 * When building, the adapter config is used which loads this file and extends it.
 */
import { popmelt } from "@popmelt.com/core/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, type UserConfig } from "vite";
import { qwikVite } from "@qwik.dev/core/optimizer";
import { qwikRouter } from "@qwik.dev/router/vite";
import { fileURLToPath } from "node:url";
import pkg from "./package.json" with { type: "json" };
import { installLiveVoiceRelay } from "./scripts/live-voice-relay.mjs";
import { editorCriticalPreloads } from "./scripts/vite-editor-critical-preloads.js";
import { dossierCriticalPreloads } from "./scripts/vite-dossier-critical-preloads.js";

type PkgDep = Record<string, string>;
const { dependencies = {}, devDependencies = {} } = pkg as any as {
  dependencies: PkgDep;
  devDependencies: PkgDep;
  [key: string]: unknown;
};
errorOnDuplicatesPkgDeps(devDependencies, dependencies);

/**
 * Note that Vite normally starts from `index.html`, but the Qwik Router plugin
 * starts from `src/entry.ssr.tsx` instead.
 */
export default defineConfig((): UserConfig => {
  return {
    ...(process.env.TWYNE_VISUAL_RUN === "1" ? { cacheDir: `/tmp/twyne-visual-vite-${process.env.TWYNE_DEV_PORT || "5187"}` } : {}),
    // The lazily loaded Typst compiler imports its WASM wrapper inside a worker.
    worker: { format: "es" },
    plugins: [editorCriticalPreloads(), dossierCriticalPreloads(), tailwindcss(), qwikRouter(), qwikVite({ entryStrategy: { type: "component" } }), popmelt(), {
      name: "twyne-live-voice",
      configureServer(server) {
        if (server.httpServer) installLiveVoiceRelay(server.httpServer, { origin: "" });
      },
    }],
    resolve: {
      tsconfigPaths: true,
      // `@atproto/jwk-jose` imports `jose`, whose exports map exposes a
      // `browser` build (WebCrypto) and a `node` build (`node:crypto`).
      // Without `browser` in the condition list the client bundle pulls the
      // node build and Rollup fails on `createHash` from `node:crypto`.
      conditions: ["browser", "module", "import", "default"],
      alias: {
        // `ai` → `@ai-sdk/gateway` → `@vercel/oidc` reads `process` at
        // module-eval time and crashes in the browser. Twyne is BYOK and
        // never uses the Vercel gateway, so stub it out everywhere.
        "@vercel/oidc": fileURLToPath(
          new URL("./src/vendor-stubs/vercel-oidc.ts", import.meta.url),
        ),
      },
    },
    // This tells Vite which dependencies to pre-build in dev mode.
    optimizeDeps: {
      // Resvg is only used by server-side OG image routes. Vite 8's Rolldown
      // scanner otherwise follows its platform switch and tries to parse both
      // native Linux `.node` bindings as JavaScript during dev startup.
      exclude: ["@resvg/resvg-js"],
      // Imported only from the linked gt-qwik package, a lazy dev overlay and
      // the Typst compiler worker, so the startup scan misses them. Found later
      // at runtime, each one made Vite re-bundle and reload every open tab
      // (the three-tab sync test failed in CI on exactly that reload).
      include: [
        "@generaltranslation/format",
        "gt-i18n/internal",
        "@popmelt.com/core/browser",
        "@myriaddreamin/typst.ts/options.init",
        "@myriaddreamin/typst.ts/compiler",
        "@myriaddreamin/typst.ts/fs/memory",
        "@myriaddreamin/typst.ts/renderer",
        "docx",
        "fflate",
      ],
    },

    /**
     * This is an advanced setting. It improves the bundling of your server code. To use it, make sure you understand when your consumed packages are dependencies or dev dependencies. (otherwise things will break in production)
     */
    // ssr:
    //   command === "build" && mode === "production"
    //     ? {
    //         // All dev dependencies should be bundled in the server build
    //         noExternal: Object.keys(devDependencies),
    //         // Anything marked as a dependency will not be bundled
    //         // These should only be production binary deps (including deps of deps), CLI deps, and their module graph
    //         // If a dep-of-dep needs to be external, add it here
    //         // For example, if something uses `bcrypt` but you don't have it as a dep, you can write
    //         // external: [...Object.keys(dependencies), 'bcrypt']
    //         external: Object.keys(dependencies),
    //       }
    //     : undefined,

    server: {
      // Freeze file watching for recordings, but retain dependency reloads on cold start.
      // Otherwise ignore folders that tools write into (captures, reports, the
      // dev shell's profile): each write there reloaded every open dev tab.
      ...(process.env.TWYNE_VISUAL_RUN === "1"
        ? { watch: null }
        : {
            watch: {
              ignored: [
                "**/artifacts/**",
                "**/test-results/**",
                "**/playwright-report/**",
                "**/.devenv/**",
                "**/.direnv/**",
              ],
            },
          }),
      headers: {
        // Don't cache the server response in dev mode
        "Cache-Control": "public, max-age=0",
      },
    },
    preview: {
      headers: {
        // Do cache the server response in preview (non-adapter production build)
        "Cache-Control": "public, max-age=600",
      },
    },
  };
});

// *** utils ***

/**
 * Function to identify duplicate dependencies and throw an error
 * @param {Object} devDependencies - List of development dependencies
 * @param {Object} dependencies - List of production dependencies
 */
function errorOnDuplicatesPkgDeps(
  devDependencies: PkgDep,
  dependencies: PkgDep,
) {
  let msg = "";
  // Create an array 'duplicateDeps' by filtering devDependencies.
  // If a dependency also exists in dependencies, it is considered a duplicate.
  const duplicateDeps = Object.keys(devDependencies).filter(
    (dep) => dependencies[dep],
  );

  // include any known qwik packages
  const qwikPkg = Object.keys(dependencies).filter((value) =>
    /qwik/i.test(value),
  );

  // any errors for missing "qwik-city-plan"
  // [PLUGIN_ERROR]: Invalid module "@qwik-router-config" is not a valid package
  msg = `Move qwik packages ${qwikPkg.join(", ")} to devDependencies`;

  if (qwikPkg.length > 0) {
    throw new Error(msg);
  }

  // Format the error message with the duplicates list.
  // The `join` function is used to represent the elements of the 'duplicateDeps' array as a comma-separated string.
  msg = `
    Warning: The dependency "${duplicateDeps.join(", ")}" is listed in both "devDependencies" and "dependencies".
    Please move the duplicated dependencies to "devDependencies" only and remove it from "dependencies"
  `;

  // Throw an error with the constructed message.
  if (duplicateDeps.length > 0) {
    throw new Error(msg);
  }
}
