// Harper's findings for the "text" of each line, to compare the corrector with. Twyne no longer uses Harper, so it
// needs a folder that has it: `npm install harper.js@2.13` anywhere outside this repository.
//
//   node harper.mjs <folder with node_modules> <lt.jsonl> <harper.jsonl> [part] [parts] [british]
//
// It is slow. With parts, run several at once; each writes <harper.jsonl>.<part>. Put them together with join.py.
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const [, , folder, from, to, part = "0", parts = "1", british] = process.argv;
const base = pathToFileURL(resolve(folder, "node_modules/harper.js/dist")).href;
const { LocalLinter, Dialect } = await import(`${base}/index.js`);
const inlined = await import(`${base}/binaryInlined.js`);
const linter = new LocalLinter({
  binary: inlined.binaryInlined ?? inlined.default,
  dialect: british ? Dialect.British : Dialect.American,
});
await linter.setup();

const lines = readFileSync(from, "utf8").trimEnd().split("\n");
const out = [];
for (let i = Number(part); i < lines.length; i += Number(parts)) {
  const { text } = JSON.parse(lines[i]);
  const letters = [...text];
  const bytes = (n) => Buffer.byteLength(letters.slice(0, n).join(""));
  const lints = await linter.lint(text, { language: "plaintext" });
  const found = lints.map((lint) => {
    const span = lint.span();
    const words = lint.get_problem_text();
    // The kinds of a suggestion: 0 replaces, 1 removes, 2 sets in after the words.
    const fixes = lint
      .suggestions()
      .map((fix) =>
        fix.kind() === 1 ? "" : fix.kind() === 2 ? words + fix.get_replacement_text() : fix.get_replacement_text(),
      );
    return { from: bytes(span.start), to: bytes(span.end), code: lint.lint_kind(), fixes };
  });
  out.push(`${i}\t${JSON.stringify(found)}`);
}
writeFileSync(`${to}.${part}`, `${out.join("\n")}\n`);
