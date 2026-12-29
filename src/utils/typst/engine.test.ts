import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

// Without this, typst.ts fetches some twenty typefaces from a public server the
// first time a page is set, and never uses them: the engine brings its own.
test("no typeface is fetched from outside", () => {
  const engine = readFileSync(new URL("./engine.ts", import.meta.url), "utf8");
  const [, setup] = engine.split("this.compiler.init({");
  expect(setup.slice(0, setup.indexOf("}));"))).toContain(
    "disableDefaultFontAssets()",
  );
});
