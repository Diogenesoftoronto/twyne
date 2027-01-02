import { expect, test } from "bun:test";
import { createOptimizer } from "@qwik.dev/core/optimizer";
import { Glob } from "bun";
import ts from "typescript";

/**
 * The Qwik optimizer (2.0.0-rc.4) drops `const was = open` inside a nested
 * function and reads `open` later, even when `open` has changed by then. Unit
 * tests run the source and never see it; the browser gets the wrong code.
 */
const mayBreak = (source: ts.SourceFile) => {
  const found: { line: number; alias: string; original: string }[] = [];
  const visit = (node: ts.Node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer &&
      ts.isIdentifier(node.initializer) &&
      node.parent.flags & ts.NodeFlags.Const
    ) {
      const alias = node.name.text;
      const original = node.initializer.text;
      let scope: ts.Node = node;
      while (!ts.isBlock(scope) && !ts.isSourceFile(scope))
        scope = scope.parent;
      let changed = Infinity;
      let read = -1;
      const look = (inner: ts.Node) => {
        if (inner.pos >= node.end) {
          const target =
            ts.isBinaryExpression(inner) &&
            inner.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
            inner.operatorToken.kind <= ts.SyntaxKind.LastAssignment
              ? inner.left
              : ts.isPostfixUnaryExpression(inner) ||
                  (ts.isPrefixUnaryExpression(inner) &&
                    (inner.operator === ts.SyntaxKind.PlusPlusToken ||
                      inner.operator === ts.SyntaxKind.MinusMinusToken))
                ? inner.operand
                : null;
          if (target && ts.isIdentifier(target) && target.text === original)
            changed = Math.min(changed, inner.pos);
          if (ts.isIdentifier(inner) && inner.text === alias) read = inner.pos;
        }
        ts.forEachChild(inner, look);
      };
      look(scope);
      if (read > changed)
        found.push({
          line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1,
          alias,
          original,
        });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
};

test("the build keeps every value that is read before its variable changes", async () => {
  const root = new URL("../..", import.meta.url).pathname;
  const optimizer = await createOptimizer();
  const lost: string[] = [];
  let looked = 0;
  for await (const file of new Glob("src/**/*.{ts,tsx}").scan(root)) {
    if (/\.(test|stories)\./.test(file)) continue;
    const code = await Bun.file(root + file).text();
    const copies = code.matchAll(/\bconst \w+ = ([a-z_$][\w$]*);/gi);
    if (
      ![...copies].some(([copy, name]) =>
        new RegExp(
          `\\b${name.replaceAll("$", "\\$")}(?:\\+\\+|--| \\W?=) ?`,
        ).test(code.slice(code.indexOf(copy) + copy.length)),
      )
    )
      continue;
    const path = file.split("/").at(-1)!;
    const suspects = mayBreak(
      ts.createSourceFile(path, code, ts.ScriptTarget.Latest, true),
    );
    if (!suspects.length) continue;
    looked += suspects.length;
    const { modules } = await optimizer.transformModules({
      input: [{ path, code }],
      srcDir: "/src",
      minify: "simplify",
      entryStrategy: { type: "component" },
      transpileTs: true,
      transpileJsx: true,
      mode: "prod",
    });
    const built = modules.map((module) => module.code).join("\n");
    for (const { line, alias, original } of suspects)
      if (!new RegExp(`\\b${alias} = ${original}\\b`).test(built))
        lost.push(`${file}:${line} reads ${original} too late`);
  }
  expect(looked).toBeGreaterThan(5);
  // Keep the changing value in an object, or find it another way.
  expect(lost).toEqual([]);
}, 60_000);
