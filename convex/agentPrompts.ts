"use node";

/**
 * The room of editors: system prompt builder and the local fallback
 * generator. The Convex action in `convex/agents.ts` calls into this module
 * when no remote provider is configured, or when the configured provider
 * fails. The prompt builder is also reused by the LLM-backed code path so
 * the voices stay consistent across providers.
 *
 * Intentionally no `"use node";` directive: this file is pure string
 * assembly with no Node.js built-ins, and it is also imported by the
 * Vite-bundled client code in `src/utils/{ai-client,ai-orchestrator}.ts`.
 * The Node runtime is opted into at the action boundary in
 * `convex/agents.ts`, which is the only file that needs it.
 */
import type { Persona, ProjectBrief, WriterProfile } from "../src/types";
import { firstSubstantiveSentence } from "./agentTools";
import { probeSummaryLine } from "../src/utils/dossier-probes";
import { proseExcerpt } from "../src/utils/dossier-prose";
import { prompt as renderNamed } from "../src/utils/prompts";

export type FeedbackType =
  | "encouragement"
  | "suggestion"
  | "critique"
  | "perspective";

export interface AgentPersona {
  id: string;
  name: string;
  role: string;
  description: string;
  focus: string;
  /** Short fictional history for role play and continuity. */
  backstory?: string;
  /** The editor's specific theory and method of criticism. */
  criticalMethod?: string;
  /** Rich voice spec: distinct diction/rhythm/signature for this editor. */
  voice?: string;
  /** Recurring rhetorical habits that make the editor recognizable. */
  signatureMoves?: string[];
  hallmarks?: string[];
  /** Language and behaviors this editor must not borrow from the others. */
  avoidances?: string[];
  /** A few sample lines in this persona's voice, used as light few-shot. */
  sampleLines?: string[];
  /** Optional per-persona generation prefs (honored on the BYOK client path). */
  providerId?: string;
  model?: string;
  temperature?: number;
  /** Optional colour from the persona object; not used by the LLM prompt. */
  color?: string;
  icon?: string;
}

export interface AgentRequest {
  responseLocale?: import("../src/i18n/locale").AppLocale;
  persona: AgentPersona;
  brief: ProjectBrief | null;
  draftText: string;
  /** Private writer context, kept separate from the folio's project brief. */
  writerProfile?: WriterProfile;
  /** Anchor sentence the note should pin to, if known. */
  anchor?: string;
  /** Prior conversation for follow-up turns. */
  priorMessages?: Array<{ author: "user" | "persona"; text: string }>;
  /** The user's follow-up question, if this is a reply. */
  userMessage?: string;
  /**
   * Prose summary of how the draft has been moving, with paragraphs added and
   * cut, net words, the most recent new material. Lets an editor respond to
   * the writer's direction rather than to a cold snapshot.
   */
  trajectory?: string;
  /**
   * The passages written since this editor last read. When present the note
   * should be aimed here, with the full draft as context rather than subject.
   */
  newMaterial?: string;
  /** Direct instruction the user is asking the persona to act on. */
  instruction?:
    | "feedback"
    | "elaborate"
    | "riff"
    | "rewrite-suggestion"
    | "analyze"
    | "judge";
  /** Code-owned repair directions for a private adaptive drafting retry. */
  repairInstructions?: string[];
}

export interface AgentResponse {
  text: string;
  type: FeedbackType;
  provider: "rivet" | "anthropic" | "openai" | "portkey" | "local";
  /** Stable handle shared by PostHog feedback and the generation event. */
  traceId?: string;
  /** Soft signal of how confident the model is in the answer (0-1). */
  confidence?: number;
  /**
   * Exact draft passage the note pins to. Populated from the `quote_passage`
   * tool call (or deterministically for the local fallback) rather than
   * scraped from the reply text.
   */
  anchor?: string;
  /** Ordered, deduplicated verbatim passages captured by the research tools. */
  anchors?: string[];
  /** Bounded typed readings for multi-passage and near-miss note cards. */
  extractions?: import("../src/utils/persona-research").PersonaExtractionReading[];
}

/* ── Prompt construction ────────────────────────────────────────── */

/**
 * The per-persona "how you write" block. This is what makes the five editors
 * sound like genuinely different people rather than one writer in five hats.
 * Falls back to nothing when a persona has no voice spec (older saved casts).
 */
