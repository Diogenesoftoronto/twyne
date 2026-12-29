import { PERSONAS } from "../../utils/personas";
import { folioNumeral } from "../../utils/editorial-format";
import { illuminatedInitialArtwork } from "../../utils/illuminated-initials";
import { SPINE_CRITERIA, type ProjectBrief } from "../../types";

/**
 * Canned data for the landing page's copy of the writing room.
 *
 * Everything the room shares with the live editor is read from the same
 * source the editor renders: the cast from `PERSONAS`, rubric labels from
 * `SPINE_CRITERIA`, folio numerals from `folioNumeral`, the opening initial's
 * engraving from `illuminatedInitialArtwork`. `workspace-drift.test.ts`
 * pins the hand-written ids below to those sources.
 */

/** Which column of the room a phone shows: phones fit one at a time. */
export type RoomPane = "drawer" | "page" | "board";

/**
 * Story moments the room can show. Each one is a state the real editor
 * reaches on its own (marks after a read, a grade after a pause, a source
 * after a check); the tour turns them on stop by stop.
 */
export type RoomMoment =
  | "marks"
  | "note"
  | "graded"
  | "anchors"
  | "verified"
  | "copy";

/** Every moment, settled: how the room looks when nobody is touring it. */
export const ALL_MOMENTS: RoomMoment[] = [
  "marks",
  "note",
  "graded",
  "anchors",
  "verified",
  "copy",
];

/**
 * The filed dossier the drawer shows, rendered through the real
 * `ProjectBriefCard` so a field added to the card shows up here for free.
 */
export const PREVIEW_BRIEF: ProjectBrief = {
  answers: {
    workingTitle: "The City is a Sentence",
    format: "Essay",
    audience: "Curious urbanists",
    goal: "Show how a city teaches its own grammar to anyone who stays still long enough to listen.",
    tone: "Unhurried, concrete, quietly insistent",
    constraints: "Name real streets; no invented statistics.",
    successSignal:
      "A reader walks a familiar block and hears the sentence in it.",
  },
  attachments: [
    {
      id: "preview-ref-1",
      kind: "link",
      title: "Urban Libraries Council data",
      url: "https://example.com/library-data",
      why: "The national usage baseline.",
      addedAt: Date.UTC(2026, 3, 20, 14, 0),
    },
  ],
  probes: [
    {
      id: "preview-probe-1",
      kind: "choice",
      prompt: "Which street carries the opening?",
      options: ["Queen Street", "The side streets", "The boulevard"],
      answer: "Queen Street",
      relatesTo: "goal",
    },
  ],
  completedAt: Date.UTC(2026, 3, 20, 13, 0),
  updatedAt: Date.UTC(2026, 3, 26, 9, 41),
};

/** Each editor's note on the draft, in their own manner. */
const PREVIEW_PERSONA_NOTES: Record<string, { anchor: string; note: string }> =
  {
    devil: {
      anchor: "¶2",
      note: "“The city dictates its own grammar.” This assumes the reader already agrees. They do not. One street, one hour, one overheard sentence — or strike it.",
    },
    angel: {
      anchor: "¶4",
      note: "“The absence of context” — this is the line with a pulse. Open the section on it and let everything else be jealous of it.",
    },
    scholar: {
      anchor: "¶5",
      note: "“The only room left” is asserted, not shown. The community centres are still open. A qualifier, a denominator, and a date are owed.",
    },
    editor: {
      anchor: "¶3",
      note: "“In order to” → “to”. And the margins echo ¶1’s paragraph metaphor: keep the stronger and cut the other.",
    },
    reader: {
      anchor: "¶1",
      note: "I followed you for a paragraph, then the boulevard lost me. Tell me sooner what this piece is for and I will stay.",
    },
  };

/**
 * The cast as the room staffs it: names, roles, colors, and marks come
 * straight from `PERSONAS`, so a renamed editor renames itself here.
 */
export const PREVIEW_PERSONAS = PERSONAS.map((p) => ({
  id: p.id,
  name: p.name,
  role: p.role,
  color: p.color,
  icon: p.icon,
  portrait: `/assets/manual/editors/${p.id}.webp`,
  ...PREVIEW_PERSONA_NOTES[p.id],
}));

export type PreviewPersona = (typeof PREVIEW_PERSONAS)[number];

/**
 * A run of manuscript text. Marked runs carry the editor who argued with
 * them; `fix` marks what the copy desk would set; `cite` a footnoted citation.
 */
export type Run =
  | string
  | { text: string; mark: string }
  | { text: string; fix: string }
  | { text: string; cite: number };

export interface Block {
  kind: "p" | "h2" | "quote";
  runs: Run[];
}

export interface DemoFolio {
  id: string;
  numeral: string;
  name: string;
  heading: string;
  /** The opening letter, set as an illuminated initial like the editor's. */
  initial: string;
  initialArt: string | null;
  blocks: Block[];
}

const folio = (
  index: number,
  id: string,
  name: string,
  heading: string,
  blocks: Block[],
): DemoFolio => {
  const first = blocks[0].runs[0];
  const initial = (typeof first === "string" ? first : first.text).charAt(0);
  return {
    id,
    numeral: `Folio ${folioNumeral(index)}`,
    name,
    heading,
    initial,
    initialArt: illuminatedInitialArtwork(initial),
    blocks,
  };
};

