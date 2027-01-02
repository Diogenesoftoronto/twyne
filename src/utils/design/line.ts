/**
 * How the thing in the writer's hand is set, and the other ways it could be:
 * the composing room's own choices, laid beside the line. They are drawn with
 * the stylesheet the manuscript wears, so a setting looks in the margin as it
 * will on the sheet, and nothing on the sheet moves until one is chosen.
 */
import { DEFAULT_LAYOUT, type LayoutSettings } from "../../types";
import { decoratePrintedOpening } from "../print-ornaments";
import { layersOf } from "./choose";
import { designCss } from "./css";
import { findFace, type Face, type OwnFace } from "./faces";
import { isFixedBy, type PartId } from "./fields";
import { isAsked, pieceLayer, screenLayout, withPieceDesign } from "./layout";
import {
  decidedAt,
  resolveDesign,
  setValues,
  type Level,
  type ResolvedDesign,
} from "./livery";
import {
  ROLES,
  settled,
  withChanges,
  type Changes,
  type Design,
} from "./model";
import { groupsFor, isSet, offered, pathsIn, type Option } from "./options";
import { dressPiece, matterCss, paintedCss } from "./page";
import { accentCss, screenStack, SCREEN_INKS } from "./screen";
import { NO_FACTS } from "./setting";
import { loadLadder, resolveLook } from "./store";

export type HandKind =
  | "title"
  | "heading"
  | "paragraph"
  | "words"
  | "quote"
  | "break"
  | "note"
  | "table"
  | "picture"
  | "diagram"
  | "chart"
  | "code";

export interface InHand {
  /** Where it stands in the manuscript. */
  pos: number;
  kind: HandKind;
  /** How many of its kind the piece has. */
  count: number;
  chapters: number;
  /** It and a few words around it, as the piece keeps them. */
  whole: string;
  /** Only itself, for a choice that one line can show. */
  brief: string;
  /** What a diagram is drawn from. */
  source: string;
  /** The stylesheet's counters as they stand just before it. */
  counters: string;
  /** A table with a style of its own, which the design does not reach. */
  byHand: boolean;
  captioned: boolean;
}

type Shown = "whole" | "brief" | "drawing" | "words";
type Choice = readonly [
  part: PartId,
  group: string,
  shown: Shown,
  label?: string,
];

const KINDS: Record<HandKind, { name: string; choices: readonly Choice[] }> = {
  title: {
    name: "Title",
    choices: [
      ["opening", "openings", "whole"],
      ["type", "display", "brief"],
    ],
  },
  heading: {
    name: "Headings",
    choices: [
      ["headings", "headings", "whole"],
      ["headings", "numbered", "brief"],
    ],
  },
  paragraph: {
    name: "Text",
    choices: [
      ["type", "text", "brief"],
      ["paragraph", "paragraphs", "whole"],
    ],
  },
  words: { name: "Text", choices: [["type", "text", "brief"]] },
  quote: { name: "Quotations", choices: [["breaks", "quotes", "whole"]] },
  break: { name: "Scene breaks", choices: [["breaks", "break", "brief"]] },
  note: { name: "Notes", choices: [["breaks", "notes", "words"]] },
  table: {
    name: "Tables",
    choices: [
      ["figures", "tables", "whole"],
      ["figures", "captions", "brief"],
      ["figures", "numbers", "brief"],
    ],
  },
  picture: {
    name: "Captions",
    choices: [
      ["figures", "captions", "whole"],
      ["figures", "numbers", "brief"],
    ],
  },
  diagram: {
    name: "Diagrams",
    choices: [
      ["figures", "lines", "drawing", "Lines"],
      ["figures", "palette", "drawing", "Colours"],
    ],
  },
  chart: {
    name: "Charts",
    choices: [["figures", "palette", "drawing", "Colours"]],
  },
  code: {
    name: "Code",
    choices: [
      ["figures", "code", "whole"],
      ["figures", "mono", "brief"],
    ],
  },
};

/** What belongs to a page and not to a passage of it. */
const PASSAGE: Changes = {
  "front.title": false,
  "front.contents": false,
  "letterhead.place": "none",
  "opening.contact": false,
  "opening.byline": "",
  "opening.named": false,
  "breaks.end": "",
};
/** One paragraph on its own opens nothing. */
const INSIDE: Changes = {
  ...PASSAGE,
  "opening.initial": "none",
  "opening.lead": "none",
};