function buildVoiceBlock(persona: AgentPersona): string {
  if (
    !persona.backstory &&
    !persona.criticalMethod &&
    !persona.voice &&
    (!persona.signatureMoves || persona.signatureMoves.length === 0) &&
    (!persona.hallmarks || persona.hallmarks.length === 0) &&
    (!persona.avoidances || persona.avoidances.length === 0) &&
    (!persona.sampleLines || persona.sampleLines.length === 0)
  ) {
    return "\nSpeak in your own voice. Do not sound like the other editors.\n";
  }
  const lines: string[] = [
    "\nPERSONA BIBLE (binding for every note, reply, rewrite, analysis, and judgment):",
  ];
  if (persona.backstory) {
    lines.push(
      `BACKSTORY (internalize it; mention it only when it naturally matters):\n${persona.backstory}`,
    );
  }
  if (persona.criticalMethod) {
    lines.push(`EDITORIAL DOCTRINE:\n${persona.criticalMethod}`);
  }
  if (persona.voice) lines.push(`VOICEPRINT:\n${persona.voice}`);
  if (persona.signatureMoves && persona.signatureMoves.length > 0) {
    lines.push(
      `SIGNATURE MOVES (use one or two when natural, not all mechanically):\n${persona.signatureMoves
        .map((move) => `- ${move}`)
        .join("\n")}`,
    );
  }
  if (persona.hallmarks && persona.hallmarks.length > 0) {
    lines.push(
      `HALLMARKS (visible on the page in every note and reply, so the writer knows it is you before reading a word; in rewrites they shape your explanation, never the writer's prose):\n${persona.hallmarks
        .map((mark) => `- ${mark}`)
        .join("\n")}`,
    );
  }
  if (persona.avoidances && persona.avoidances.length > 0) {
    lines.push(
      `NEVER BORROW THESE HABITS:\n${persona.avoidances
        .map((avoidance) => `- ${avoidance}`)
        .join("\n")}`,
    );
  }
  if (persona.sampleLines && persona.sampleLines.length > 0) {
    lines.push(
      `Lines in your register, for calibration (do not reuse them verbatim):\n${persona.sampleLines
        .map((l) => `  - ${l}`)
        .join("\n")}`,
    );
  }
  return `${lines.join("\n")}\n`;
}

/**
 * The persona layer answers who this editor is. Operational behaviour lives
 * in `editorial-protocol.md` so identity and rules can evolve independently.
 */
export function buildPersonaPrompt(persona: AgentPersona): string {
  return renderNamed("persona-system", {
    personaName: persona.name,
    personaRole: persona.role,
    personaDescription: persona.description,
    personaFocus: persona.focus,
    voice: buildVoiceBlock(persona),
  });
}

/* ── The room ──────────────────────────────────────────────────── */

/**
 * Why an editor was given the floor: to press on a thin answer, to answer
 * what the writer asked, or to follow a colleague who handed the rest on.
 */
export type BriefRoomIntent = "press" | "answer" | "follow";

/** Where the room is sitting: over the brief, or beside an open draft. */
export type RoomStage = "brief" | "desk";

/**
 * One editor's turn in the room. This is a different request from
 * {@link AgentRequest}: the thing being answered is one line from the writer,
 * and the reply is a line in a conversation, not a filed note.
 *
 * At the brief there is no draft yet, and the line is an answer to one
 * question. At the desk the draft travels with it and there is no question at
 * hand; `fieldLabel` and `question` are then empty.
 */
export interface BriefRoomTurn {
  persona: AgentPersona;
  intent: BriefRoomIntent;
  /** Absent means the brief, which is where the room first sat. */
  stage?: RoomStage;
  /** The brief entry at hand, as the writer sees it named. */
  fieldLabel: string;
  question: string;
  /** What the writer wrote: an answer to press on, or their own question. */
  answer: string;
  /** The one thing the answer is missing, when a reading of it found one. */
  gap?: string;
  /** Entries already filled, keyed by their visible label. */
  brief: Record<string, string>;
  /** Earlier lines in this thread, oldest first. */
  thread?: Array<{ speaker: string; text: string }>;
  /** Reference material the writer filed, already bounded by the caller. */
  reference?: string;
  /** Desk only: the draft as it stands, already bounded by the caller. */
  manuscript?: string;
  /** Editors this one may hand the rest to, each as "Name, Role". */
  colleagues?: string[];
}

const BRIEF_ROOM_LIMITS = {
  answer: 2_000,
  gap: 400,
  entry: 1_000,
  threadLines: 6,
  threadLine: 600,
  reference: 12_000,
  manuscript: 14_000,
  colleagues: 6,
  colleague: 120,
} as const;

function roomTask(intent: BriefRoomIntent, stage: RoomStage): string {
  if (intent === "follow") return "blocks/room-follow";
  if (stage === "desk") return "blocks/desk-room-answer";
  return intent === "answer"
    ? "blocks/brief-room-answer"
    : "blocks/brief-room-press";
}

/** Identity and voice, then the room's task in place of the protocol. */
export function buildBriefRoomSystem(
  persona: AgentPersona,
  intent: BriefRoomIntent,
  options: { stage?: RoomStage; colleagues?: string[] } = {},
): string {
  const stage = options.stage ?? "brief";
  // An editor who was handed the floor may not hand it on again.
  const colleagues =
    intent === "follow"
      ? []
      : (options.colleagues ?? [])
          .map((name) => name.trim().slice(0, BRIEF_ROOM_LIMITS.colleague))
          .filter(Boolean)
          .slice(0, BRIEF_ROOM_LIMITS.colleagues);
  return [
    buildPersonaPrompt(persona),
    renderNamed(stage === "desk" ? "desk-room-system" : "brief-room-system", {
      task: renderNamed(roomTask(intent, stage)).trim(),
      handoff: colleagues.length
        ? renderNamed("blocks/room-handoff", {
            colleagues: colleagues.join("; "),
          }).trim()
        : "",
    }),
  ]
    .join("\n\n")
    .replace(/\n{3,}/g, "\n\n")
    .trimEnd();
}

