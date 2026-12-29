import { describe, expect, test } from "bun:test";
import { contrastRatio } from "../palette";
import { paletteFaults, figurePalette, legible } from "./colour";
import { PARTS, cleanValue, partOf } from "./fields";
import { groupsFor, isSet, offered, pathsIn } from "./options";
import { readValue, sameValue, settled, withChanges } from "./model";
import { TEMPLATES } from "./templates";

const designs = TEMPLATES.map(
  (template) => [template.id, settled(template.design)] as const,
);

describe("choices", () => {
  test("every choice sets values the design has and accepts", () => {
    for (const [, design] of designs)
      for (const { id: part } of PARTS)
        for (const group of groupsFor(part, design))
          for (const option of group.options)
            for (const [path, value] of Object.entries(option.changes)) {
              expect(readValue(design, path)).not.toBeUndefined();
              const clean = cleanValue(path, value);
              // A value the check would alter could never show as chosen.
              expect([group.id, option.id, path, clean]).toEqual([
                group.id,
                option.id,
                path,
                value,
              ]);
            }
  });

  test("a choice belongs to the drawer it lies in, so fixing it works", () => {
    const [, design] = designs[0];
    const strays: string[] = [];
    for (const { id: part } of PARTS)
      for (const group of groupsFor(part, design))
        for (const path of pathsIn(group))
          if (partOf(path) !== part) strays.push(`${part}: ${path}`);
    expect([...new Set(strays)].sort()).toEqual([
      // Two faces are offered beside the figures and titles they set.
      "figures: type.mono",
      "type: styles.title.face",
    ]);
  });

  test("setting a choice makes it the chosen one", () => {
    const [, design] = designs[1];
    for (const { id: part } of PARTS)
      for (const group of groupsFor(part, design))
        for (const option of group.options) {
          const next = settled(withChanges(design, option.changes));
          // An open figure palette is filled from the accent as it settles.
          if (option.id === "accent" && group.id === "palette") continue;
          expect([group.id, option.id, isSet(next, option.changes)]).toEqual([
            group.id,
            option.id,
            true,
          ]);
        }
  });

  test("the present setting is always among what is offered", () => {
    for (const [, design] of designs)
      for (const { id: part } of PARTS)
        for (const group of groupsFor(part, design)) {
          const options = offered(group, design, designs[0][1], "Standard");
          expect(options.some((option) => isSet(design, option.changes))).toBe(
            true,
          );
          expect(new Set(options.map((option) => option.id)).size).toBe(
            options.length,
          );
        }
  });
});

describe("colour", () => {
  test("every ink offered can be read on every paper offered", () => {
    for (const [, design] of designs) {
      const [inks, papers] = groupsFor("colour", design);
      for (const paper of papers.options) {
        const on = withChanges(design, paper.changes);
        for (const ink of groupsFor("colour", on)[0].options)
          for (const path of [
            "colour.accent",
            "colour.secondary",
            "colour.link",
          ])
            expect(
              contrastRatio(
                ink.changes[path] as string,
                paper.changes["colour.paper"] as string,
              ),
            ).toBeGreaterThanOrEqual(4.5);
      }
      expect(inks.options.length).toBeGreaterThan(6);
    }
  });

  test("the shipped templates are legible and their figures told apart", () => {
    for (const [id, { colour }] of designs) {
      for (const ink of [
        colour.ink,
        colour.secondary,
        colour.accent,
        colour.link,
      ])
        expect([id, contrastRatio(ink, colour.paper) >= 4.5]).toEqual([
          id,
          true,
        ]);
      expect([id, paletteFaults(colour.figures, colour.paper)]).toEqual([
        id,
        [],
      ]);
    }
  });

  test("a palette is safe for colour-blind readers from any starting ink", () => {
    for (const accent of [
      "#c1272d",
      "#17406d",
      "#1f5c46",
      "#80590c",
      "#ffe600",
    ])
      for (const paper of ["#ffffff", "#fbf6e7"])
        expect(paletteFaults(figurePalette(accent, paper), paper)).toEqual([]);
  });

  test("two inks a colour-blind reader confuses are reported", () => {
    const faults = paletteFaults(["#b5453c", "#7d6b1f"], "#ffffff");
    expect(faults.map((fault) => fault.kind)).toContain("colour-blind");
  });

  test("a faint ink is darkened only as far as it must be", () => {
    const yellow = legible("#e8c547", "#ffffff");
    expect(contrastRatio(yellow, "#ffffff")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(yellow, "#ffffff")).toBeLessThan(5.2);
    expect(sameValue(legible("#17406d", "#ffffff"), "#17406d")).toBe(true);
  });
});
