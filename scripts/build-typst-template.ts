/**
 * Copy the Typst templates into modules. The web app, its tests and the
 * native helper are bundled by different tools, and a plain module is the one
 * form all of them read. The .typ files stay the source: edit them, then run
 * `bun scripts/build-typst-template.ts`.
 */
const folder = new URL("../src/utils/typst/template/", import.meta.url);
for (const [source, module] of [
  ["twyne.typ", "index.ts"],
  ["cover.typ", "cover.ts"],
]) {
  const text = await Bun.file(new URL(source, folder)).text();
  await Bun.write(
    new URL(module, folder),
    `// Generated from ${source} by scripts/build-typst-template.ts.\n` +
      "export default `" +
      text.replace(/[\\`]|\$(?=\{)/g, "\\$&") +
      "`;\n",
  );
}