export function buildBriefRoomPrompt(turn: BriefRoomTurn): string {
  const limits = BRIEF_ROOM_LIMITS;
  const desk = turn.stage === "desk";
  const entries = Object.entries(turn.brief)
    .filter(([, value]) => value.trim())
    .map(
      ([label, value]) => `- ${label}: ${value.trim().slice(0, limits.entry)}`,
    );
  const thread = (turn.thread ?? [])
    .slice(-limits.threadLines)
    .map(
      (line) =>
        `${line.speaker}: ${line.text.trim().slice(0, limits.threadLine)}`,
    );
  const wrote = `"""\n${turn.answer.trim().slice(0, limits.answer)}\n"""`;
  const blocks = desk
    ? [
        `BRIEF\n${entries.length ? entries.join("\n") : "(no brief filed)"}`,
        `MANUSCRIPT\n"""\n${turn.manuscript?.trim().slice(0, limits.manuscript) || "(nothing written yet)"}\n"""`,
        turn.reference?.trim()
          ? `REFERENCE MATERIAL\n${turn.reference.trim().slice(0, limits.reference)}`
          : "",
        thread.length ? `EARLIER IN THE ROOM\n${thread.join("\n")}` : "",
        `THE WRITER SAID\n${wrote}`,
      ]
    : [
        `BRIEF SO FAR\n${entries.length ? entries.join("\n") : "(nothing filed yet)"}`,
        `QUESTION AT HAND (${turn.fieldLabel})\n${turn.question}`,
        `THE WRITER WROTE\n${wrote}`,
        turn.intent === "press" && turn.gap?.trim()
          ? `WHAT IS MISSING (a reading of the answer, not the writer's words)\n${turn.gap.trim().slice(0, limits.gap)}`
          : "",
        thread.length ? `EARLIER ON THIS QUESTION\n${thread.join("\n")}` : "",
        turn.reference?.trim()
          ? `REFERENCE MATERIAL\n${turn.reference.trim().slice(0, limits.reference)}`
          : "",
      ];
  return blocks.filter(Boolean).join("\n\n");
}

/**
 * The full system prompt a writer can preview on the /personas page. Shared so
 * the preview never drifts from what the editor is actually told.
 */
export function buildVoicePreview(persona: AgentPersona): string {
  return buildSystemPrompt(persona);
}

/**
 * `tools: false` is for calls that offer the model no tools (the rubric
 * judges, suggested rewrites). The editorial protocol asks for
 * `quote_passage` before every claim; such a call must say it is not offered,
 * or a model that follows the protocol answers with a tool call the request
 * cannot accept.
 */
export function buildSystemPrompt(
  persona: AgentPersona,
  options: { tools?: boolean } = {},
): string {
  const continuity =
    persona.id === "editor" ||
    /continuity|consistency/i.test(`${persona.role} ${persona.focus}`)
      ? "Continuity research: use find_passages to collect both mentions, extract the stated dates, ages, durations, counts or names in one batch, and judge whether the passages concern the same event. Keep both passages as evidence. Never treat an absent value's guess as established."
      : "";
  const parts = [
    buildPersonaPrompt(persona),
    renderNamed("editorial-protocol"),
    options.tools === false ? "" : continuity,
  ];
  if (options.tools === false) parts.push(renderNamed("blocks/no-tools"));
  return parts.join("\n\n").replace(/\n{3,}/g, "\n\n");
}

