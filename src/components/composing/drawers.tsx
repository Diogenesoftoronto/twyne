import { component$, type NoSerialize, type Signal } from "@qwik.dev/core";
import { PARTS, type PartId } from "../../utils/design/fields";
import {
  charactersPerLine,
  colophon,
  measureVerdict,
} from "../../utils/design/measure";
import { groupsFor, usesAccent } from "../../utils/design/options";
import type { TwyneIconName } from "../../utils/icon-system";
import type { Composer, ComposerView } from "./composer";
import { Exact, FigureColours } from "./exact";
import { PieceNames } from "./names";
import { pageWith } from "./place";
import { Slips } from "./slips";

type ComposerSignal = Signal<NoSerialize<Composer> | undefined>;

export type DrawerId = "designs" | "house" | "stone" | PartId;

export const DRAWERS: readonly {
  id: DrawerId;
  label: string;
  icon: TwyneIconName;
}[] = [
  { id: "designs", label: "Designs", icon: "library" },
  { id: "type", label: "Type", icon: "type" },
  { id: "paragraph", label: "Paragraphs", icon: "text-align-justify" },
  { id: "page", label: "Page", icon: "crop" },
  { id: "opening", label: "Openings", icon: "initial" },
  { id: "headings", label: "Headings", icon: "heading" },
  { id: "furniture", label: "Running heads", icon: "page-head" },
  { id: "breaks", label: "Breaks, quotations and notes", icon: "quote" },
  { id: "figures", label: "Figures, tables and code", icon: "bar-chart" },
  { id: "colour", label: "Colour", icon: "palette" },
  { id: "cover", label: "Cover", icon: "book" },
  {
    id: "stone",
    label: "On the stone: a last look before printing",
    icon: "glasses",
  },
  { id: "house", label: "The House: name, mark and typefaces", icon: "house" },
];

const VERDICT = {
  short: "short: the eye turns back often",
  good: "comfortable",
  long: "long: the eye may lose its place",
};

/** One part of the design, as choices set in the writer's own words. */
export const PartDrawer = component$<{
  composer: ComposerSignal;
  view: ComposerView;
  part: PartId;
  readOnly: boolean;
  drawer: Signal<DrawerId>;
}>(({ composer, view, part, readOnly, drawer }) => {
  if (!view.look) return null;
  const { design, fixed } = view.look;
  const own = composer.value?.ladder?.own ?? [];
  const locked = view.place !== "house" && fixed.includes(part);
  const measure = charactersPerLine(design, own);
  const away =
    view.pages > 0 &&
    ["headings", "breaks", "figures"].includes(part) &&
    !view.marks.some(
      (mark) =>
        view.spread.some((sheet) => sheet && sheet.index === mark.page - 1) &&
        pageWith([mark], part) !== null,
    )
      ? pageWith(view.marks, part)
      : null;
  return (
    <>
      <header class="set-drawer__head">
        <h2>{PARTS.find((item) => item.id === part)!.label}</h2>
        {(part === "type" || part === "page") && (
          <p class="set-drawer__fact">
            {measure} characters to the line,{" "}
            {VERDICT[measureVerdict(measure, design.page.columns)]}.
          </p>
        )}
        {locked && (
          <p class="set-drawer__fact">
            The House keeps this the same in every piece. Change it under The
            House.
          </p>
        )}
        {part === "colour" && !usesAccent(design) && (
          <p class="set-drawer__fact">
            Only figures and links are printed in the second colour now. Give it
            to the{" "}
            <button
              type="button"
              class="set-phrase focus-ring"
              onClick$={() => (drawer.value = "headings")}
            >
              headings
            </button>{" "}
            or the{" "}
            <button
              type="button"
              class="set-phrase focus-ring"
              onClick$={() => (drawer.value = "opening")}
            >
              opening
            </button>
            .
          </p>
        )}
        {away !== null && (
          <p class="set-drawer__fact">
            None on these pages.{" "}
            <button
              type="button"
              class="set-phrase focus-ring"
              onClick$={() => composer.value?.turn(away)}
            >
              Turn to page {away + 1}
            </button>
          </p>
        )}
      </header>
      {groupsFor(
        part,
        design,
        own,
        view.place === "piece" ? composer.value?.facts?.chapters : undefined,
      ).map((group) => (
        <Slips
          key={`${part}-${group.id}`}
          composer={composer}
          view={view}
          group={group}
          readOnly={readOnly}
        />
      ))}
      {part === "opening" && (
        <PieceNames
          composer={composer}
          view={view}
          names={["subtitle", "author", "series", "date"]}
          readOnly={readOnly}
        />
      )}
      {part === "figures" && (
        <FigureColours
          composer={composer}
          design={design}
          disabled={readOnly || locked}
        />
      )}
      <Exact composer={composer} view={view} part={part} readOnly={readOnly} />
    </>
  );
});

/** The design in one paragraph; each phrase leads to its drawer. */
export const Colophon = component$<{
  composer: ComposerSignal;
  view: ComposerView;
  drawer: Signal<DrawerId>;
}>(({ composer, view, drawer }) => {
  if (!view.look) return null;
  return (
    <p class="set-colophon">
      {colophon(view.look.design, composer.value?.ladder?.own).map(
        ({ text, part }, at) =>
          part ? (
            <a
              key={at}
              class="set-phrase focus-ring"
              href={`?room=composing:${part}`}
              preventdefault:click
              onClick$={() => (drawer.value = part)}
            >
              {text}
            </a>
          ) : (
            <span key={at}>{text}</span>
          ),
      )}
    </p>
  );
});
