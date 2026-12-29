/**
 * A passage of a scene, the pictures made from it, and what came of reading
 * them against it. This began as the Scene bench, whose name its records on a
 * writer's device still carry; the set (`src/utils/set`) shows them now.
 */
export const MAX_SCENE_CHARACTERS = 12_000;

export const SCENE_DIMENSIONS = [
  {
    id: "place",
    label: "Place",
    question: "the physical location or spatial arrangement",
  },
  {
    id: "time",
    label: "Time",
    question: "the time of day, season, date, or passage of time",
  },
  {
    id: "light",
    label: "Light",
    question: "visible light, darkness, or visibility",
  },
  {
    id: "sound",
    label: "Sound",
    question: "a sound, a voice, or deliberate silence",
  },
  {
    id: "movement",
    label: "Movement",
    question: "physical movement or bodily action",
  },
  {
    id: "tension",
    label: "Pressure",
    question: "a character's immediate want, obstacle, risk, or conflict",
  },
] as const;
export type SceneDimension = (typeof SCENE_DIMENSIONS)[number]["id"];

/** Offsets are UTF-16 positions in the host's plain text, not ProseMirror positions. */
export interface ScenePassage {
  id: string;
  text: string;
  sourceOffset: number;
}
export interface SceneSpan {
  id: string;
  start: number;
  end: number;
  sourceOffset: number;
  text: string;
}
export interface SceneCue {
  spanId: string;
  cue: string;
  provenance: "local-cue";
}
export interface SceneInventory {
  passage: ScenePassage;
  key: string;
  status: "ready" | "empty" | "limited";
  reason?: string;
  spans: SceneSpan[];
  dimensions: Record<SceneDimension, SceneCue[]>;
}

const CUES: Record<SceneDimension, RegExp> = {
  place:
    /\b(?:room|kitchen|doorway|window|hallway|house|street|road|river|shore|forest|garden|station|bridge|harbour|harbor|town|village|city|field|stairs|ceiling|floor|wall|desk|chair|bed|cabin|boat|train)\b/i,
  time: /\b(?:morning|noon|afternoon|evening|night|dawn|dusk|midnight|sunrise|sunset|winter|summer|spring|autumn|yesterday|tomorrow|minutes?|hours?|seconds?|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b|\b\d{1,2}:\d{2}\b/i,
  light:
    /\b(?:light|dark|darkness|bright|dim|shadow|shadows|glow|glowed|glowing|sunlight|moonlight|candle|lamp|lit|unlit|illuminated|flicker|flickered|flickering)\b/i,
  sound:
    /\b(?:sound|sounds|heard|hear|whisper|whispered|whispering|shout|shouted|shouting|hum|hummed|humming|ringing|silence|silent|quiet|creak|creaked|creaking|footsteps|echo|echoed|echoing|rattle|rattled|rattling|thunder|music)\b/i,
  movement:
    /\b(?:walk|walked|walking|run|ran|running|turn|turned|turning|reach|reached|reaching|lift|lifted|lifting|fell|falling|step|stepped|stepping|pull|pulled|pulling|push|pushed|pushing|stumble|stumbled|stumbling|cross|crossed|crossing|climb|climbed|climbing|fled|trembled|carried|carry|carrying)\b/i,
  tension:
    /\b(?:want|wanted|need|needed|refused|refuse|afraid|fear|feared|threat|threatened|danger|risk|risked|trapped|escape|escaped|must|couldn't|couldn’t|wouldn't|wouldn’t|deadline|blocked|lost|wait|waited|waiting)\b/i,
};

function fingerprint(text: string): string {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++)
    hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return (hash >>> 0).toString(16);
}

export function scenePassageKey(passage: ScenePassage): string {
  return `${passage.id}:${passage.sourceOffset}:${fingerprint(passage.text)}`;
}