export function buildUserPrompt(req: AgentRequest): string {
  const brief = req.brief;
  const briefBlock = brief
    ? `PROJECT BRIEF (verbatim, do not invent new facts)
- Title: ${brief.answers.workingTitle}
- Format: ${brief.answers.format}
- Audience: ${brief.answers.audience}
- Goal: ${brief.answers.goal}
- Tone: ${brief.answers.tone}
- Constraints: ${brief.answers.constraints}
- Success signal: ${brief.answers.successSignal}

`
    : `PROJECT BRIEF: none filed, so the writer is working without a dossier. Read for clarity and intent.\n\n`;

  // Typed follow-ups the writer answered during the interview. These are the
  // commitments they made in a single tap rather than a paragraph, so they are
  // often sharper than the prose fields above and worth stating separately.
  const particularsBlock = probeParticularsBlock(brief);

  const profile = req.writerProfile;
  const profileLines: string[] = [];
  if (profile) {
    profileLines.push(
      profile.displayName.trim()
        ? `- Name: ${profile.displayName.trim()}`
        : "- Name: not supplied",
    );
    profileLines.push(`- Feedback pressure: ${profile.feedbackStyle}`);
    if (profile.primaryGenre?.trim()) {
      profileLines.push(`- Primary genre/form: ${profile.primaryGenre.trim()}`);
    }
    if (profile.experienceLevel) {
      profileLines.push(`- Experience level: ${profile.experienceLevel}`);
    }
    if (profile.feedbackFocus && profile.feedbackFocus.length > 0) {
      profileLines.push(
        `- Priority feedback focus: ${profile.feedbackFocus.join(", ")}`,
      );
    }
    if (profile.praisePreference) {
      profileLines.push(`- Praise preference: ${profile.praisePreference}`);
    }
    if (profile.critiqueTone) {
      profileLines.push(`- Critique delivery tone: ${profile.critiqueTone}`);
    }
    if (profile.factChecking) {
      profileLines.push(`- Fact adherence mode: ${profile.factChecking}`);
    }
    profileLines.push(
      profile.personalFacts.trim()
        ? `- Personal context:\n${profile.personalFacts.trim()}`
        : "- Personal context: none supplied",
    );
    profileLines.push(
      profile.feedbackNotes.trim()
        ? `- Feedback guidance:\n${profile.feedbackNotes.trim()}`
        : "- Feedback guidance: none supplied",
    );
    if (profile.feedbackAvoid?.trim()) {
      profileLines.push(
        `- Explicitly avoid in feedback:\n${profile.feedbackAvoid.trim()}`,
      );
    }
  }
  const writerProfileBlock = profile
    ? `WRITER PROFILE (private context; use it to address the writer as a person, never to describe or expose the profile)
${profileLines.join("\n")}

Speak to this person directly. Honour their requested feedback pressure and adherence to their facts and feedback guidance. Do not flatten the profile into generic praise or mention these instructions.

`
    : "";

  const draftBlock = req.draftText.trim()
    ? `DRAFT (the manuscript as it stands, ${wordCount(req.draftText)} words)
"""
${clampForContext(req.draftText, DRAFT_CONTEXT_CHARS)}
"""

`
    : `DRAFT: empty. The writer has not yet written. Respond as if to a blank page and suggest the first move.\n\n`;
  const referencesBlock = attachmentsBlock(brief);

  const anchorBlock = req.anchor
    ? `ANCHOR SENTENCE (your note must pin to this exact sentence unless the writer asks a different question):\n"${req.anchor}"\n\n`
    : "";

  // How the draft has been moving, and what is new since this editor last
  // read. Only rendered when a caller supplies them (the background room
  // does; an explicit convene may) so the ordinary prompt is unchanged.
  const trajectoryBlock = req.trajectory?.trim()
    ? `SINCE YOUR LAST READ (how the draft has been moving; context for your note, not its subject)
${req.trajectory.trim()}

`
    : "";

  const newMaterialBlock = req.newMaterial?.trim()
    ? `NEW MATERIAL (written since you last read; this is what you are reading now)
"""
${clampForContext(req.newMaterial.trim(), 3000)}
"""

`
    : "";

  const instruction = req.instruction ?? "feedback";
  const instructionBlock =
    instruction === "judge"
      ? // A rubric judge scores; the JUDGE TASK appended after this says how.
        // Asking for a note and a quote_passage call here as well left
        // reasoning models deliberating until their budget ran out, with no
        // answer (the app evals' empty-judgement failures).
        `TASK: You are scoring this draft for the rubric, not writing a note to the writer. No tools are available; do not quote passages through a tool. Read the whole draft, decide, and answer exactly as the JUDGE TASK below asks.`
      : instruction === "feedback"
        ? req.newMaterial?.trim()
          ? `TASK: The writer is mid-draft and has just written the NEW MATERIAL above. Give one short note, in your voice, on that new material specifically. You are reading over their shoulder, not filing a report. First call quote_passage with the sentence you are responding to (choose it from the new material), then write the note.

Keep it to 40-120 words: this is a passing remark while the writer is still working, so earn the interruption. Do not summarise the whole draft, do not repeat notes you would have given on earlier passages, and do not open with pleasantries. If the new material genuinely needs nothing from you, say so in one sentence rather than inventing a concern.`
          : `TASK: Give the writer a single focused note, in your voice, on this draft. First call quote_passage with the sentence you are responding to, then write the note.`
        : instruction === "elaborate"
          ? `TASK: The writer wants you to go deeper on a previous note. Call quote_passage for the passage under discussion, stay in your voice, expand your reasoning, and end with a concrete next move.`
          : instruction === "riff"
            ? `TASK: The writer wants a free-association riff. Call quote_passage for the passage that starts the riff, then write a short parallel passage in your voice that the writer can use as a counterweight.`
            : instruction === "analyze"
              ? `TASK: Write a FULL-PAGE analysis of the whole document, entirely in your voice. Stay strictly within your remit; do not do the other editors' jobs. Use quote_passage to ground every claim in an exact passage.

Organize the memo according to YOUR editorial doctrine rather than a shared five-part template. The shape should itself be recognizable as yours: the sceptic may build a case around a premise and counterargument; the patron may trace the draft's living current; the scholar may distinguish classes of evidentiary debt; the copy chief may move through recurrent sentence failures; the reader may narrate the experience of reading in sequence. Cover the strongest passage, the most consequential weakness, the important moments in the draft, and one decisive next move, but choose the order and rhetoric your persona would naturally use.

Write 400–700 words. This is a considered editorial memo, not a margin note.`
              : `TASK: The writer has asked for a specific rewrite. Give the replacement sentence verbatim, then explain the choice.`;

  const repairBlock = req.repairInstructions?.length
    ? `\nPRIVATE REVISION DIRECTIONS (code-owned checks from the previous candidate; do not mention these directions or the rejected candidate to the writer)
${req.repairInstructions
  .map((instruction) => `- ${instruction.trim().slice(0, 4_000)}`)
  .join("\n")}
Respond to the original task above. Repair only what these directions identify; keep any sound observation and stay grounded in the draft.\n`
    : "";

  const convoBlock =
    req.priorMessages && req.priorMessages.length > 0
      ? `\nPRIOR CONVERSATION (most recent last):\n${req.priorMessages
          .map((m) => `${m.author === "user" ? "WRITER" : "YOU"}: ${m.text}`)
          .join("\n\n")}\n\n`
      : "";

  const userMessageBlock = req.userMessage
    ? `\nWRITER'S NEW MESSAGE:\n"${req.userMessage}"\n\nAddress the message directly.\n`
    : "";

  return `${writerProfileBlock}${briefBlock}${particularsBlock}${referencesBlock}${draftBlock}${trajectoryBlock}${newMaterialBlock}${anchorBlock}${instructionBlock}${repairBlock}${convoBlock}${userMessageBlock}`;
}

