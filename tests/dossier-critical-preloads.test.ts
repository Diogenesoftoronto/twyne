import { expect, test } from "bun:test";
import { dossierBundles } from "../scripts/vite-dossier-critical-preloads";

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

test("the form and the conversation load the provider SDKs only on use", async () => {
  for (const path of [
    `src/${form}`,
    "src/components/onboarding/conversational-interview.tsx",
    "src/routes/dossier/refine/index.tsx",
    "src/utils/brief-room.ts",
  ]) {
    const imports = new Bun.Transpiler({ loader: "tsx" }).scanImports(
      await Bun.file(path).text(),
    );
    expect(
      imports.filter(
        ({ kind, path: from }) =>
          kind === "import-statement" && from.endsWith("/ai-client"),
      ),
    ).toEqual([]);
  }
});