export function createSceneInventory(passage: ScenePassage): SceneInventory {
  const dimensions: SceneInventory["dimensions"] = {
    place: [],
    time: [],
    light: [],
    sound: [],
    movement: [],
    tension: [],
  };
  const base: SceneInventory = {
    passage: { ...passage },
    key: scenePassageKey(passage),
    status: "ready",
    spans: [],
    dimensions,
  };
  if (!passage.text.trim())
    return {
      ...base,
      status: "empty",
      reason: "Select a passage to explore its scene.",
    };
  if (
    !Number.isSafeInteger(passage.sourceOffset) ||
    passage.sourceOffset < 0 ||
    !Number.isSafeInteger(passage.sourceOffset + passage.text.length)
  ) {
    return {
      ...base,
      status: "limited",
      reason: "This selection has no valid source position. Select it again.",
    };
  }
  if (passage.text.length > MAX_SCENE_CHARACTERS) {
    return {
      ...base,
      status: "limited",
      reason:
        "Select a shorter scene, up to 12,000 characters, so every passage can be inspected.",
    };
  }
  const parts =
    typeof Intl.Segmenter === "function"
      ? [
          ...new Intl.Segmenter("en", { granularity: "sentence" }).segment(
            passage.text,
          ),
        ].map(({ index, segment }) => ({ index, segment }))
      : [...passage.text.matchAll(/[^.!?\n]+(?:[.!?]+[”’"']*)?|\S+/gu)].map(
          (m) => ({ index: m.index!, segment: m[0] }),
        );
  const spans = parts
    .flatMap(({ index, segment }): SceneSpan[] => {
      const trimmed = segment.trim();
      if (!trimmed) return [];
      const start = index + segment.indexOf(trimmed);
      return [
        {
          id: "",
          start,
          end: start + trimmed.length,
          sourceOffset: passage.sourceOffset + start,
          text: trimmed,
        },
      ];
    })
    .map((span, i) => ({ ...span, id: `span-${i}` }));
  for (const { id } of SCENE_DIMENSIONS) {
    for (const span of spans) {
      const match = CUES[id].exec(span.text);
      if (match)
        dimensions[id].push({
          spanId: span.id,
          cue: match[0],
          provenance: "local-cue",
        });
    }
  }
  return { ...base, spans };
}

/** An idea of the writer's own: never taken for something on the page. */
export interface SceneProposal {
  dimension: SceneDimension;
  text: string;
  origin: "writer";
}
/**
 * A picture is a stand-in for a reader's mental image. "literal" draws only
 * what the page states, so silence shows up as blank space; "imagined" lets the
 * model fill gaps the way a reader would, so its inventions mark what the
 * writer left open.
 */
export type ScenePictureMode = "literal" | "imagined";
export const SCENE_PICTURE_MODES: ReadonlyArray<{
  id: ScenePictureMode;
  label: string;
  hint: string;
}> = [
  {
    id: "literal",
    label: "Only what's written",
    hint: "Blank or plain areas show where the passage gives a reader nothing.",
  },
  {
    id: "imagined",
    label: "As a reader fills it in",
    hint: "Anything the model invents is a detail you left to the reader.",
  },
];

/** Image endpoints cap prompt length; the excerpt is the bulk of it. */
export const MAX_SCENE_PICTURE_EXCERPT = 3_000;

function unidentifiedDimensions(inventory: SceneInventory): string[] {
  return SCENE_DIMENSIONS.filter(
    ({ id }) => !inventory.dimensions[id].length,
  ).map(({ label }) => label.toLowerCase());
}

function pictureExcerpt(text: string): string {
  return text.length > MAX_SCENE_PICTURE_EXCERPT
    ? `${text.slice(0, MAX_SCENE_PICTURE_EXCERPT)}…`
    : text;
}

/** The image prompt. Writer ideas only enter the imagined reading. */
export function createScenePicturePrompt(
  inventory: SceneInventory,
  mode: ScenePictureMode,
  proposals: readonly SceneProposal[] = [],
): string | null {
  if (inventory.status !== "ready") return null;
  const missing = unidentifiedDimensions(inventory);
  const ideas =
    mode === "imagined"
      ? proposals
          .filter((p) => p.origin === "writer" && p.text.trim())
          .map(
            (p) =>
              `- ${SCENE_DIMENSIONS.find(({ id }) => id === p.dimension)?.label ?? "Idea"}: ${p.text.trim()}`,
          )
      : [];
  return [
    "A single still frame showing the mental picture a reader forms from this passage of fiction. No text, captions, lettering, borders, or panels.",
    mode === "literal"
      ? "Depict only what the passage states. Do not add people, objects, weather, colours, light sources, or setting details the passage does not name. Where the passage is silent, leave that part of the frame plain, neutral grey, and featureless, so the gaps stay visible."
      : "Depict the scene as an attentive reader would imagine it. Keep every stated detail exactly as written, and fill what the passage leaves open with plausible, specific choices.",
    `Passage:\n${pictureExcerpt(inventory.passage.text)}`,
    missing.length
      ? `The passage gives no clear cue for: ${missing.join(", ")}.`
      : "",
    ideas.length
      ? `The writer is considering these additions:\n${ideas.join("\n")}`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

export type SceneReadingStatus = "sourced" | "invented" | "contradicted";
export interface SceneReadingItem {
  dimension: SceneDimension;
  detail: string;
  status: SceneReadingStatus;
  /** Exact passage text, kept only when it really appears in the passage. */
  source?: string;
}
export interface SceneReading {
  items: SceneReadingItem[];
}

export { SCENE_READING_SYSTEM } from "./scene-media-contract";

export function createSceneReadingPrompt(
  inventory: SceneInventory,
  mode: ScenePictureMode,
): string | null {
  if (inventory.status !== "ready") return null;
  return [
    mode === "literal"
      ? "The picture was asked to show only what the passage states; anything else it shows is the model's own assumption."
      : "The picture was asked to fill gaps the way a reader would.",
    `Passage:\n${inventory.passage.text}`,
  ].join("\n\n");
}

const READING_STATUSES = new Set<string>([
  "sourced",
  "invented",
  "contradicted",
]);
const MAX_READING_ITEMS = 16;

/** Tolerates code fences and surrounding prose; drops anything malformed. */
export function parseSceneReading(
  raw: string,
  passage: ScenePassage,
): SceneReading | null {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.slice(start, end + 1));
  } catch {
    return null;
  }
  const list = (parsed as { items?: unknown })?.items;
  if (!Array.isArray(list)) return null;
  const items: SceneReadingItem[] = [];
  for (const entry of list) {
    if (items.length >= MAX_READING_ITEMS) break;
    if (!entry || typeof entry !== "object") continue;
    const { dimension, detail, status, source } = entry as Record<
      string,
      unknown
    >;
    if (
      typeof dimension !== "string" ||
      !SCENE_DIMENSIONS.some(({ id }) => id === dimension) ||
      typeof status !== "string" ||
      !READING_STATUSES.has(status) ||
      typeof detail !== "string" ||
      !detail.trim()
    )
      continue;
    const quote =
      typeof source === "string" &&
      source.trim() &&
      passage.text.includes(source.trim())
        ? source.trim().slice(0, 300)
        : undefined;
    items.push({
      dimension: dimension as SceneDimension,
      detail: detail.trim().slice(0, 300),
      // A claimed source that is not in the passage is not evidence.
      status:
        status === "sourced" && !quote
          ? "invented"
          : (status as SceneReadingStatus),
      ...(quote ? { source: quote } : {}),
    });
  }
  return { items };
}

export interface ScenePicture {
  passage: ScenePassage;
  mode: ScenePictureMode;
  mediaType: string;
  base64: string;
  destination: string;
  model: string;
  createdAt: number;
  reading: SceneReading | null;
}

function validPicture(value: unknown): value is ScenePicture {
  if (!value || typeof value !== "object") return false;
  const p = value as Partial<ScenePicture>;
  return (
    !!p.passage &&
    (p.mode === "literal" || p.mode === "imagined") &&
    typeof p.mediaType === "string" &&
    p.mediaType.startsWith("image/") &&
    typeof p.base64 === "string" &&
    p.base64.length > 0 &&
    typeof p.destination === "string" &&
    typeof p.model === "string" &&
    typeof p.createdAt === "number"
  );
}

function pictureKey(passage: ScenePassage, mode: ScenePictureMode): string {
  return `scene-bench:picture:${mode}:${scenePassageKey(passage)}`;
}

/** Pictures stay on this device, tied to the exact selection they were drawn from. */
export async function saveScenePicture(picture: ScenePicture): Promise<void> {
  if (!validPicture(picture)) throw new Error("Invalid scene picture");
  const { saveMetaToIdb } = await import("./idb");
  await saveMetaToIdb(pictureKey(picture.passage, picture.mode), picture);
}