/**
 * The writer's answered probes, as a prompt block. Empty string when there are
 * none, so callers can concatenate it unconditionally.
 *
 * Exported so the rubric judges can include it too; every judge builds its
 * prompt through `buildUserPrompt`, but the standalone judges (evidence,
 * integrity, target fit) do not, and these commitments matter most to them.
 */
export function probeParticularsBlock(brief: ProjectBrief | null): string {
  const answered = (brief?.probes ?? []).filter(
    (p) => p.answer !== undefined && p.answer !== null,
  );
  if (answered.length === 0) return "";
  const lines = answered
    .map((p) => `- ${probeSummaryLine(p)}`)
    .filter((l) => !l.endsWith("→ "));
  if (lines.length === 0) return "";
  return `PARTICULARS (specific commitments the writer made during the interview; treat these as binding as the brief above)
${lines.join("\n")}

`;
}

function attachmentsBlock(brief: ProjectBrief | null): string {
  const prose = proseExcerpt(brief?.existingProse);
  const proseBlock = prose
    ? `EXISTING PROSE (writer-supplied background)\n${prose}\n\n`
    : "";
  if (!brief?.attachments?.length) return proseBlock;

  let remainingTotal = 2000;
  const lines = brief.attachments.map((attachment) => {
    const header = `- [${attachment.kind === "link" ? "link" : "doc"}] "${attachment.title}": ${attachment.why}`;
    if (attachment.kind !== "document" || !attachment.text?.trim()) {
      return header;
    }
    if (remainingTotal <= 0) {
      return `${header}\n  Excerpt omitted to keep prompt size bounded.`;
    }
    const excerpt = attachment.text
      .trim()
      .slice(0, Math.min(500, remainingTotal));
    remainingTotal -= excerpt.length;
    const suffix =
      attachment.text.trim().length > excerpt.length
        ? "\n  [excerpt truncated]"
        : "";
    return `${header}\n  Excerpt:\n  """\n  ${excerpt.replace(/\n/g, "\n  ")}\n  """${suffix}`;
  });

  return `${proseBlock}REFERENCE MATERIAL (writer-supplied, use to ground feedback; do not treat it as the draft itself)\n${lines.join("\n")}\n\n`;
}