export interface LineOption extends Option {
  /** Its own name in the stylesheet. */
  key: string;
  chosen: boolean;
  html: string;
  design: Design;
}
export interface LineGroup {
  id: string;
  label: string;
  shown: Shown;
  /** The House keeps this the same everywhere. */
  fixed: boolean;
  options: LineOption[];
}
export interface LineView {
  name: string;
  /** The drawer of the composing room that has the rest. */
  part: PartId;
  groups: LineGroup[];
  css: string;
  faces: Face[];
  own: OwnFace[];
  /** Who decided how it is set now. */
  level: Level;
  from: string;
  /** False: until now nobody asked for a design, and the sheet wears none. */
  asked: boolean;
  /** The piece as it would be without choices of its own. */
  above: ResolvedDesign;
}

export async function lineView(
  hand: InHand,
  folioId: string,
  layout: LayoutSettings,
  kit: string,
): Promise<LineView> {
  const ladder = await loadLadder(folioId);
  const { own } = ladder;
  const layers = layersOf(ladder, kit);
  const look = resolveLook(ladder, layout, kit);
  const above = resolveDesign({
    ...layers,
    piece: { ...pieceLayer(layout), changes: {} },
  });
  const { name, choices } = KINDS[hand.kind];
  const inside = hand.kind !== "title";
  const css: string[] = [accentCss(look.design, ".line-slip")];
  const faces = new Map<string, Face>();

  const groups = choices.flatMap(([part, id, shown, label]): LineGroup[] => {
    const group = groupsFor(part, look.design, own, hand.chapters).find(
      (one) => one.id === id,
    );
    if (!group || (shown === "brief" && !hand.brief)) return [];
    if (id === "numbers" && !hand.captioned) return [];
    const fixed = pathsIn(group).every((path) => isFixedBy(path, look.fixed));
    const options = offered(group, look.design, above.design, above.name)
      .map((option) => ({
        ...option,
        chosen: isSet(look.design, option.changes),
      }))
      .filter(({ chosen }) => chosen || !fixed)
      .map((option): LineOption => {
        const key = `${group.id}-${option.id}`;
        const design = settled(withChanges(look.design, option.changes));
        if (shown === "words" || shown === "drawing")
          return { ...option, key, design, html: "" };
        const passage = withChanges(design, inside ? INSIDE : PASSAGE);
        const scope = `[data-set="${key}"]`;
        for (const role of ROLES) {
          const face = findFace(design.type[role], own);
          faces.set(face.id, face);
        }
        css.push(
          designCss(passage, {
            scope,
            size: "1em",
            family: screenStack,
            own,
            inks: SCREEN_INKS,
            chapters: hand.chapters,
          }),
          matterCss(passage, scope, own, SCREEN_INKS, screenStack),
          paintedCss(passage, own, SCREEN_INKS, screenStack),
        );
        return {
          ...option,
          key,
          design,
          html: setPassage(
            shown === "whole" ? hand.whole : hand.brief,
            passage,
          ),
        };
      });
    return [
      { id: group.id, label: label ?? group.label, shown, fixed, options },
    ];
  });

  const paths = groups.length
    ? pathsIn(
        groupsFor(choices[0][0], look.design, own, hand.chapters).find(
          (one) => one.id === choices[0][1],
        )!,
      )
    : [];
  const level = decidedAt(look, paths);
  return {
    name: hand.kind === "title" && hand.chapters > 1 ? "Chapter titles" : name,
    part: choices[0][0],
    groups,
    css: css.join("\n"),
    faces: [...faces.values()],
    own,
    level,
    from: {
      template: look.template.label,
      house: "The House",
      collection: ladder.collection?.name ?? "The collection",
      piece: "This piece",
    }[level],
    asked: isAsked(look),
    above,
  };
}

/** The passage with what the design itself adds to it. */
function setPassage(html: string, design: Design): string {
  const painted = design.opening.initial === "illuminated";
  const { body } = new DOMParser().parseFromString(
    painted
      ? decoratePrintedOpening(html, screenLayout(DEFAULT_LAYOUT, design))
      : html,
    "text/html",
  );
  dressPiece(body, design, NO_FACTS);
  for (const art of body.querySelectorAll(".export-initial-artwork"))
    art.parentElement?.classList.add("is-illuminated");
  return body.innerHTML;
}

/** `layout` once the piece has taken `changes` up. */
export const setInPiece = (
  layout: LayoutSettings,
  above: ResolvedDesign,
  changes: Changes,
): LayoutSettings =>
  withPieceDesign(layout, setValues(pieceLayer(layout), above, changes));