export const DEMO_FOLIOS: DemoFolio[] = [
  folio(0, "folio-1", "Current draft", "The City Receives You", [
    {
      kind: "p",
      runs: [
        "The city receives you before you arrive. You feel it in the tilt of the light, the way shopkeepers arrange their windows. ",
        {
          mark: "reader",
          text: "Every boulevard is a long sentence winding toward some punctuation you cannot yet see.",
        },
      ],
    },
    {
      kind: "p",
      runs: [
        "To write about a place is to argue with it. The buildings resist metaphor. And yet, if you sit still long enough, ",
        {
          mark: "devil",
          text: "the city begins to dictate its own grammar.",
        },
        " You become less an author than a stenographer.",
      ],
    },
    { kind: "h2", runs: ["The Margin as Method"] },
    {
      kind: "p",
      runs: [
        "The best drafts are not composed in isolation. ",
        {
          mark: "editor",
          text: "They are written in the margins of other books,",
        },
        " ",
        { fix: "to", text: "in order to" },
        " answer someone else’s argument.",
      ],
    },
    {
      kind: "quote",
      runs: [
        "A blank page is not freedom. It is ",
        { mark: "angel", text: "the absence of context." },
      ],
    },
    {
      kind: "p",
      runs: [
        "Branch libraries logged more visits than cinemas last year",
        { cite: 1, text: "" },
        ", and in winter they are ",
        {
          mark: "scholar",
          text: "the only room left that asks nothing of you.",
        },
      ],
    },
  ]),
  folio(1, "folio-2", "Research notes", "Field Notes, April", [
    {
      kind: "p",
      runs: [
        "Queen Street branch, 8pm: tables full of people who are not, strictly speaking, reading. Teenagers finish problem sets. A newcomer rehearses an interview under her breath.",
      ],
    },
    {
      kind: "p",
      runs: [
        "None of this appears in the budget line called circulation. Ask at the desk for the door counts: the room keeps filling while the line keeps shrinking.",
      ],
    },
    { kind: "h2", runs: ["To verify"] },
    {
      kind: "p",
      runs: [
        "Community-centre comparison for the “only room left” claim. Door counts, 2022–2026. The Smith 2019 wording the Scholar flagged.",
      ],
    },
  ]),
  folio(2, "folio-3", "Chapter outlines", "A Shape for the Piece", [
    {
      kind: "p",
      runs: [
        "First the arrival: light, windows, the side street at dusk. Then the argument: the buildings resist metaphor, and that resistance is the point.",
      ],
    },
    {
      kind: "p",
      runs: [
        "Close with the dossier: the page was never empty, only waiting. Cut the third anecdote if the chapter runs long.",
      ],
    },
    { kind: "h2", runs: ["Open questions"] },
    {
      kind: "p",
      runs: [
        "Where does the margin passage land, section two or three? Which street carries the evidence Sceptique asked for?",
      ],
    },
  ]),
];

export const PREVIEW_FOLIO_IDS = DEMO_FOLIOS.map((f) => f.id);

/** Persona ids that mark the first folio, for the drift guard. */
export const PREVIEW_MARKED_PERSONA_IDS = DEMO_FOLIOS[0].blocks.flatMap((b) =>
  b.runs.flatMap((run) =>
    typeof run !== "string" && "mark" in run ? [run.mark] : [],
  ),
);

/**
 * The rubric grades four real spine criteria with canned marks. Labels
 * come from `SPINE_CRITERIA`, so a renamed criterion renames itself here.
 */
const PREVIEW_RUBRIC_MARKS: Record<
  string,
  { score: number; feedback: string }
> = {
  thesis: {
    score: 8,
    feedback: "The sentence holds; the target reader is named.",
  },
  structure: { score: 7, feedback: "The turn arrives a section early." },
  evidence: {
    score: 6,
    feedback: "Thins in the final third — one street, one hour.",
  },
  sufficiency: {
    score: 6,
    feedback: "The case is started; the last corners are unserved.",
  },
};

export const DEMO_CRITERIA = (
  ["thesis", "structure", "evidence", "sufficiency"] as const
).map((id) => {
  const spec = SPINE_CRITERIA.find((c) => c.id === id) ?? SPINE_CRITERIA[0];
  return { id, label: spec.label, ...PREVIEW_RUBRIC_MARKS[id] };
});

export const PREVIEW_CRITERION_IDS = DEMO_CRITERIA.map((c) => c.id);

export const DEMO_SOURCES = [
  {
    kind: "Web",
    accent: "var(--color-cobalt)",
    title: "Urban Libraries Council — 2024 usage data",
    detail: "council.libraries.example · captured Aug 12",
    ok: true,
  },
  {
    kind: "DOI",
    accent: "var(--color-sage)",
    title: "10.1353/lib.2023.0041 — The library as third place",
    detail: "Journal of Civic Infrastructure · matches citation",
    ok: true,
  },
  {
    kind: "Footnote",
    accent: "var(--color-mustard)",
    title: "Smith 2019, p. 142 — original wording",
    detail: "Quoted wording differs from the manuscript",
    ok: false,
  },
];

export const DEMO_VERSIONS = [
  {
    rev: "Rev. 12",
    when: "Today, 9:41",
    words: "1,842 words",
    note: "Gave ¶2 its street and its hour.",
    current: true,
  },
  {
    rev: "Rev. 11",
    when: "Yesterday, 22:07",
    words: "1,796 words",
    note: "Cut the parking dispute; kept the sleeping man.",
    current: false,
  },
  {
    rev: "Rev. 10",
    when: "Tuesday, 18:52",
    words: "1,803 words",
    note: "First pass with the full cast reading along.",
    current: false,
  },
];

export function personaById(id: string): PreviewPersona {
  return PREVIEW_PERSONAS.find((p) => p.id === id) ?? PREVIEW_PERSONAS[0];
}