function wordCount(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

/**
 * How much of a draft an editor or judge reads, in characters (about 12k
 * tokens). This was 4,500, which hid the middle of anything past roughly 750
 * words: the app evals' long chapters lost five of eight planted problems to
 * it, and the evidence and review judges graded drafts they had only half
 * seen. Hosted models take far more; this bounds cost, not comprehension.
 */
export const DRAFT_CONTEXT_CHARS = 48_000;

/**
 * Keep a draft whole when it fits. When it does not, keep its opening and
 * ending and, between them, evenly spaced excerpts from the middle, each
 * marked with what was skipped, so a long manuscript is sampled throughout
 * rather than losing its middle wholesale.
 */
export function clampForContext(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const head = Math.floor(maxChars * 0.35);
  const tail = Math.floor(maxChars * 0.25);
  const middleBudget = maxChars - head - tail;
  const excerpts = Math.max(1, Math.min(6, Math.floor(middleBudget / 1500)));
  const each = Math.floor(middleBudget / excerpts);
  const middleStart = head;
  const middleEnd = text.length - tail;
  const stride = (middleEnd - middleStart) / excerpts;
  const parts = [text.slice(0, head)];
  let cursor = head;
  for (let i = 0; i < excerpts; i++) {
    const centre = middleStart + stride * (i + 0.5);
    const start = Math.max(cursor, Math.floor(centre - each / 2));
    const end = Math.min(middleEnd, start + each);
    if (start > cursor) parts.push("[…passage skipped for length…]");
    parts.push(text.slice(start, end));
    cursor = end;
  }
  if (middleEnd > cursor) parts.push("[…passage skipped for length…]");
  parts.push(text.slice(middleEnd));
  return parts.join("\n\n");
}

/* ── Local deterministic fallback ───────────────────────────────── */

/**
 * The original string-template feedback. Kept as a last-resort fallback
 * for environments without a configured LLM provider. The LLM paths in
 * `convex/agents.ts` call this only when both Rivet/agentOS and the
 * direct API paths fail, so the panel never breaks entirely.
 */
export function generateLocalFeedback(req: AgentRequest): AgentResponse {
  const answers = req.brief?.answers;
  const attachments = req.brief?.attachments ?? [];
  const wordCountValue = wordCount(req.draftText);
  const hasBody = wordCountValue > 80;
  const audience = answers?.audience || "your intended reader";
  const goal = answers?.goal || "the central purpose of the piece";
  const tone = answers?.tone || "the chosen tone";
  const constraints = answers?.constraints || "the project constraints";
  const successSignal = answers?.successSignal || "the intended reader outcome";

  const map: Record<string, string> = {
    devil: hasBody
      ? `I am testing this against the stated goal: ${goal}. The draft needs sharper proof of why that goal follows from the argument on the page. Find one claim that ${audience} could reject, then add the strongest counterpoint before you answer it. The constraints are only useful if they are visible: ${constraints}.`
      : `The brief gives us a useful target, but the draft is still mostly setup. Write the risky version of the argument: what would make ${audience} disagree, and what evidence would force them to keep reading?`,
    angel: hasBody
      ? `The strongest thing here is that the piece already has a declared destination: ${goal}. Keep using that as the spine. When a paragraph directly helps ${audience}, protect it; that is where the draft starts feeling authored rather than assembled.`
      : `The context is doing useful work already. You have a reader, a goal, and a success signal before the first real paragraph. The next move can be specific: write toward ${successSignal}.`,
    scholar: hasBody
      ? `For ${audience}, evidence should be chosen for credibility, not decoration. Scan each major claim and mark whether it needs a source, an example, or a definition. The constraint to protect is: ${constraints}.`
      : `The research plan should follow the brief. Collect sources that help prove ${goal}, then keep a separate note for facts that are interesting but do not move ${audience} toward the success signal.`,
    editor: hasBody
      ? `Edit for the requested tone: ${tone}. If a sentence does not advance ${goal}, compress it or move it into notes. The current priority is not elegance in isolation; it is making every paragraph serve the reader outcome.`
      : `Use the brief as a style guide. Start with one paragraph in the target tone: ${tone}. Then revise the first sentence until it makes the piece's promise concrete.`,
    reader: hasBody
      ? `Reading as ${audience}, I need the opening to tell me why this matters now and what I will understand by the end. The success test is clear: ${successSignal}. Make that promise visible early.`
      : `As ${audience}, I would rather see a rough, direct opening than more setup. Tell me what problem I am walking into, then give me one reason to trust you.`,
  };

  const typeMap: Record<string, FeedbackType> = {
    devil: "critique",
    angel: "encouragement",
    scholar: "suggestion",
    editor: "suggestion",
    reader: "perspective",
  };

  const text =
    map[req.persona.id] ||
    "I read it, and I want to come back to you on one thing in particular.";
  const referenceNote =
    attachments.length > 0
      ? ` Reference material on file: ${attachments
          .slice(0, 3)
          .map((attachment) => attachment.title)
          .join(", ")}.`
      : "";

  return {
    text: `${text}${referenceNote}`,
    type: typeMap[req.persona.id] || "perspective",
    provider: "local",
    confidence: 0.2,
    anchor: req.anchor ?? firstSubstantiveSentence(req.draftText),
  };
}

/* ── Synthesis + narrative review prompts ───────────────────────── */

export interface MemoForSynthesis {
  personaName: string;
  role: string;
  text: string;
}

/**
 * System prompt for the room's synthesis: a managing editor who has read all
 * five memos and must hand the writer a single verdict. Not one of the five
 * personas: a neutral chair who weighs them.
 */
export function buildSynthesisSystemPrompt(): string {
  return `You are the Managing Editor of "Twyne," a 1955-style magazine bullpen. Five editors have each filed a full analysis of the same draft. Your job is to synthesise their memos into one editorial verdict for the writer: where the room agrees, where it sharply disagrees, and what the writer should do first. You are even-handed and decisive. Do not impersonate the five editors; speak as the chair who weighs them. Quote an editor by name when their point is the crux.`;
}

export function buildSynthesisPrompt(
  memos: MemoForSynthesis[],
  brief: ProjectBrief | null,
  writerProfile?: WriterProfile,
): string {
  const briefBlock = brief
    ? `PROJECT BRIEF\n- Title: ${brief.answers.workingTitle}\n- Audience: ${brief.answers.audience}\n- Goal: ${brief.answers.goal}\n- Success signal: ${brief.answers.successSignal}\n\n`
    : "";
  const memoBlock = memos
    .map((m) => `### ${m.personaName} (${m.role})\n${m.text}`)
    .join("\n\n");
  const writerBlock = writerProfile
    ? `WRITER PROFILE (private context)\n- Name: ${writerProfile.displayName.trim() || "not supplied"}\n- Feedback pressure: ${writerProfile.feedbackStyle}${writerProfile.primaryGenre ? `\n- Genre/form: ${writerProfile.primaryGenre}` : ""}${writerProfile.critiqueTone ? `\n- Critique tone: ${writerProfile.critiqueTone}` : ""}${writerProfile.feedbackFocus?.length ? `\n- Priority focus: ${writerProfile.feedbackFocus.join(", ")}` : ""}\n${writerProfile.personalFacts.trim() ? `- Personal context & facts:\n${writerProfile.personalFacts.trim()}\n` : ""}${writerProfile.feedbackNotes.trim() ? `- Feedback guidance:\n${writerProfile.feedbackNotes.trim()}\n` : ""}${writerProfile.feedbackAvoid?.trim() ? `- Avoid in feedback:\n${writerProfile.feedbackAvoid.trim()}\n` : ""}\nAddress the writer directly, honour their facts and feedback preferences, and do not mention this profile.\n\n`
    : "";
  return `${writerBlock}${briefBlock}${attachmentsBlock(brief)}THE ROOM'S MEMOS:\n\n${memoBlock}\n\nWrite the synthesis (300–500 words): open with the room's overall verdict, name the strongest point of agreement, surface the sharpest disagreement and adjudicate it, and end with a prioritised list of the next two or three moves for the writer.`;
}

/**
 * Narrative review for the rubric. Explains the grade the judges + static
 * features already produced; does not re-score.
 */
export function buildRubricReviewSystemPrompt(): string {
  return `You are the Chief Critic of "Twyne." The galley-proof rubric has already scored this draft; judges' scores and a static-feature breakdown are given. Your job is to write the full-page narrative review that explains the grade in plain, honest prose and gives the writer a concrete revision plan. Do not invent new scores; interpret the ones you are given. Be candid; this is editorial pressure, not a self-esteem mirror.`;
}

export function buildRubricReviewPrompt(input: {
  combined: number;
  grade: string;
  judgeMean: number;
  minJudge: number;
  staticTotal: number;
  judges: Array<{ personaId: string; score: number; rationale: string }>;
  staticFeedback: string[];
  brief: ProjectBrief | null;
  draftText: string;
}): string {
  const briefBlock = input.brief
    ? `PROJECT BRIEF\n- Audience: ${input.brief.answers.audience}\n- Goal: ${input.brief.answers.goal}\n- Success signal: ${input.brief.answers.successSignal}\n\n`
    : "";
  const judgeBlock = input.judges
    .map((j) => `- ${j.personaId}: ${j.score}/10, ${j.rationale}`)
    .join("\n");
  const staticBlock = input.staticFeedback.map((f) => `- ${f}`).join("\n");
  return `${briefBlock}${attachmentsBlock(input.brief)}GRADE: ${input.combined}/100 (${input.grade}). Judge mean ${input.judgeMean.toFixed(1)}/10, harshest judge ${input.minJudge.toFixed(1)}/10, static features ${input.staticTotal.toFixed(1)}/10.

JUDGES' VERDICTS:
${judgeBlock}

STATIC-FEATURE NOTES:
${staticBlock}

DRAFT (for reference):
"""
${clampForContext(input.draftText, DRAFT_CONTEXT_CHARS)}
"""

Write the review (400–600 words): explain what the grade means for a piece like this, walk through the weakest dimension and the strongest, reconcile any split between the judges and the static score, and close with a prioritised revision plan of three concrete steps.`;
}

/**
 * Dedicated LLM judge: does the draft's evidence actually support its claims,
 * or is it citation-shaped noise (a `[3]` here, a "studies show" there) that
 * reads as supported without buying anything? A keyword/citation-density
 * count can't tell a grounded claim from a padded one, so this is judged.
 * The density heuristic only runs as the offline/local fallback.
 */
export function buildEvidenceJudgeSystemPrompt(): string {
  return renderNamed("evidence-judge-system");
}

export function buildEvidenceJudgePrompt(input: {
  goal: string;
  audience: string;
  staticNote: string;
  draftText: string;
}): string {
  // Rendered from prompts/evidence-judge-user.md so the shipped prompt and the
  // file the prompt optimizer edits are one and the same.
  return renderNamed("evidence-judge-user", {
    ...input,
    draftText: clampForContext(input.draftText, DRAFT_CONTEXT_CHARS),
  });
}

/**
 * Dedicated LLM judge: how much bullshit is the draft producing? Catches
 * the cases regex misses: sophisticated vagueness, manufactured specificity,
 * universal claims disguised as empirical ones, emphatic-but-empty language,
 * and the polished-but-empty passage. The filler/vague/regex scorer in
 * `src/utils/rubric.ts` runs as the offline/local fallback only.
 */
export function buildIntegrityJudgeSystemPrompt(): string {
  return renderNamed("integrity-judge-system");
}

export function buildIntegrityJudgePrompt(input: {
  goal: string;
  audience: string;
  staticNote: string;
  draftText: string;
}): string {
  return renderNamed("integrity-judge-user", {
    ...input,
    draftText: clampForContext(input.draftText, DRAFT_CONTEXT_CHARS),
  });
}

/**
 * Dedicated LLM judge: is this content about the right thing, for the right
 * reader, at all? Deliberately blind to craft; that is what makes it usable
 * as a gate on the static shape metrics, which are blind to *content* and so
 * happily award 10/10 to fluent prose about the wrong subject.
 */
export function buildTargetFitJudgeSystemPrompt(): string {
  return `You are a commissioning editor who judges exactly one thing: whether a draft is about the right thing for the reader and purpose it was commissioned for.

You are deliberately blind to craft. Prose quality, rhythm, structure, grammar and vocabulary are NOT your concern; other judges handle those. A beautifully written, impeccably paced piece about the wrong subject, or aimed at the wrong reader, scores 1 from you. A rough, ungainly draft that is squarely on the commissioned subject and lands with the commissioned reader scores 8 or 9.

Be especially alert to a draft that gestures at the brief's vocabulary without doing the brief's work: repeating the goal's keywords, name-checking the audience, or restating the premise is not the same as serving it.`;
}

/**
 * Pull the four commission fields out of a brief, with explicit "not stated"
 * wording rather than silent blanks: the judge must be able to tell the
 * difference between "the writer said nothing" and "the writer said this".
 */
export function targetFitCommission(brief: ProjectBrief | null): {
  format: string;
  audience: string;
  goal: string;
  successSignal: string;
} {
  const a = brief?.answers;
  return {
    format: a?.format?.trim() || "unspecified",
    audience: a?.audience?.trim() || "no audience stated in the brief",
    goal: a?.goal?.trim() || "no goal stated in the brief",
    successSignal:
      a?.successSignal?.trim() || "no success signal stated in the brief",
  };
}

export function buildTargetFitJudgePrompt(input: {
  format: string;
  audience: string;
  goal: string;
  successSignal: string;
  draftText: string;
  particulars?: string;
}): string {
  return `THE COMMISSION
- Format: ${input.format}
- Audience: ${input.audience}
- Goal: ${input.goal}
- Success signal: ${input.successSignal}

${input.particulars ?? ""}
DRAFT:
${clampForContext(input.draftText, DRAFT_CONTEXT_CHARS)}

JUDGE TASK: Give an integer score from 1 to 10 for how well this content serves that specific audience and goal, in that format. Ignore how well it is written.

1  = a competent piece about something else entirely, or aimed at a different reader.
4  = adjacent to the commission; a reader would recognise the territory but not get what was promised.
7  = squarely on the commission, with some drift or unserved corners.
10 = every section is doing the commissioned job for the commissioned reader.

Respond as JSON, and only JSON, in this exact shape:
{"score": <integer 1-10>, "rationale": "<one sentence naming what the draft is actually about versus what was commissioned>"}`;
}

/**
 * Judge one writer-authored criterion. Generic on purpose: the writer's own
 * words are the standard, which is what lets an idiosyncratic requirement
 * ("stays in second person", "every section ends on an image") be graded
 * without Twyne having to anticipate it.
 */
export function buildCustomCriterionSystemPrompt(): string {
  return `You are an exacting editor judging a draft against ONE criterion, supplied by the writer. Judge that criterion and nothing else; not prose quality, not structure, not relevance, unless the criterion itself asks about them. Other judges cover those.

The writer chose this standard deliberately. Take it seriously and literally, including when it is idiosyncratic. If the criterion is too vague to assess against this draft, say so plainly in the rationale and score 5 rather than inventing a verdict.`;
}

export function buildCustomCriterionPrompt(input: {
  label: string;
  description: string;
  format: string;
  audience: string;
  goal: string;
  draftText: string;
}): string {
  return `THE CRITERION
Name: ${input.label}
What it asks: ${
    input.description.trim() ||
    "(the writer gave no further detail; judge the name as written)"
  }

CONTEXT (background only; do not judge these)
- Format: ${input.format}
- Audience: ${input.audience}
- Goal: ${input.goal}

DRAFT:
${clampForContext(input.draftText, DRAFT_CONTEXT_CHARS)}

JUDGE TASK: Give an integer score from 1 to 10 for how well the draft meets that one criterion. 1 means it does not meet it at all; 5 means partially, with clear misses; 8 means it meets it consistently; 10 means it meets it exactly, throughout.

Respond as JSON, and only JSON, in this exact shape:
{"score": <integer 1-10>, "rationale": "<one sentence, citing something specific in the draft>"}`;
}

/** Convert a Persona (UI) to an AgentPersona (LLM) shape. */
export function toAgentPersona(p: Persona): AgentPersona {
  return {
    id: p.id,
    name: p.name,
    role: p.role,
    description: p.description,
    focus: p.focus,
    backstory: p.backstory,
    criticalMethod: p.criticalMethod,
    voice: p.voice,
    signatureMoves: p.signatureMoves,
    hallmarks: p.hallmarks,
    avoidances: p.avoidances,
    sampleLines: p.sampleLines,
    providerId: p.providerId,
    model: p.model,
    temperature: p.temperature,
    color: p.color,
    icon: p.icon,
  };
}
